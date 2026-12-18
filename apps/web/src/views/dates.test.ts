import { describe, expect, it } from 'vitest'
import { addDays, calendarDays, dayIndex, dueLabel, localToday, monday, monthStart } from './dates'

describe('project schedule', () => {
  it('reads local calendar dates at both ends of the day', () => {
    expect(localToday(new Date(2026, 11, 31, 0, 5))).toBe('2026-12-31')
    expect(localToday(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31')
  })

  it('counts whole calendar days across daylight saving changes and leap years', () => {
    expect(dayIndex('2026-03-01', '2026-03-31')).toBe(30)
    expect(dayIndex('2026-11-02', '2026-10-30')).toBe(-3)
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('moves between calendar months without skipping short months', () => {
    expect(monthStart('2027-01-31', 1)).toBe('2027-02-01')
    expect(monthStart('2027-01-31', -1)).toBe('2026-12-01')
  })

  it('shows full Monday to Sunday weeks even across year boundaries', () => {
    const days = calendarDays('2026-12-18')
    expect(days).toHaveLength(35)
    expect(days[0]).toBe('2026-11-30')
    expect(days.at(-1)).toBe('2027-01-03')
    expect(monday('2027-01-03')).toBe('2026-12-28')
    expect(calendarDays('2027-02-01')).toHaveLength(28)
    expect(calendarDays('2027-05-01')).toHaveLength(42)
  })

  it('distinguishes tomorrow from later deadlines in the following year', () => {
    expect(dueLabel('2027-01-01', '2026-12-31')).toBe('Tomorrow')
    expect(dueLabel('2027-01-02', '2026-12-31')).toBe('Jan 2, 2027')
  })
})
