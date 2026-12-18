import { layout, type Box, type Point } from './engine'
import type { Layer, Kind, Scene, Sheet } from './types'
import { devices } from './types'

export const uid = (): string => crypto.randomUUID()
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export function sheet(order: number): Sheet {
  return { id: uid(), name: 'Page ' + (order + 1), order, background: '#f2f3f6' }
}
export function layer(kind: Kind, page: string, box: Box, props: Partial<Layer> = {}): Layer {
  const line = kind === 'line' || kind === 'arrow'
  return {
    id: uid(),
    page,
    parent: '',
    order: 0,
    name: {
      rect: 'Rectangle',
      ellipse: 'Ellipse',
      group: 'Group',
      text: 'Text',
      frame: 'Frame',
      line: 'Line',
      arrow: 'Arrow',
      image: 'Image',
    }[kind],
    kind,
    fill:
      kind === 'text'
        ? '#17192b'
        : kind === 'frame'
          ? '#ffffff'
          : kind === 'group' || line
            ? ''
            : '#d1d4dc',
    stroke: line ? '#222534' : '',
    weight: line ? 2 : 1,
    radius: 0,
    opacity: 100,
    angle: 0,
    hidden: false,
    locked: false,
    flip: false,
    shadow: false,
    clip: kind === 'frame',
    text: kind === 'text' ? 'Text' : '',
    font: 'Inter Variable',
    size: 20,
    bold: 450,
    align: 'left',
    image: '',
    flow: 'free',
    padding: 16,
    gap: 12,
    cross: 'start',
    link: '',
    component: false,
    source: '',
    ...box,
    ...props,
  }
}
export const center = (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })
export const inside = (b: Box, p: Point) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
export const orderBy = (a: { order: number; id: string }, b: { order: number; id: string }) =>
  a.order - b.order || a.id.localeCompare(b.id)
export function bounds(boxes: (Box & { angle?: number; skewX?: number; skewY?: number })[]): Box {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 1 }
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const b of boxes) {
    const a = ((b.angle ?? 0) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a)
    const kx = Math.tan(((b.skewX || 0) * Math.PI) / 180),
      ky = Math.tan(((b.skewY || 0) * Math.PI) / 180)
    const dw = (b.w * Math.abs(c - s * ky) + b.h * Math.abs(c * kx - s) - b.w) / 2,
      dh = (b.w * Math.abs(s + c * ky) + b.h * Math.abs(s * kx + c) - b.h) / 2
    x = Math.min(x, b.x - dw)
    y = Math.min(y, b.y - dh)
    right = Math.max(right, b.x + b.w + dw)
    bottom = Math.max(bottom, b.y + b.h + dh)
  }
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) }
}
export const container = (l: Layer) => l.kind === 'frame' || l.kind === 'group'
export const children = (rows: Layer[], parent = '') =>
  rows.filter((l) => l.parent === parent).sort(orderBy)
export function branch(rows: Layer[], id: string): Layer[] {
  const all: Layer[] = []
  const seen = new Set<string>([id])
  const queue = [id]
  for (const key of queue)
    for (const l of rows)
      if (l.parent === key && !seen.has(l.id)) {
        seen.add(l.id)
        queue.push(l.id)
        all.push(l)
      }
  return all
}
export function roots(rows: Layer[], ids: string[]) {
  const set = new Set(ids)
  return rows
    .filter((l) => set.has(l.id) && !ancestors(rows, l).some((p) => set.has(p.id)))
    .sort(orderBy)
}
export function ancestors(rows: Layer[], row: Layer) {
  const result: Layer[] = []
  let p = rows.find((l) => l.id === row.parent)
  while (p && !result.includes(p)) {
    result.push(p)
    const parent = p.parent
    p = rows.find((l) => l.id === parent)
  }
  return result
}
export function locked(rows: Layer[], row: Layer) {
  return row.locked || ancestors(rows, row).some((p) => p.locked)
}
export function paintOrder(rows: Layer[]) {
  const result: Layer[] = []
  function visit(parent: string) {
    for (const row of children(rows, parent))
      if (!row.hidden) {
        result.push(row)
        if (container(row)) visit(row.id)
      }
  }
  visit('')
  return result
}
export function frameAt(rows: Layer[], p: Point, exclude: string[] = []) {
  return paintOrder(rows)
    .reverse()
    .find(
      (l) =>
        l.kind === 'frame' && !l.source && !exclude.includes(l.id) && inside(l, p) && !locked(rows, l),
    )
}
export function move(rows: Layer[], row: Layer, x: number, y: number) {
  const dx = x - row.x,
    dy = y - row.y
  if (!dx && !dy) return
  for (const l of [row, ...(container(row) ? branch(rows, row.id) : [])]) {
    l.x += dx
    l.y += dy
  }
}
export function resizeTo(rows: Layer[], row: Layer, b: Box) {
  if (row.kind === 'group') {
    for (const l of branch(rows, row.id)) {
      l.x = b.x + ((l.x - row.x) * b.w) / row.w
      l.y = b.y + ((l.y - row.y) * b.h) / row.h
      l.w = Math.max(1, (l.w * b.w) / row.w)
      l.h = Math.max(1, (l.h * b.h) / row.h)
    }
  } else move(rows, row, b.x, b.y)
  Object.assign(row, { x: b.x, y: b.y, w: b.w, h: b.h })
}
export function organize(rows: Layer[]) {
  const visit = (parent: Layer) => {
    const list = children(rows, parent.id)
    if (parent.flow !== 'free') {
      const visible = list.filter((l) => !l.hidden)
      const positions = layout(parent, visible, parent.flow, parent.padding, parent.gap, parent.cross)
      visible.forEach((l, i) => move(rows, l, positions[i].x, positions[i].y))
    }
    list.filter(container).forEach(visit)
    if (parent.kind === 'group' && list.length) Object.assign(parent, bounds(list))
  }
  children(rows).filter(container).forEach(visit)
  const byId = new Map(rows.map((l) => [l.id, l]))
  for (const arrow of rows) {
    if (arrow.kind !== 'arrow' || !arrow.fromId || !arrow.toId) continue
    const a = byId.get(arrow.fromId),
      b = byId.get(arrow.toId)
    if (
      !a ||
      !b ||
      a === b ||
      a.page !== arrow.page ||
      b.page !== arrow.page ||
      a.kind === 'arrow' ||
      b.kind === 'arrow'
    ) {
      arrow.fromId = arrow.toId = ''
      continue
    }
    const start = center(a),
      end = center(b),
      dx = end.x - start.x,
      dy = end.y - start.y,
      d = Math.hypot(dx, dy)
    const edge = (l: Layer) =>
      Math.min(l.w / 2 / Math.max(0.001, Math.abs(dx)), l.h / 2 / Math.max(0.001, Math.abs(dy)), 0.48)
    const t = edge(a),
      u = edge(b)
    const w = Math.max(1, d * (1 - t - u) - 12)
    arrow.x = start.x + (dx * (1 + t - u)) / 2 - w / 2
    arrow.y = start.y + (dy * (1 + t - u)) / 2 - 0.5
    arrow.w = w
    arrow.h = 1
    arrow.angle = ((Math.atan2(dy, dx) - Math.atan2(1, w)) * 180) / Math.PI
  }
}

export function duplicate(scene: Scene, selected: Layer[], offset = 20, page?: string) {
  const originals = selected.flatMap((l) => [l, ...branch(scene.layers, l.id)])
  const remap = new Map(originals.map((l) => [l.id, uid()]))
  const fresh = originals.map((l, i) => ({
    ...l,
    id: remap.get(l.id)!,
    parent: remap.get(l.parent) ?? l.parent,
    source: remap.get(l.source) ?? l.source,
    link: remap.get(l.link) ?? l.link,
    ...(l.fromId && l.toId
      ? { fromId: remap.get(l.fromId) ?? l.fromId, toId: remap.get(l.toId) ?? l.toId }
      : {}),
    page: page ?? l.page,
    x: l.x + offset,
    y: l.y + offset,
    order: page ? l.order : scene.layers.length + i,
  }))
  scene.layers.push(...fresh)
  return selected.map((l) => remap.get(l.id)!)
}

export function wrap(
  s: Scene,
  selected: Layer[],
  kind: 'group' | 'frame',
  flow: Layer['flow'] = 'free',
) {
  const space = flow === 'free' ? 0 : 16
  const b = bounds(selected)
  const row = layer(
    kind,
    selected[0].page,
    { x: b.x - space, y: b.y - space, w: b.w + 2 * space, h: b.h + 2 * space },
    {
      order: Math.max(...selected.map((l) => l.order)),
      parent: selected.every((l) => l.parent === selected[0].parent) ? selected[0].parent : '',
      flow,
      clip: false,
    },
  )
  if (flow !== 'free') {
    selected.sort((a, b) => (flow === 'row' ? a.x - b.x : a.y - b.y))
    const key = flow === 'row' ? 'w' : 'h'
    row[key] = selected.reduce((n, l) => n + l[key], space * 2) + (selected.length - 1) * row.gap
  }
  selected.forEach((l, i) => {
    l.parent = row.id
    l.order = i
  })
  s.layers.push(row)
  return row
}

export function sanitize(s: Scene) {
  if (
    !Array.isArray(s.layers) ||
    !Array.isArray(s.pages) ||
    !Array.isArray(s.notes) ||
    s.layers.length > 2500 ||
    s.pages.length > 50 ||
    s.notes.length > 500
  )
    throw Error('A file supports 50 pages, 2,500 layers and 500 comments.')
  const string = (v: unknown) => typeof v === 'string' && v.length <= 12000
  const id = (v: string) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)
  const color = (v: string) => v === '' || /^#[a-f0-9]{6}$/i.test(v)
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1000000
  const check = (ok: boolean) => {
    if (!ok) throw Error('Unsupported or damaged design. Changes have not been saved.')
  }
  const pages = new Set(s.pages.map((p) => p.id))
  check(pages.size > 0 && pages.size === s.pages.length)
  for (const p of s.pages) {
    if (p.device !== undefined) check(devices.includes(p.device))
    if (p.startFrame !== undefined) check(p.startFrame === '' || id(p.startFrame))
    if (p.make !== undefined) check(typeof p.make === 'string' && p.make.length <= 96000)
    check(id(p.id) && string(p.name) && num(p.order) && color(p.background))
    if (p.motionMs !== undefined)
      check(Number.isInteger(p.motionMs) && p.motionMs >= 500 && p.motionMs <= 12000)
  }
  s.pages.sort(orderBy)
  s.layers = s.layers.filter((l) => pages.has(l.page))
  const nodes = new Map(s.layers.map((l) => [l.id, l]))
  check(nodes.size === s.layers.length)
  const shape = layer('rect', '', { x: 0, y: 0, w: 1, h: 1 })
  for (const l of s.layers) {
    if (l.trigger !== undefined) check(['click', 'hover', 'delay'].includes(l.trigger))
    if (l.interaction !== undefined)
      check(['navigate', 'back', 'overlay', 'close'].includes(l.interaction))
    if (l.transition !== undefined)
      check(['instant', 'dissolve', 'slide', 'push'].includes(l.transition))
    if (l.delayMs !== undefined) check(num(l.delayMs) && l.delayMs >= 100 && l.delayMs <= 60000)
    if (l.transitionMs !== undefined)
      check(num(l.transitionMs) && l.transitionMs >= 50 && l.transitionMs <= 3000)
    if (l.path !== undefined)
      check(string(l.path) && /^[MmLlHhVvCcSsQqTtAaZz0-9Ee+.,\s-]*$/.test(l.path))
    if (l.motion !== undefined) check(string(l.motion))
    if (l.styleName !== undefined) check(string(l.styleName) && l.styleName.length <= 80)
    if (l.overlay !== undefined) check(string(l.overlay) && color(l.overlay))
    if (l.tint !== undefined) check(num(l.tint) && l.tint >= 0 && l.tint <= 100)
    for (const v of [l.skewX, l.skewY]) if (v !== undefined) check(num(v) && Math.abs(v) <= 60)
    for (const v of [l.fromId, l.toId]) if (v !== undefined) check(v === '' || id(v))
    check(
      id(l.id) &&
        ['frame', 'group', 'rect', 'ellipse', 'text', 'line', 'arrow', 'image'].includes(l.kind),
    )
    for (const k of Object.keys(shape) as (keyof Layer)[]) {
      const value = l[k]
      check(
        typeof value === typeof shape[k] &&
          (typeof value === 'number' ? num(value) : typeof value === 'string' ? string(value) : true),
      )
    }
    check(
      l.w >= 1 &&
        l.h >= 1 &&
        color(l.stroke) &&
        color(l.fill) &&
        (!l.image || id(l.image) || l.image === 'valley'),
    )
    check(
      ['free', 'column', 'row'].includes(l.flow) &&
        ['start', 'center', 'end'].includes(l.cross) &&
        ['left', 'center', 'right'].includes(l.align),
    )
    check(
      l.size > 0 &&
        l.size <= 1000 &&
        l.weight >= 0 &&
        l.weight <= 200 &&
        l.radius >= 0 &&
        l.gap >= 0 &&
        l.padding >= 0,
    )
    const parent = nodes.get(l.parent)
    if (!parent || parent.page !== l.page || !container(parent) || parent.source) l.parent = ''
    if (!nodes.get(l.source)?.component || l.source === l.id) l.source = ''
    if (!nodes.has(l.link)) l.link = ''
  }
  // Concurrent reparenting and deletion must not strand a layer or form a cycle.
  for (const l of s.layers) {
    let p = nodes.get(l.parent)
    for (let depth = 0; p; depth++) {
      if (p === l || depth >= 24) {
        l.parent = ''
        break
      }
      p = nodes.get(p.parent)
    }
  }
  s.notes = s.notes.filter((n) => pages.has(n.page))
  for (const n of s.notes)
    check(
      id(n.id) &&
        num(n.x) &&
        num(n.y) &&
        string(n.author) &&
        string(n.text) &&
        string(n.at) &&
        typeof n.resolved === 'boolean',
    )
  s.layers.sort(orderBy)
  for (const sheet of s.pages)
    if (sheet.startFrame) {
      const frame = nodes.get(sheet.startFrame)
      if (!frame || frame.page !== sheet.id || frame.kind !== 'frame' || frame.parent)
        sheet.startFrame = ''
    }
  s.layers.forEach((l, i) => (l.order = i))
  organize(s.layers)
  return s
}
