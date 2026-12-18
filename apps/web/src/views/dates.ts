// API dates are calendar days. Use UTC only for arithmetic to avoid daylight saving gaps.
const DAY = 86_400_000
const asUtc = (day: string) => new Date(day + 'T00:00:00Z')
const iso = (value: Date) => value.toISOString().slice(0, 10)

export function localToday(now = new Date()) {
  return iso(new Date(now.getTime() - now.getTimezoneOffset() * 60_000))
}

export function addDays(day: string, offset: number) {
  return iso(new Date(asUtc(day).getTime() + offset * DAY))
}

export function dayIndex(start: string, day: string) {
  return (asUtc(day).getTime() - asUtc(start).getTime()) / DAY
}

export function monday(day: string) {
  return addDays(day, -((asUtc(day).getUTCDay() + 6) % 7))
}

export function monthStart(day: string, offset = 0) {
  const date = asUtc(day)
  date.setUTCMonth(date.getUTCMonth() + offset, 1)
  return iso(date)
}

export function calendarDays(day: string) {
  const first = monday(monthStart(day))
  const weeks = Math.ceil(dayIndex(first, monthStart(day, 1)) / 7)
  return Array.from({ length: weeks * 7 }, (_, index) => addDays(first, index))
}

function formatter(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options })
  return (day: string) => format.format(asUtc(day))
}

export const longDay = formatter({ dateStyle: 'full' })
export const monthTitle = formatter({ month: 'long', year: 'numeric' })
export const shortDay = formatter({ month: 'short', day: 'numeric' })
export const weekdayName = formatter({ weekday: 'short' })
export const dayNumber = (day: string) => Number(day.slice(-2))

export function dueLabel(day: string, today: string) {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  if (day.slice(0, 4) === today.slice(0, 4)) return shortDay(day)
  return `${shortDay(day)}, ${day.slice(0, 4)}`
}
