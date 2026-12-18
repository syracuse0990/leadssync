import type { ShiftType } from './model'

export function toHsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    diff = max - min
  const light = (min + max) / 2
  let angle = 0
  if (diff) angle = max === r ? (g - b) / diff : max === g ? 2 + (b - r) / diff : 4 + (r - g) / diff
  return {
    h: (angle * 60 + 360) % 360,
    s: diff ? (diff / (1 - Math.abs(2 * light - 1))) * 100 : 0,
    l: light * 100,
  }
}
export function toHex({ h, s, l }: ReturnType<typeof toHsl>) {
  const light = l / 100,
    amplitude = (s / 100) * Math.min(light, 1 - light)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    const value = light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + channel(0) + channel(8) + channel(4)
}
export function barPaint(type: ShiftType, base: string) {
  const { h, s, l } = toHsl(base)
  const background =
    type === 'leave'
      ? '#b45309'
      : type === 'half_day'
        ? '#6d28d9'
        : type === 'remote'
          ? toHex({ h, s: Math.max(0, s - 12), l: Math.min(86, l + 14) })
          : toHex({ h, s, l: Math.max(10, l - 4) })
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(background.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return { background, color: r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.18 ? '#101124' : 'white' }
}
