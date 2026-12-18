import { dayIndex } from '../../views/dates'
import { minutes, type CalendarData } from '../model'

export function dateRange(start: string, end: string, skipWeekends: boolean) {
  if (!start) return { days: 0, error: '' }
  const span = dayIndex(start, end || start) + 1
  if (span < 1) return { days: 0, error: 'Choose an end date on or after the start date.' }
  if (span > 63) return { days: 0, error: 'Choose a range of 63 days or less.' }
  if (!skipWeekends) return { days: span, error: '' }
  const first = new Date(start).getUTCDay()
  let days = 0
  for (let i = 0; i < span; i++) {
    const day = (first + i) % 7
    if (day !== 0 && day !== 6) days++
  }
  return { days, error: days ? '' : 'Include a weekday or turn off Skip weekends.' }
}

export function monthStats(data: CalendarData, month: string, userId: string) {
  const byMember = new Map(
    data.members.map((person) => [
      person.id,
      { person, shifts: 0, remote: 0, half_day: 0, leaveDates: [] as string[] },
    ]),
  )
  const counts = { office: 0, remote: 0, half_day: 0, leave: 0 }
  const myDates = new Set<string>()
  let myMinutes = 0
  let shifts = 0
  for (const entry of data.entries) {
    if (!entry.date.startsWith(month)) continue
    shifts++
    counts[entry.type]++
    if (entry.userId === userId) {
      myMinutes += minutes(entry)
      myDates.add(entry.date)
    }
    const member = byMember.get(entry.userId)
    if (!member) continue
    member.shifts++
    if (entry.type === 'leave' && !member.leaveDates.includes(entry.date))
      member.leaveDates.push(entry.date)
    if (entry.type === 'remote' || entry.type === 'half_day') member[entry.type]++
  }

  // A suspended member with historical shifts still belongs in that month's totals.
  const members = [...byMember.values()].filter((row) => !row.person.suspended || row.shifts)
  const pending = members.filter((row) => !row.shifts)
  const onLeave = members
    .filter((row) => row.leaveDates.length)
    .sort((a, b) => b.leaveDates.length - a.leaveDates.length)
  return {
    counts,
    shifts,
    members,
    onLeave,
    leaveDays: onLeave.reduce((sum, member) => sum + member.leaveDates.length, 0),
    pending,
    plotted: members.length - pending.length,
    myDays: myDates.size,
    myMinutes,
  }
}

export type Stats = ReturnType<typeof monthStats>
