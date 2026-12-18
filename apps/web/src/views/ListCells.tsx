import type { ReactNode } from 'react'
import { ChevronDown, Flag, CalendarDays } from 'lucide-react'
import type { Task, Member, Priority, TaskInput, WorkflowStatus } from '../types'
import { Avatar, priorities } from '../shared'
import { dueLabel, localToday, longDay } from './dates'

type Options = { id: string; label: string }[]
interface InlineFieldProps {
  name: string
  value: string
  options: Options
  onChange: (value: string) => void
  children: ReactNode
  disabled: boolean
}
function InlineField({ name, value, options, onChange, children, disabled }: InlineFieldProps) {
  return (
    <label className="lt-field">
      {children}
      <ChevronDown size={12} />
      <select
        aria-label={name}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

const priorityOptions = Object.entries(priorities).map(([id, priority]) => ({
  id,
  label: priority.label,
}))

interface Props {
  task: Task
  busy: boolean
  options: { people: Map<string, Member>; assignees: Options; statuses: Options }
  status: WorkflowStatus
  edit: (patch: Partial<TaskInput>) => void
}
export function ListCells({ task, busy, options, status, edit }: Props) {
  const person = options.people.get(task.assigneeId ?? '')
  const creator = options.people.get(task.createdBy ?? '')
  const priority = priorities[task.priority]
  const due = task.dueDate
  const today = localToday()

  return (
    <>
      <td>
        <InlineField
          name={'Status for ' + task.title}
          disabled={busy}
          value={task.status}
          options={options.statuses}
          onChange={(status) => edit({ status })}
        >
          <i style={{ backgroundColor: status.color }} className="pv-dot" />
          <span className="pv-ellipsis">{status.name}</span>
        </InlineField>
      </td>
      <td>
        <InlineField
          name={'Assignee for ' + task.title}
          disabled={busy}
          value={task.assigneeId ?? ''}
          options={options.assignees}
          onChange={(value) => edit({ assigneeId: value || null })}
        >
          <Avatar member={person} size={23} />
          <span className="pv-ellipsis">{person?.name ?? 'Unassigned'}</span>
        </InlineField>
      </td>
      <td>
        <InlineField
          name={'Priority for ' + task.title}
          disabled={busy}
          value={task.priority}
          options={priorityOptions}
          onChange={(value) => edit({ priority: value as Priority })}
        >
          <Flag size={13} color={priority.color} fill={priority.color} />
          {priority.label}
        </InlineField>
      </td>
      <td>
        <label
          className={'lt-field lt-date' + (due && due < today && !status.isClosed ? ' lt-late' : '')}
          title={due ? longDay(due) : 'Set a due date'}
        >
          <CalendarDays size={13} />
          {due ? dueLabel(due, today) : 'Set date'}
          <input
            type="date"
            disabled={busy}
            aria-label={'Due date for ' + task.title}
            value={due ?? ''}
            min={task.startDate ?? '0001-01-01'}
            max="9999-12-31"
            onClick={(event) => {
              if (event.currentTarget.showPicker) event.currentTarget.showPicker()
            }}
            onChange={(e) => {
              if (e.currentTarget.validity.valid) edit({ dueDate: e.currentTarget.value || null })
            }}
          />
        </label>
      </td>
      <td className="lt-creator">
        {creator ? (
          <span title={creator.name}>
            <Avatar member={creator} size={22} />
            <span className="pv-ellipsis">{creator.name}</span>
          </span>
        ) : (
          <span title="Creator not recorded">—</span>
        )}
      </td>
    </>
  )
}
