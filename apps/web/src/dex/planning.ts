import { dayIndex, localToday, shortDay } from '../views/dates'
import type { DexState, Priority, Timeline } from './types'
import { deployed } from './workflow'

export const priorities = { high: 'High', normal: 'Normal', low: 'Low' } satisfies Record<
  Priority,
  string
>
export const milestones = [
  ['startDate', 'Start date'],
  ['designDate', 'UI sign-off'],
  ['qaDate', 'QA pass'],
  ['targetDate', 'Target release'],
] as const

export const displayDate = (date: string) => shortDay(date) + ', ' + date.slice(0, 4)

export function validDay(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false
  const time = new Date(date + 'T00:00:00Z')
  return Number.isFinite(time.getTime()) && time.toISOString().startsWith(date)
}

export function timelineError(timeline: Timeline) {
  let last: { day: string; label: string } | undefined
  for (const [key, label] of milestones) {
    const day = timeline[key]
    if (!day) continue
    if (!validDay(day)) return 'Enter a valid date for ' + label + '.'
    if (last && day < last.day) return label + ' cannot be earlier than ' + last.label + '.'
    last = { day, label }
  }
  return ''
}

function days(value: number) {
  return value + (value === 1 ? ' day' : ' days')
}

// A return, resubmission or newer design invalidates the previous QA result.
// History stays intact, but only the current handoff counts toward the plan.
export function actualDates({ designs, history, stage }: DexState): Timeline {
  const design = designs.at(-1)
  const approved = design?.feedback.find((entry) => entry.kind === 'approve')
  const result: Timeline = {}
  if (!design || !approved) return result
  result.designDate = localToday(new Date(approved.at))
  if (stage === 'staging' || stage === 'production' || deployed(stage)) {
    const pass = history.findLast((entry) => entry.designId === design.id && entry.action === 'pass')
    if (pass) result.qaDate = localToday(new Date(pass.at))
  }
  if (deployed(stage)) {
    const release = history.findLast(
      (entry) => entry.designId === design.id && entry.action === 'release',
    )
    if (release) result.targetDate = localToday(new Date(release.at))
  }
  return result
}

export function schedule(state: DexState, today = localToday()) {
  const actual = actualDates(state)
  const items = milestones.flatMap(([key, label]) => {
    const date = state.timeline?.[key]
    if (!date) return []
    const recorded = actual[key]
    const daysLeft = dayIndex(today, date)
    const done = !!recorded || (key === 'startDate' && (daysLeft < 0 || state.stage !== 'discovery'))
    const late = !done && daysLeft < 0
    const relative = late
      ? days(-daysLeft) + ' overdue'
      : daysLeft === 0
        ? 'Today'
        : daysLeft === 1
          ? 'Tomorrow'
          : 'In ' + days(daysLeft)
    return [{ key, label, date, recorded, done, late, relative }]
  })
  const next = items.find((item) => !item.done)
  const release = actual.targetDate ?? state.timeline?.targetDate
  const conflicts = release ? state.requirements.filter((r) => r.neededBy && r.neededBy < release) : []
  return { items, next, conflicts, release }
}
