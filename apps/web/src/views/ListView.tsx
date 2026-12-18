import { useState } from 'react'
import type { ReactNode } from 'react'
import { CheckCircle2, ChevronDown, Circle, Flag } from 'lucide-react'
import { Avatar, priorities, Tag } from '../shared'
import { projectStatuses, statusFor } from '../workflow'
import type { Priority, Task, TaskInput } from '../types'
import { AddTask } from './common'
import type { ViewProps } from './common'
import { dueLabel, localToday, longDay } from './dates'

const columns = ['Task', 'Status', 'Priority', 'Assignee', 'Due date', 'Tag']

interface InlineFieldProps {
  name: string
  value: string
  options: { id: string; label: string }[]
  onChange: (value: string) => void
  children: ReactNode
  disabled: boolean
}

function InlineField({ name, value, options, onChange, children, disabled }: InlineFieldProps) {
  return (
    <label className="pv-edit">
      {children}
      <ChevronDown className="pv-arrow" size={13} />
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

export function ListView({ tasks, members, project, onOpen, onUpdate, onCreate }: ViewProps) {
  const [pending, setPending] = useState<string[]>([])
  const statuses = projectStatuses(project)
  const statusOptions = statuses.map(({ id, name }) => ({ id, label: name }))
  const firstOpen = statuses.find((status) => !status.isClosed)
  const firstClosed = statuses.find((status) => status.isClosed)
  const people = new Map(members.map((person) => [person.id, person]))
  const assignees = [
    { id: '', label: 'Unassigned' },
    ...members.map((m) => ({ id: m.id, label: m.name })),
  ]
  const today = localToday()

  async function update(task: Task, patch: Partial<TaskInput>) {
    setPending((ids) => [...ids, task.id])
    try {
      await onUpdate(task, patch)
    } catch {
      // The workspace reports the server error. Keep the previous controlled value.
    } finally {
      setPending((ids) => ids.filter((id) => id !== task.id))
    }
  }

  return (
    <section className="pv" aria-label="Task list">
      <div className="pv-scroll">
        <table className="pv-list" aria-label={`${project.name} tasks`}>
          <thead>
            <tr>
              {columns.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const person = people.get(task.assigneeId ?? '')
              const status = statusFor(project, task.status)
              const priority = priorities[task.priority]
              const busy = pending.includes(task.id)
              const done = status.isClosed
              const next = done ? firstOpen : firstClosed
              const due = task.dueDate
              return (
                <tr key={task.id} aria-busy={busy}>
                  <td>
                    <div className="pv-title">
                      <button
                        className={done ? 'pv-check pv-complete' : 'pv-check'}
                        type="button"
                        aria-label={`${done ? 'Reopen' : 'Complete'} ${task.title}`}
                        disabled={busy || !next}
                        title={
                          next
                            ? 'Move to ' + next.name
                            : `This project has no ${done ? 'open' : 'closed'} status`
                        }
                        onClick={() => next && update(task, { status: next.id })}
                      >
                        {done ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                      </button>
                      <button
                        type="button"
                        className="pv-open"
                        onClick={() => onOpen(task)}
                        title={task.title}
                      >
                        <span className="pv-key">
                          {project.key}-{task.number}
                        </span>
                        <span className="pv-ellipsis">{task.title}</span>
                      </button>
                    </div>
                  </td>
                  <td>
                    <InlineField
                      name={`Status for ${task.title}`}
                      disabled={busy}
                      value={task.status}
                      options={statusOptions}
                      onChange={(value) => update(task, { status: value })}
                    >
                      <span
                        className="pv-status"
                        title={status.name}
                        style={{ backgroundColor: `color-mix(in srgb, ${status.color} 11%, white)` }}
                      >
                        <i className="pv-dot" style={{ backgroundColor: status.color }} />
                        <span className="pv-ellipsis">{status.name}</span>
                      </span>
                    </InlineField>
                  </td>
                  <td>
                    <InlineField
                      name={`Priority for ${task.title}`}
                      disabled={busy}
                      value={task.priority}
                      options={priorityOptions}
                      onChange={(value) => update(task, { priority: value as Priority })}
                    >
                      <Flag size={14} color={priority.color} fill={priority.color} /> {priority.label}
                    </InlineField>
                  </td>
                  <td>
                    <InlineField
                      name={`Assignee for ${task.title}`}
                      disabled={busy}
                      value={task.assigneeId ?? ''}
                      options={assignees}
                      onChange={(value) => update(task, { assigneeId: value || null })}
                    >
                      <Avatar member={person} size={23} />
                      <span className="pv-ellipsis">{person?.name ?? 'Unassigned'}</span>
                    </InlineField>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={due && due < today && !done ? 'pv-date pv-late' : 'pv-date'}
                      title={due ? longDay(due) : 'Set a due date'}
                      onClick={() => onOpen(task)}
                    >
                      {due ? dueLabel(due, today) : 'No date'}
                    </button>
                  </td>
                  <td>{task.tag && <Tag name={task.tag} />}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!tasks.length && <p className="pv-empty">No tasks to display</p>}
        <AddTask onClick={() => onCreate()} />
      </div>
    </section>
  )
}
