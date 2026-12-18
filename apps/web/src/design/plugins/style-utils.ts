import { locked } from '../scene'
import type { Layer } from '../types'
export function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
export function readable(fg: string, bg: string, minimum = 4.5) {
  if (contrast(fg, bg) >= minimum) return fg
  const end = contrast('#000000', bg) > contrast('#ffffff', bg) ? 0 : 255
  for (let i = 1; i <= 255; i++) {
    const candidate =
      '#' +
      [1, 3, 5]
        .map((j) =>
          Math.round(parseInt(fg.slice(j, j + 2), 16) * (1 - i / 255) + (end * i) / 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    if (contrast(candidate, bg) >= minimum) return candidate
  }
  return fg
}
export function styleOf(l: Layer) {
  return {
    fill: l.fill,
    stroke: l.stroke,
    weight: l.weight,
    radius: l.radius,
    opacity: l.opacity,
    shadow: l.shadow,
    font: l.font,
    bold: l.bold,
    size: l.size,
    align: l.align,
    overlay: l.overlay || '',
    tint: l.tint || 0,
    styleName: l.styleName || '',
  }
}
export function replace(rows: Layer[], old: string, next: string) {
  const match = (v: string) => v.toLowerCase() === old.toLowerCase()
  for (const l of rows) {
    if (locked(rows, l) || l.source) continue
    for (const k of ['fill', 'stroke', 'overlay'] as const) if (l[k] && match(l[k])) l[k] = next
  }
}
