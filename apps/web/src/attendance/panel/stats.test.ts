import { describe, expect, it } from 'vitest'
import type { CalendarData, Entry } from '../model'
import { monthStats, dateRange } from './stats'

describe('attendance date ranges', () => {
  it('counts both endpoints and optionally skips weekends across month boundaries', () => {
    expect(dateRange('2026-10-30', '2026-11-02', false).days).toBe(4)
    expect(dateRange('2026-10-30', '2026-11-02', true).days).toBe(2)
    expect(dateRange('2026-10-31', '', true).error).toBeTruthy()
    expect(dateRange('2026-10-31', '', false).days).toBe(1)
  })

  it('rejects reversed and oversized ranges', () => {
    expect(dateRange('2026-01-01', '2025-12-31', false).error).toBeTruthy()
    expect(dateRange('2026-01-01', '2026-03-04', false).days).toBe(63)
    expect(dateRange('2026-01-01', '2026-03-05', true).error).toBeTruthy()
  })
})

function shift(
  id: string,
  userId: string,
  date: string,
  type: Entry['type'],
  startTime: string,
  endTime: string,
): Entry {
  return { id, userId, date, startTime, endTime, type, note: 'Handover', runStart: date, runEnd: date }
}

it('summarizes only the current month and counts split shifts once toward personal days', () => {
  const data: CalendarData = {
    members: ['me', 'other', 'pending'].map((id) => ({ id, name: id, color: '#14845e' })),
    entries: [
      shift('1', 'me', '2026-11-30', 'office', '08:00', '17:00'),
      shift('2', 'me', '2026-12-01', 'office', '08:00', '12:00'),
      shift('3', 'me', '2026-12-01', 'remote', '13:00', '17:30'),
      shift('4', 'other', '2026-12-03', 'leave', '09:00', '12:00'),
      shift('6', 'other', '2026-12-03', 'leave', '13:00', '18:00'),
      shift('5', 'pending', '2027-01-01', 'office', '08:00', '17:00'),
    ],
    myColor: '#14845e',
    holidays: [],
    lock: null,
  }
  expect(monthStats(data, '2026-12', 'me')).toMatchObject({
    counts: { office: 1, remote: 1, leave: 2, half_day: 0 },
    shifts: 4,
    leaveDays: 1,
    plotted: 2,
    myDays: 1,
    myMinutes: 510,
    pending: [{ person: { id: 'pending' } }],
    onLeave: [{ person: { id: 'other' }, leaveDates: ['2026-12-03'] }],
  })
})
