import { branch, center, inside, paintOrder } from '../scene'
import type { Layer } from '../types'

export function words(input: string) {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
export function label(row: Layer) {
  return (row.kind === 'text' ? row.text : row.name).trim()
}

export function suggestedFrame(frames: Layer[], prompt: string, selected?: string) {
  const brief = ' ' + words(prompt) + ' '
  if (
    /\b(?:from scratch|start fresh|no reference|without a reference|ignore (?:the )?(?:current|existing) (?:design|theme)|(?:new|different) (?:theme|visual style|visual identity)|(?:entirely|totally|completely) new (?:look|design))\b/.test(
      brief,
    )
  )
    return
  // Rank explicit mentions above current selection. A longer name wins over a partial match.
  const named = frames
    .filter((f) => words(f.name) && brief.includes(' ' + words(f.name) + ' '))
    .sort((a, b) => words(b.name).length - words(a.name).length)
  return named[0] ?? frames.find((f) => f.id === selected) ?? frames[0]
}
export function candidates(frames: Layer[], rows: Layer[]) {
  const parents = new Set(rows.filter((l) => !l.hidden && l.opacity > 0).map((l) => l.parent))
  return frames.filter((f) => !f.hidden && f.opacity > 0 && (parents.has(f.id) || f.source || f.image))
}
export function canFill(frame: Layer, rows: Layer[]) {
  return (
    frame.kind === 'frame' &&
    !frame.parent &&
    !frame.hidden &&
    !frame.locked &&
    !frame.source &&
    !frame.component &&
    !frame.image &&
    !frame.angle &&
    !frame.skewX &&
    !frame.skewY &&
    !frame.flip &&
    frame.opacity === 100 &&
    frame.flow === 'free' &&
    frame.w >= 240 &&
    frame.h >= 240 &&
    frame.w <= 3840 &&
    frame.h <= 4096 &&
    !rows.some((l) => l.parent === frame.id)
  )
}
export function visiblePart(frame: Layer, rows: Layer[]) {
  const list = paintOrder([frame, ...branch(rows, frame.id)])
  const visible = new Set([frame.id])
  return list.filter((l) => {
    if (!l.opacity || !visible.has(l.parent)) return false
    visible.add(l.id)
    return true
  })
}
function frequent<T>(items: T[]) {
  const count = new Map<T, number>()
  for (const item of items) count.set(item, (count.get(item) ?? 0) + 1)
  return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!)
}
export function dark(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 138
}

export type Context = ReturnType<typeof analyze>
// Only copy a real left rail with a vertical set of menu labels. Other designs use
// the reference as a visual guide and leave the full width available for generation.
export function analyze(frame: Layer, rows: Layer[], width: number, height: number) {
  const visible = visiblePart(frame, rows)
  const rail = visible.find(
    (l) =>
      ['rect', 'frame', 'group'].includes(l.kind) &&
      Math.abs(l.x - frame.x) <= 2 &&
      Math.abs(l.y - frame.y) <= 4 &&
      l.w >= 96 &&
      l.w <= Math.min(600, width * 0.4, frame.w * 0.4, width - 240) &&
      l.x + l.w - frame.x <= Math.min(600, width - 240) &&
      l.h >= frame.h * 0.89 &&
      !l.angle &&
      !l.source,
  )
  const railRows = rail
    ? visible.filter(
        (l) =>
          l.x >= frame.x - 2 &&
          l.x + l.w <= rail.x + rail.w + 2 &&
          l.y >= frame.y - 1 &&
          l.y + l.h <= frame.y + Math.min(height, frame.h) + 2,
      )
    : []
  const texts = railRows.filter(
    (l) => l.kind === 'text' && label(l) && !label(l).includes('\n') && label(l).length <= 60,
  )
  // Navigation usually shares a left edge, font size and line spacing.
  const labels =
    texts
      .map((l) => texts.filter((t) => Math.abs(t.x - l.x) < 12 && Math.abs(l.size - t.size) <= 2))
      .sort((a, b) => b.length - a.length)[0]
      ?.sort((a, b) => a.y - b.y) ?? []
  const useRail = rail && labels.length >= 2 && labels.at(-1)!.y - labels[0].y > 28
  const sidebar = useRail ? Math.round(rail.x + rail.w - frame.x) : 0
  const menu = useRail ? labels.slice(0, 16) : []
  const parts = useRail ? [...new Set([rail, ...railRows])] : []
  const highlight = parts.find(
    (l) =>
      l.kind === 'rect' &&
      l !== rail &&
      l.w >= sidebar * 0.5 &&
      l.h <= 86 &&
      menu.some((t) => inside(l, center(t))),
  )
  const dominant = frequent(menu.map((l) => l.fill))[0]
  const active = highlight
    ? menu.find((l) => inside(highlight, center(l)))
    : menu.find((l) => l.fill !== dominant)
  const body = visible.filter((l) => l.x >= frame.x + sidebar)
  const cards = body.filter(
    (l) => ['frame', 'rect'].includes(l.kind) && l.w >= width * 0.12 && l.h >= 64 && l.fill,
  )
  const copy = body.filter((l) => l.kind === 'text' && l.fill)
  const heading = copy.slice().sort((a, b) => b.size - a.size)[0]
  const background = frame.fill || '#ffffff'
  const surface = frequent(cards.map((l) => l.fill))[0] ?? (dark(background) ? '#242836' : '#ffffff')
  const ink = heading?.fill || (dark(surface) ? '#fafbff' : '#17192b')
  const muted =
    frequent(copy.filter((l) => l.fill !== ink && l.size < 19).map((l) => l.fill))[0] ??
    (dark(surface) ? '#b5bfce' : '#656d85')
  const accent =
    active?.fill || visible.find((l) => l.fill && /brand|primary|action|cta/i.test(l.name))?.fill || ''
  const font = heading?.font || copy[0]?.font || 'Inter Variable'
  const theme = {
    background,
    surface,
    ink,
    muted,
    accent,
    font,
    radius: frequent(cards.map((l) => l.radius))[0] ?? 14,
  }
  const colors = [
    ...new Set(
      [background, surface, ink, muted, accent, ...frequent(visible.map((l) => l.fill))].filter(Boolean),
    ),
  ].slice(0, 12)
  return {
    frame,
    visible,
    sidebar,
    parts,
    menu,
    highlight,
    active,
    rail: useRail ? rail : undefined,
    theme,
    colors,
  }
}
export function describe(c: Context, image: string) {
  return {
    name: c.frame.name.trim().slice(0, 100) || 'Reference',
    colors: c.colors,
    navigation: c.menu.map(label),
    ...(c.active ? { active: label(c.active) } : {}),
    sidebar: c.sidebar,
    image,
  }
}
