export const typeMeta = {
  office: { label: 'On-site', color: '#14845e' },
  remote: { label: 'Remote', color: '#1876bc' },
  leave: { label: 'Leave', color: '#b76b09' },
  half_day: { label: 'Half day', color: '#7952ce' },
}

export type ShiftType = keyof typeof typeMeta
export interface Shift {
  userId: string
  date: string
  startTime: string
  endTime: string
  type: ShiftType
  note: string
}
export interface ShiftInput extends Shift {
  endDate: string
  skipWeekends: boolean
}
export interface Entry extends Shift {
  id: string
  runStart: string
  runEnd: string
}
export interface Person {
  id: string
  name: string
  color: string
  suspended?: boolean
}
export interface Holiday {
  id: string | null
  date: string
  name: string
  type: 'national' | 'local' | 'special'
}
export interface CalendarData {
  entries: Entry[]
  members: Person[]
  holidays: Holiday[]
  lock: null | { lockedBy: string; lockedAt: string }
  myColor: string
}
export type Editor = 'create' | Entry | null
export type PanelTab = 'summary' | 'plot'
export interface PanelProps {
  data: CalendarData
  month: string
  selectedDate: string
  currentUserId: string
  canManage: boolean
  editor: Editor
  tab: PanelTab
  busy: boolean
  error: string
  onTab: (tab: PanelTab) => void
  onEdit: (editor: Editor) => void
  onSave: (input: ShiftInput, wholeRun: boolean) => void
  onRemove: (entry: Entry, wholeRun: boolean) => void
}

export function fmtTime(value: string) {
  const [h, m] = value.split(':')
  return `${+h % 12 || 12}:${m} ${+h >= 12 ? 'PM' : 'AM'}`
}
export function minutes(shift: Shift) {
  const total = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  return total(shift.endTime) - total(shift.startTime)
}
export function fmtDuration(mins: number) {
  return Math.floor(mins / 60) + 'h' + (mins % 60 ? ' ' + (mins % 60) + 'm' : '')
}
