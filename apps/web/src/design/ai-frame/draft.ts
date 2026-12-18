import type { Layer, Scene } from '../types'
import type { Point } from '../engine'
import { branch, children, layer, locked, uid } from '../scene'
import type { Drawing } from '../plugins/layout'
import { tableDrawing, type TableData } from './table'
import { canFill, dark, label, words, type Context } from './context'

export interface FrameDraft {
  name: string
  background: string
  layers: Drawing['layers']
  table?: TableData
  sourceLabel?: string
  returnLabel?: string
}
type Input = {
  draft: FrameDraft
  page: string
  rows: Layer[]
  width: number
  height: number
  center: Point
  context?: Context
  target?: Layer
}
export type Proposal = ReturnType<typeof prepare>
export type Connections = { forward: string; back: string }
const short = (s: string) =>
  words(s)
    .replace(/\b(page|frame|screen|desktop|mobile)\b/g, '')
    .trim()
    .replace(/s$/, '')
function match(list: Layer[], text?: string) {
  if (!text || !short(text)) return
  return (
    list.find((l) => words(label(l)) === words(text)) ??
    list.find((l) => short(label(l)) === short(text))
  )
}
function available(l: Layer, rows: Layer[]) {
  return !!label(l) && !l.link && (!l.interaction || l.interaction === 'navigate') && !locked(rows, l)
}
function controls(list: Layer[], rows: Layer[]) {
  const allowed = list.filter((l) => available(l, rows))
  return [...allowed.filter((l) => l.kind === 'text'), ...allowed.filter((l) => l.kind !== 'text')]
}

function cloneRail(c: Context, root: Layer, selected?: Layer) {
  const ids = new Map(c.parts.map((l) => [l.id, uid()]))
  const colors = c.active && selected && c.active !== selected
  const copies = c.parts.map((l) => {
    const copy = {
      ...l,
      id: ids.get(l.id)!,
      parent: ids.get(l.parent) ?? root.id,
      x: l.x + root.x - c.frame.x,
      y: l.y + root.y - c.frame.y,
      locked: false,
      component: false,
      link: '',
      interaction: 'navigate' as const,
      trigger: 'click' as const,
      flow: 'free' as const,
    }
    // Sidebar instances keep their visuals, without editing a shared component.
    delete copy.motion
    delete copy.fromId
    delete copy.toId
    if (l === c.rail) copy.h = root.h
    if (colors && selected && c.active) {
      if (l === c.highlight) copy.y += selected.y - c.active.y
      const other = l === selected ? c.active : l === c.active ? selected : undefined
      if (other) {
        copy.fill = other.fill
        copy.bold = other.bold
      }
    }
    return copy
  })
  return { copies, returnId: c.active && c.active !== selected ? ids.get(c.active.id) : undefined }
}

export function prepare({ draft, page, rows, width, height, center, context: c, target }: Input) {
  const left = c?.sidebar ?? 0
  const bg = c?.theme.background ?? draft.background
  const area = width - left
  const frameX = rows.length
    ? Math.ceil(Math.max(...children(rows).map((l) => l.x + l.w))) + 96
    : Math.round(center.x - width / 2)
  const root = target
    ? { ...target, fill: bg, name: draft.name }
    : layer(
        'frame',
        page,
        {
          x: frameX,
          y: c?.frame.y ?? children(rows)[0]?.y ?? Math.round(center.y - height / 2),
          w: width,
          h: height,
        },
        { name: draft.name, fill: bg },
      )
  const navigation = c?.menu.length ? c.menu : (c?.visible.filter((l) => l.kind === 'text') ?? [])
  const selected =
    match(navigation, draft.sourceLabel) ??
    match(navigation, draft.name) ??
    match(navigation, draft.table?.title)
  const rail = c && left ? cloneRail(c, root, selected) : undefined
  const content = draft.table
    ? tableDrawing(draft.table, area, height, {
        background: bg,
        surface: dark(bg) ? '#242836' : '#ffffff',
        ink: dark(bg) ? '#fafbff' : '#17192b',
        muted: dark(bg) ? '#b5bfce' : '#656d85',
        font: 'Inter Variable',
        radius: 14,
        ...c?.theme,
        accent: c?.theme.accent || draft.table.accent,
      })
    : draft.layers
  const body = content.map(({ kind, x, y, w, h, ...props }) =>
    layer(
      kind,
      page,
      { x: root.x + left + x, y: root.y + y, w, h },
      { ...(kind === 'text' && c ? { font: c.theme.font } : {}), ...props, parent: root.id },
    ),
  )
  const items = [root, ...(rail?.copies ?? []), ...body]
  items.forEach((l, i) => (l.order = i))
  const from = controls(c?.visible ?? [], rows)
  const to = controls(items.slice(1), items)
  const returning =
    to.find((l) => l.id === rail?.returnId) ?? match(to, draft.returnLabel) ?? match(to, 'Back')
  const forward = from.find((l) => l === selected)?.id ?? ''
  const back = c ? (returning?.id ?? '') : ''
  return {
    root,
    items,
    from,
    to,
    initial: { forward, back },
    target,
    source: c?.frame,
    reference: c ? [c.frame, ...branch(rows, c.frame.id)] : [],
  }
}

export function stale(rows: Layer[], p: Proposal) {
  const { source, target } = p
  if (target) {
    const current = rows.find((l) => l.id === target.id)
    if (!current || !canFill(current, rows) || !equal(current, target)) return true
  }
  if (source) {
    const current = rows.find((l) => l.id === source.id)
    if (!current) return true
    const part = [current, ...branch(rows, source.id)]
    if (part.length !== p.reference.length || part.some((l, i) => !equal(l, p.reference[i]))) return true
  }
  return false
}
function equal(a: Layer, b: Layer) {
  return a === b || Object.keys({ ...a, ...b }).every((k) => a[k as keyof Layer] === b[k as keyof Layer])
}

function link(l: Layer, id: string) {
  return {
    ...l,
    link: id,
    interaction: 'navigate' as const,
    trigger: 'click' as const,
    transition: 'dissolve' as const,
    transitionMs: 180,
  }
}
// The preview and the document edit share this operation. Provider-supplied labels
// can only resolve to eligible local controls in the two reviewed frames.
export function insert(scene: Scene, p: Proposal, connections: Connections) {
  const rows = scene.layers.filter((l) => l.page === p.root.page)
  if (!scene.pages.some((s) => s.id === p.root.page) || stale(rows, p))
    throw Error('The reference or destination changed. Generate the frame again.')
  const { forward, back } = connections
  const target = p.target && scene.layers.find((l) => l.id === p.target!.id)
  if (target) Object.assign(target, { name: p.root.name, fill: p.root.fill })
  if (p.source && forward) {
    const control = scene.layers.find((l) => l.id === forward)
    if (!control || !p.from.some((l) => l.id === forward) || !available(control, rows))
      throw Error('Choose another prototype control.')
    Object.assign(control, link(control, p.root.id))
  }
  const additions = p.items.slice(target ? 1 : 0)
  if (
    !target &&
    rows.some(
      (l) =>
        !l.parent &&
        l.x + l.w > p.root.x &&
        l.x < p.root.x + p.root.w &&
        l.y + l.h > p.root.y &&
        l.y < p.root.y + p.root.h,
    )
  )
    throw Error('The new frame would overlap another layer. Generate it again.')
  for (const item of additions) {
    const copy =
      p.source && item.id === back && p.to.some((l) => l.id === back)
        ? link(item, p.source.id)
        : { ...item }
    copy.order = scene.layers.length
    scene.layers.push(copy)
  }
}
