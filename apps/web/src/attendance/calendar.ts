import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfWeek,
} from 'date-fns'
import type { CalendarData, Entry, Holiday, Person } from './model'

export const maxLanes = 6
export const monthLabel = (month: string) => format(parseISO(month + '-01'), 'MMMM yyyy')
export const dayLabel = (date: string) => format(parseISO(date), 'EEE, MMM d')
export const runLength = (entry: Entry) =>
  differenceInCalendarDays(parseISO(entry.runEnd), parseISO(entry.runStart)) + 1

export interface Day {
  date: string
  entries: Entry[]
  holidays: Holiday[]
}

interface Bar {
  entry: Entry
  person: Person
  from: number
  to: number
  lane: number
  left: boolean
  right: boolean
  hideLabel: boolean
  hideName: boolean
}

const intersects = (a: Bar, b: Bar) => a.from <= b.to && b.from <= a.to

// Reserve a consistent lane for a person's shifts when possible. A split shift needs extra space.
function arrange(days: Day[], people: Person[]) {
  const rows: Bar[][] = []
  const first = days[0].date
  const last = days[6].date
  const entries = days.flatMap((d) => d.entries)
  const bars: Bar[] = []
  for (const person of people) {
    const segments: Bar[] = []
    for (const entry of entries) {
      if (entry.userId !== person.id || (entry.runStart < entry.date && entry.date !== first)) continue
      const from = days.findIndex((day) => day.date === entry.date)
      const to = entry.runEnd >= last ? 6 : days.findIndex((day) => day.date === entry.runEnd)
      segments.push({
        entry,
        person,
        from,
        to,
        lane: 0,
        left: entry.runStart < first,
        right: entry.runEnd > last,
        hideLabel: false,
        hideName: false,
      })
    }
    if (!segments.length) continue
    const split = segments.some((b, i) => segments.slice(i + 1).some((other) => intersects(b, other)))
    for (const group of split ? segments.map((bar) => [bar]) : [segments]) {
      const lane = rows.findIndex((row) =>
        group.every((bar) => row.every((other) => !intersects(bar, other))),
      )
      const index = lane < 0 ? rows.length : lane
      rows[index] ??= []
      for (const bar of group) {
        bar.lane = index
        rows[index].push(bar)
        bars.push(bar)
      }
    }
    for (const bar of segments) {
      const previous = segments.find((b) => b.lane === bar.lane && b.to + 1 === bar.from)
      if (previous) {
        previous.right = bar.left = true
        previous.hideName = bar.hideLabel = previous.entry.type === bar.entry.type
      }
    }
  }
  const hidden = days.map(
    (_, col) => bars.filter((b) => b.lane >= maxLanes && b.from <= col && b.to >= col).length,
  )
  return { days, bars, hidden, lanes: rows.length }
}

export function calendarWeeks(data: CalendarData, month: string, userId: string) {
  const anchor = parseISO(month + '-01')
  const first = startOfWeek(anchor, { weekStartsOn: 1 })
  const last = endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 })
  const people = [...data.members].sort((a, b) => Number(b.id === userId) - Number(a.id === userId))
  const cells = new Map<string, Day>()
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const date = format(d, 'yyyy-MM-dd')
    cells.set(date, { date, entries: [], holidays: [] })
  }
  for (const entry of data.entries) cells.get(entry.date)?.entries.push(entry)
  for (const holiday of data.holidays) cells.get(holiday.date)?.holidays.push(holiday)
  const days = [...cells.values()]
  return Array.from({ length: days.length / 7 }, (_, i) => arrange(days.slice(i * 7, i * 7 + 7), people))
}
