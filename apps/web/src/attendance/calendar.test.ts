import { expect, it } from 'vitest'
import { calendarWeeks, runLength } from './calendar'
import { toHsl, toHex, barPaint } from './colors'
import type { CalendarData, Entry } from './model'

const members = Array.from({ length: 8 }, (_, index) => ({
  name: 'Person ' + index,
  id: String(index),
  color: '#008540',
}))
const base: CalendarData = { members, entries: [], lock: null, myColor: '#008540', holidays: [] }
function shift(date: string, userId = '0'): Entry {
  return {
    id: userId + '-' + date,
    date,
    userId,
    type: 'office',
    startTime: '09:00',
    endTime: '18:00',
    note: 'Review',
    runStart: date,
    runEnd: date,
  }
}

it('spans Monday to Sunday, keeps both holiday names and clips runs across weeks', () => {
  const entries = [
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06',
    '2026-12-07',
  ].map((date) => ({ ...shift(date), runStart: '2026-11-28', runEnd: '2026-12-07' }))
  const result = calendarWeeks(
    {
      ...base,
      entries,
      holidays: [
        { id: null, date: '2026-11-30', type: 'national', name: 'Bonifacio Day' },
        { id: '1', date: '2026-11-30', type: 'local', name: 'Foundation Day' },
      ],
    },
    '2026-12',
    '0',
  )
  expect(result).toHaveLength(5)
  expect(result[0].days[0].holidays).toHaveLength(2)
  expect(result[4].days[6].date).toBe('2027-01-03')
  expect(result[0].bars).toMatchObject([{ from: 0, to: 6, left: true, right: true }])
  expect(result[1].bars).toMatchObject([{ from: 0, to: 0, left: true, right: false }])
  expect(runLength(result[1].bars[0].entry)).toBe(10)
})

it('reserves a lane for split shifts, puts the viewer first and counts hidden bars by date', () => {
  const entries = members.map((p) => shift('2026-12-03', p.id))
  entries.push({ ...shift('2026-12-03', '7'), id: 'after', startTime: '18:00', endTime: '20:00' })
  const [week] = calendarWeeks({ ...base, entries }, '2026-12', '7')
  expect(week.lanes).toBe(9)
  expect(week.bars[0].person.id).toBe('7')
  expect(week.bars[1].lane).toBe(1)
  expect(week.hidden).toEqual([0, 0, 0, 3, 0, 0, 0])
})

it('reuses a lane on disjoint days and joins adjacent bars for the same person', () => {
  const entries = [
    shift('2026-12-01'),
    { ...shift('2026-12-02'), startTime: '08:30' },
    shift('2026-12-03', '1'),
  ]
  const [week] = calendarWeeks({ ...base, entries }, '2026-12', '0')
  expect(week.lanes).toBe(1)
  expect(week.bars[0].hideName).toBe(true)
  expect(week.bars[1].hideLabel).toBe(true)
  expect(week.bars[2].left).toBe(false)
})

it('preserves custom colors and gives remote shifts a different shade', () => {
  for (const color of ['#12a0cd', '#000000', '#ffffff', '#444444', '#008540']) {
    expect(toHex(toHsl(color))).toBe(color)
    expect(barPaint('office', color).background).not.toBe(barPaint('remote', color).background)
  }
})
