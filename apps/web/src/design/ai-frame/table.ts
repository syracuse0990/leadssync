import type { Drawing } from '../plugins/layout'
import { contrast, readable } from '../plugins/style-utils'
import { fontFamily } from '../render'

export interface TableData {
  title: string
  subtitle: string
  action: string
  columns: string[]
  rows: string[][]
  accent: string
  pagination?: boolean
}

type Theme = {
  background: string
  surface: string
  ink: string
  muted: string
  accent: string
  font: string
  radius: number
}

const paths = {
  Search: 'M21 21l-5.2-5.2M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Z',
  Filter:
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  Add: 'M12 4v16M4 12h16',
  Previous: 'M15 6l-6 6 6 6',
  Next: 'M9 6l6 6-6 6',
}

function mix(base: string, tint: string, fraction: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const a = parseInt(base.slice(i, i + 2), 16)
        const b = parseInt(tint.slice(i, i + 2), 16)
        return Math.round(a + (b - a) * fraction)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}

function statusColor(value: string, accent: string) {
  if (/\b(active|paid|approved|completed?|delivered|verified|live|won)\b/i.test(value)) return '#008165'
  if (/\b(pending|waiting|draft|trial|review|hold|processing)\b/i.test(value)) return '#bd6705'
  if (/\b(overdue|cancelled|rejected|failed|blocked|late|lost)\b/i.test(value)) return '#cd3752'
  if (/\b(expired|inactive|archived|closed)\b/i.test(value)) return '#667085'
  return accent
}

// Lay out text using the same typeface as paintText. The fallback also supports
// document-free consumers such as the geometry tests.
function metrics(font: string) {
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  function measure(value: string, size: number, bold: number) {
    if (!ctx) return Array.from(value).length * size * 0.57
    ctx.font = bold + ' ' + size + 'px ' + fontFamily(font)
    return ctx.measureText(value).width
  }
  function fit(value: string, width: number, size: number, bold: number) {
    if (measure(value, size, bold) <= width) return value
    const letters = Array.from(value)
    let low = 0,
      high = letters.length
    while (low + 1 < high) {
      const n = Math.floor((low + high) / 2)
      if (measure(letters.slice(0, n).join('') + '…', size, bold) <= width) low = n
      else high = n
    }
    return letters.slice(0, low).join('').trimEnd() + '…'
  }
  return { measure, fit }
}

export function tableDrawing(
  table: TableData,
  width: number,
  height: number,
  theme: Theme,
): Drawing['layers'] {
  const { columns, rows, title, subtitle, action } = table
  const { font, surface, background } = theme
  const { measure, fit } = metrics(font)
  const layers: Drawing['layers'] = []
  const ink = readable(theme.ink, surface)
  const muted = readable(theme.muted, surface)
  const accent = theme.accent || table.accent
  const border = mix(surface, ink, 0.11)
  const strip = mix(surface, ink, 0.035)
  const radius = Math.min(24, Math.max(0, theme.radius))
  const corner = Math.min(radius, 9)
  const short = height < 440
  const narrow = width < 540
  const margin = Math.min(40, Math.round(width * 0.04), Math.round(height * 0.055))
  const pad = Math.min(24, Math.round(width * 0.04))
  const left = margin + pad,
    right = width - left
  const inner = right - left
  const small = short || narrow
  const bodySize = small || inner < 670 ? 13 : 14

  function box(
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    r = 0,
    stroke = '',
  ) {
    layers.push({ name, kind: 'rect', x, y, w, h, fill, radius: r, stroke, weight: stroke ? 1 : 0 })
  }
  function icon(name: keyof typeof paths, x: number, cy: number, stroke: string, w = 17) {
    const item = {
      name,
      kind: 'rect' as const,
      x,
      y: cy - w / 2,
      w,
      h: w,
      stroke,
      fill: '',
      weight: 2,
      path: paths[name],
    }
    layers.push(item)
  }
  function text(
    name: string,
    x: number,
    cy: number,
    w: number,
    size: number,
    fill: string,
    bold = 480,
    align: 'left' | 'right' | 'center' = 'left',
  ) {
    const h = Math.ceil(size * 1.3)
    const value = name.replace(/\s+/g, ' ').trim() || '—'
    layers.push({
      kind: 'text',
      name: name || 'Empty cell',
      text: fit(value, w - 1, size, bold),
      font,
      x,
      y: Math.round(cy - h / 2),
      w,
      h,
      size,
      fill,
      bold,
      align,
    })
  }
  function status(value: string, x: number, cy: number, w: number, alignRight = false) {
    const hue = statusColor(value, accent)
    const bg = mix(surface, hue, 0.12)
    const chip = Math.min(w, Math.ceil(measure(value, 12, 590)) + 31)
    if (alignRight) x += w - chip
    box('Status badge', x, cy - 12, chip, 24, bg, 12)
    layers.push({
      name: 'Status dot',
      kind: 'ellipse',
      x: x + 9,
      y: cy - 3,
      w: 6,
      h: 6,
      fill: readable(hue, bg, 3),
    })
    text(value, x + 20, cy, chip - 26, 12, readable(hue, bg), 590)
  }
  const avatar =
    /\b(name|customer|client|person|member|contact|user|employee|assignee|owner|supplier|vendor)\b/i.test(
      columns[0],
    ) &&
    !/\b(id|code|number|email|phone)\b/i.test(columns[0]) &&
    width >= 320
  const surname = columns.findIndex(
    (name, i) => i > 0 && /^(?:last name|surname|family name)$/i.test(name.trim()),
  )
  function identity(x: number, cy: number, w: number, i: number) {
    const name = rows[i][0]
    if (avatar) {
      const parts = name.trim().split(/\s+/)
      const last = rows[i][surname]?.trim() || (parts.length > 1 ? parts[parts.length - 1] : '')
      const initials = (Array.from(parts[0])[0] ?? '') + (Array.from(last)[0] ?? '')
      const colors = [accent, '#078373', '#bb6421', '#326bc8', '#a23b7b']
      const tone = colors[i % colors.length],
        fill = mix(surface, tone, 0.14)
      layers.push({ name: 'Avatar', kind: 'ellipse', x, y: cy - 16, w: 32, h: 32, fill })
      text(initials.toUpperCase(), x + 2, cy, 28, 11, readable(tone, fill), 670, 'center')
    }
    const offset = avatar ? 42 : 0
    text(name, x + offset, cy, w - offset, bodySize, ink, 605)
  }

  function rowAction(value: string, x: number, cy: number, w: number) {
    const bg = mix(surface, accent, 0.09)
    const size = Math.min(w, Math.max(32, Math.ceil(measure(value, 12, 600)) + 28))
    const start = x + Math.round((w - size) / 2)
    box('Row action', start, cy - 14, size, 28, bg, corner)
    text(value, start + 6, cy, size - 12, 12, readable(accent, bg), 600, 'center')
  }

  const titleY = short ? 28 : narrow ? 39 : 64
  const buttonH = small ? 33 : 44
  const add = /^(add|new|create|invite)\b/i.test(action)
  const actionSize = small ? 12 : 14
  const actionW = action
    ? Math.min(
        Math.round((width - margin * 2) * 0.47),
        Math.ceil(measure(action, actionSize, 620)) + (add ? 53 : 32),
      )
    : 0
  const buttonX = width - margin - actionW
  text(
    title,
    margin,
    titleY,
    buttonX - margin - 12,
    short ? 20 : narrow ? 24 : 34,
    readable(theme.ink, background),
    700,
  )
  if (!short && subtitle)
    text(
      subtitle,
      margin,
      titleY + (narrow ? 32 : 40),
      width - margin * 2,
      narrow ? 13 : 16,
      readable(theme.muted, background),
    )
  if (action) {
    const fg = contrast('#ffffff', accent) >= 4.5 ? '#ffffff' : readable('#121426', accent)
    box('Primary action', buttonX, titleY - buttonH / 2, actionW, buttonH, accent, corner)
    if (add) icon('Add', buttonX + 12, titleY, fg)
    const offset = add ? 32 : 8
    text(action, buttonX + offset, titleY, actionW - offset - 8, actionSize, fg, 620, 'center')
  }

  const top = short ? 55 : narrow ? 96 : 150
  const toolbar = small ? 54 : 76
  const footer = small ? 38 : 56
  const gap = width > 800 ? 18 : 12
  const cellSpace = inner - gap * (columns.length - 1)
  const digits = /^(?:amount|total|balance|cost|value|spent|price|quantity|qty|count|orders)\b/i
  const badge = columns.findIndex((name, i) => i > 0 && /\b(status|stage|priority|state)\b/i.test(name))
  const actions = columns.findIndex((name, i) => i > 0 && /^actions?$/i.test(name.trim()))
  const minimum = columns.map((name, i) => {
    const base = i === badge ? 90 : i === 0 && avatar ? 142 : 80
    return Math.max(base, Math.min(140, Math.ceil(measure(name, 13, 590)) + 4))
  })
  const spare = cellSpace - minimum.reduce((a, b) => a + b, 0)
  // A narrow screen groups fields under each record to keep the text readable.
  const stacked = narrow || spare < 32
  const details = columns.map((_, i) => i).filter((i) => i > 0 && i !== badge)
  const heading = stacked ? 0 : short ? 32 : 42
  const bodyY = top + toolbar + heading
  const available = height - margin - bodyY - footer
  const cardHeight = 52 + details.length * 23
  const capacity = Math.floor(available / (stacked ? cardHeight : 38))
  const pageSize = table.pagination ? Math.min(6, capacity) : capacity
  const shown = Math.max(1, Math.min(rows.length, pageSize))
  const rowH = Math.min(stacked ? cardHeight : 70, Math.floor(available / shown))
  const end = bodyY + shown * rowH
  box('Table', margin, top, width - margin * 2, end + footer - top, surface, radius, border)
  const cy = top + toolbar / 2
  const controlH = small ? 34 : 39
  const filterW = inner < 260 ? 33 : 94
  const searchW = Math.min(324, inner - filterW - 10)
  box('Search field', left, cy - controlH / 2, searchW, controlH, surface, corner, border)
  icon('Search', left + 11, cy, muted)
  text(
    searchW < 200 ? 'Search' : 'Search ' + title.toLowerCase(),
    left + 36,
    cy,
    searchW - 44,
    13,
    muted,
  )
  box('Filter button', right - filterW, cy - controlH / 2, filterW, controlH, surface, corner, border)
  icon('Filter', right - filterW + (filterW === 33 ? 8 : 12), cy, ink)
  if (filterW > 33) text('Filters', right - filterW + 36, cy, filterW - 42, 13, ink, 555)

  if (stacked) {
    const chipW = Math.min(105, Math.round(inner * 0.35))
    const labelW = Math.round(inner * 0.34)
    rows.slice(0, shown).forEach((row, i) => {
      const y = bodyY + i * rowH
      box('Row divider', left, y, inner, 1, border)
      const center = y + Math.min(25, rowH / 2)
      identity(left, center, inner - (badge < 0 ? 0 : chipW + 8), i)
      if (badge >= 0) status(row[badge], right - chipW, center, chipW, true)
      details.forEach((idx, j) => {
        const line = y + 54 + j * 23
        if (line + 11 > y + rowH) return
        text(columns[idx], left, line, labelW - 6, 12, muted)
        const color = idx === actions ? readable(accent, surface) : ink
        text(
          row[idx],
          left + labelW,
          line,
          inner - labelW,
          13,
          color,
          idx === actions ? 600 : 480,
          'right',
        )
      })
    })
  } else {
    box('Table header', margin + 1, bodyY - heading, width - margin * 2 - 2, heading, strip)
    const headingColor = readable(muted, strip)
    const demand = columns.map((name, i) => {
      const extra = i === badge ? 32 : i === 0 && avatar ? 42 : i === actions ? 28 : 0
      const need = Math.max(
        measure(name, 13, 590),
        ...rows.map((row) => measure(row[i], bodySize, 530) + extra),
      )
      return Math.max(8, Math.min(260, need + 4) - minimum[i])
    })
    const total = demand.reduce((a, b) => a + b, 0)
    const even = Math.max(0, spare - total) / columns.length
    let x = left
    columns.forEach((name, col) => {
      const w =
        col === columns.length - 1
          ? right - x
          : minimum[col] + Math.floor(even + Math.min(1, spare / total) * demand[col])
      const align = col === actions ? 'center' : col > 0 && digits.test(name) ? 'right' : 'left'
      text(name, x, bodyY - heading / 2, w, 13, headingColor, 590, align)
      rows.slice(0, shown).forEach((row, i) => {
        const center = bodyY + (i + 0.5) * rowH
        const value = row[col]
        if (col === 0) identity(x, center, w, i)
        else if (col === badge) status(value, x, center, w)
        else if (col === actions) rowAction(value, x, center, w)
        else
          text(
            value,
            x,
            center,
            w,
            bodySize,
            align === 'right' ? ink : muted,
            align === 'right' ? 580 : 460,
            align,
          )
      })
      x += w + gap
    })
    for (let i = 1; i < shown; i++) box('Row divider', left, bodyY + i * rowH, inner, 1, border)
  }
  box('Footer divider', margin + 1, end, width - margin * 2 - 2, 1, border)
  const baseline = end + footer / 2
  const pages = Math.ceil(rows.length / shown)
  const disabled = mix(surface, ink, 0.4)
  const count =
    pages > 1
      ? '1–' + shown + ' of ' + rows.length
      : rows.length + (rows.length === 1 ? ' record' : ' records')
  const labels =
    pages > 4 ? ['1', '2', '…', String(pages)] : Array.from({ length: pages }, (_, i) => String(i + 1))
  const pagerWidth = (labels.length + 2) * 36 - 6
  if (table.pagination && inner >= pagerWidth + 88) {
    const start = right - pagerWidth
    const active = readable(accent, surface, 3)
    text(count, left, baseline, inner - pagerWidth - 10, 12, muted)
    box('Previous page', start, baseline - 15, 30, 30, surface, corner, border)
    icon('Previous', start + 7, baseline, disabled, 16)
    labels.forEach((label, i) => {
      const x = start + 36 * (i + 1)
      if (i === 0) box('Current page', x, baseline - 15, 30, 30, active, corner)
      text(label, x, baseline, 30, 12, i === 0 ? readable('#ffffff', active) : ink, 600, 'center')
    })
    box('Next page', right - 30, baseline - 15, 30, 30, surface, corner, border)
    icon('Next', right - 23, baseline, pages > 1 ? ink : disabled, 16)
  } else {
    text(count, left, baseline, inner - 108, 12, muted)
    icon('Previous', right - 104, baseline, disabled)
    text('1 / ' + pages, right - 81, baseline, 58, 12, ink, 570, 'center')
    icon('Next', right - 17, baseline, pages > 1 ? ink : disabled)
  }
  return layers
}
