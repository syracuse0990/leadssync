import { describe, expect, it } from 'vitest'
import { compose } from '../plugins/layout'
import { contrast } from '../plugins/style-utils'
import { sanitize, sheet } from '../scene'
import { tableDrawing, type TableData } from './table'

const theme = {
  background: '#f5f6fb',
  surface: '#ffffff',
  ink: '#16182e',
  muted: '#656d85',
  accent: '#6456df',
  font: 'Inter Variable',
  radius: 18,
}
const customers: TableData = {
  title: 'Customers',
  subtitle: 'View contacts, subscriptions and billing.',
  action: 'Add customer',
  columns: ['Customer', 'Email', 'Plan', 'Status', 'Joined', 'Total spent'],
  rows: [
    ['Ana Reyes', 'ana@example.com', 'Team', 'Active', 'Dec 8, 2026', '$480'],
    ['Leo Romero', 'leo@example.com', 'Starter', 'Pending', 'Dec 2, 2026', '$25'],
  ],
  accent: '#2266cc',
}

describe('AI table content', () => {
  it('fits six customer columns, initials, actions and numbered pagination inside the Analytics content area', () => {
    const table: TableData = {
      ...customers,
      pagination: true,
      columns: ['First Name', 'Last Name', 'Occupation', 'Platformed Used', 'Age', 'Action'],
      rows: Array.from({ length: 8 }, (_, i) =>
        i % 2
          ? ['Luis', 'Andrade', 'Product designer', 'Android', '25', 'Edit']
          : ['Ana', 'Reyes', 'Software engineer', 'Web', '31', 'View'],
      ),
    }
    const layers = tableDrawing(table, 985, 756, theme)
    const first = (name: string) => layers.find((l) => l.name === name)!
    for (const heading of table.columns) expect(first(heading).text).toBe(heading)
    const avatars = layers.filter((l) => l.name === 'Avatar')
    expect(avatars).toHaveLength(6)
    expect(avatars[0].kind).toBe('ellipse')
    expect(avatars[0].x + avatars[0].w).toBeLessThan(first('Ana').x)
    expect(first('AR').text).toBe('AR')
    expect(first('LA').text).toBe('LA')
    expect(layers.filter((l) => l.name === 'Row action')).toHaveLength(6)
    expect(first('View').align).toBe('center')
    expect(first('Edit').text).toBe('Edit')
    expect(first('1–6 of 8')).toBeDefined()
    expect(first('Current page').fill).toBe(theme.accent)
    expect(first('Previous').x).toBeLessThan(first('1').x)
    expect(first('1').x).toBeLessThan(first('2').x)
    expect(first('2').x).toBeLessThan(first('Next').x)
    expect(first('Next page').x + first('Next page').w).toBeLessThan(985)
    expect(first('Next page').y + first('Next page').h).toBeLessThan(756)
  })

  it('keeps the reference styling and generates individually editable controls and cells', () => {
    const layers = tableDrawing(customers, 978, 800, theme)
    const page = sheet(0)
    const frame = compose(
      { name: 'Customers', height: 800, background: theme.background, layers },
      978,
      page.id,
      { x: 489, y: 400 },
      [],
    )
    sanitize({ pages: [page], layers: frame, notes: [] })
    expect(frame.slice(1).every((l) => l.parent === frame[0].id && !l.locked && !l.image)).toBe(true)
    const find = (name: string) => frame.find((l) => l.name === name)
    expect(find('Primary action')).toMatchObject({ fill: theme.accent })
    expect(find('Table')).toMatchObject({ fill: theme.surface, radius: 18 })
    expect(find('Search')?.path).toBeTruthy()
    expect(find('AR')?.kind).toBe('text')
    expect(find('$480')?.align).toBe('right')
    for (const name of [customers.action, ...customers.columns, ...customers.rows.flat()]) {
      expect(find(name)).toMatchObject({ kind: 'text', font: theme.font, text: name })
    }
    expect(find('Status badge')).toBeDefined()
    expect(find('Active')!.fill).not.toBe(find('Pending')!.fill)
  })

  it('wraps each record into a labeled card on mobile, with page counts for the visible rows', () => {
    const layers = tableDrawing(customers, 390, 600, theme)
    expect(layers.find((l) => l.name === 'Table header')).toBeUndefined()
    expect(layers.filter((l) => l.text === 'Email')).toHaveLength(2)
    expect(layers.find((l) => l.text === 'Ana Reyes')!.y).toBeLessThan(
      layers.find((l) => l.text === 'ana@example.com')!.y,
    )
    const data = { ...customers, rows: Array(10).fill(customers.rows[0]) }
    const compact = tableDrawing(data, 390, 600, theme)
    expect(compact.find((l) => l.text === '1–2 of 10')).toBeDefined()
    expect(compact.find((l) => l.text === '1 / 5')).toBeDefined()
  })

  it('maintains readable color contrast in a dark theme and on light action buttons', () => {
    const dark = { ...theme, background: '#141426', surface: '#252544', accent: '#90fabc' }
    const layers = tableDrawing({ ...customers, pagination: true }, 900, 700, dark)
    for (const l of layers) {
      if (l.kind !== 'text') continue
      const bg = layers
        .slice(0, layers.indexOf(l))
        .findLast(
          (b) =>
            b.fill &&
            b.kind !== 'text' &&
            b.x <= l.x &&
            b.y <= l.y &&
            b.x + b.w >= l.x + l.w &&
            b.y + b.h >= l.y + l.h,
        )
      expect(contrast(l.fill, bg?.fill ?? dark.background)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each([true, false])('fits long labels at extreme sizes, pagination=%s', (pagination) => {
    const long = 'An exceptionally long name with no short form'
    for (const count of [2, 4, 6]) {
      const data = {
        ...customers,
        pagination,
        title: long,
        action: 'Add ' + long,
        columns: customers.columns.slice(0, count),
        rows: Array.from({ length: 10 }, () => Array(count).fill(long)),
      }
      for (const [w, h] of [
        [240, 240],
        [320, 440],
        [390, 844],
        [540, 240],
        [580, 400],
        [820, 600],
        [985, 756],
        [3840, 4096],
      ]) {
        const layers = tableDrawing(data, w, h, theme)
        expect(
          layers.every(
            (l) => l.w >= 1 && l.h >= 1 && l.x >= 0 && l.y >= 0 && l.x + l.w <= w && l.y + l.h <= h,
          ),
        ).toBe(true)
        const text = layers.filter((l) => l.kind === 'text')
        for (const [i, l] of text.entries()) {
          expect(l.size).toBeGreaterThanOrEqual(11)
          expect(
            text
              .slice(i + 1)
              .some((t) => t.x < l.x + l.w && t.x + t.w > l.x && t.y < l.y + l.h && t.y + t.h > l.y),
          ).toBe(false)
        }
        expect(text.find((t) => t.name === data.action)).toBeDefined()
        if (w <= 540) expect(text.find((t) => t.name === data.action)?.text).toMatch(/…$/)
      }
    }
  })
})
