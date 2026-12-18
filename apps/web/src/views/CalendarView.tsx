import { useState } from 'react'
import { Plus } from 'lucide-react'
import { statusFor } from '../workflow'
import type { Task } from '../types'
import { AddTask, DateNavigation } from './common'
import type { ViewProps } from './common'
import {
  calendarDays,
  dayNumber,
  localToday,
  longDay,
  monthStart,
  monthTitle,
  weekdayName,
} from './dates'

function groupByDueDate(tasks: Task[]) {
  const groups = new Map<string | null, Task[]>()
  for (const task of tasks) {
    const group = groups.get(task.dueDate) ?? []
    group.push(task)
    groups.set(task.dueDate, group)
  }
  return groups
}

export function CalendarView({ tasks, project, onOpen, onCreate }: ViewProps) {
  const today = localToday()
  const [selected, setSelected] = useState(today)
  const [expanded, setExpanded] = useState<string | null>(null)
  const month = monthStart(selected)
  const days = calendarDays(month)
  const groups = groupByDueDate(tasks)
  const undated = groups.get(null) ?? []
  const selectedTasks = groups.get(selected) ?? []

  function event(task: Task) {
    const status = statusFor(project, task.status)
    const label = `${project.key}-${task.number} · ${task.title} · ${status.name}`
    return (
      <button
        key={task.id}
        className="pv-event"
        type="button"
        title={label}
        aria-label={label}
        onClick={() => onOpen(task)}
        style={{ backgroundColor: `color-mix(in srgb, ${status.color} 10%, white)` }}
      >
        <i className="pv-dot" style={{ backgroundColor: status.color }} />
        <span className="pv-ellipsis">{task.title}</span>
      </button>
    )
  }

  return (
    <section className="pv" aria-label="Task calendar">
      <DateNavigation
        title={monthTitle(month)}
        unit="month"
        onMove={(offset) => setSelected(monthStart(month, offset))}
        onToday={() => setSelected(today)}
      >
        <span className="pv-caption">By due date</span>
      </DateNavigation>
      <div className="pv-scroll">
        <div className="pv-month">
          <div className="pv-weekdays">
            {days.slice(0, 7).map((day) => (
              <span key={day}>{weekdayName(day)}</span>
            ))}
          </div>
          {days.map((day) => {
            const items = groups.get(day) ?? []
            const open = expanded === day
            const overflow = items.length > 3
            const label = longDay(day)
            return (
              <div
                key={day}
                className="pv-day"
                data-outside={monthStart(day) !== month}
                data-today={day === today}
                data-selected={day === selected}
              >
                <div className="pv-day-top">
                  <time dateTime={day} aria-label={label}>
                    {dayNumber(day)}
                  </time>
                  <button
                    type="button"
                    title={`Add task due ${label}`}
                    aria-label={`Add task due ${label}`}
                    onClick={() => onCreate(day)}
                  >
                    <Plus size={15} />
                  </button>
                </div>
                <div className="pv-events">
                  {(overflow && !open ? items.slice(0, 2) : items).map(event)}
                  {overflow && (
                    <button
                      className="pv-more"
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? null : day)}
                    >
                      {open ? 'Show less' : `+${items.length - 2} more`}
                    </button>
                  )}
                </div>
                <button
                  className="pv-pick"
                  type="button"
                  aria-label={`${label}, ${items.length} tasks`}
                  aria-pressed={day === selected}
                  onClick={() => setSelected(day)}
                >
                  <time dateTime={day}>{dayNumber(day)}</time>
                  <span>
                    {items.slice(0, 3).map((item) => (
                      <i
                        className="pv-dot"
                        key={item.id}
                        style={{ backgroundColor: statusFor(project, item.status).color }}
                      />
                    ))}
                  </span>
                </button>
              </div>
            )
          })}
        </div>
        <div className="pv-agenda">
          <h4>{longDay(selected)}</h4>
          {selectedTasks.length ? (
            selectedTasks.map(event)
          ) : (
            <span className="pv-caption">No tasks due</span>
          )}
          <AddTask onClick={() => onCreate(selected)} />
        </div>
        {undated.length > 0 && (
          <details className="pv-undated">
            <summary>Without a due date ({undated.length})</summary>
            <div>{undated.map(event)}</div>
          </details>
        )}
      </div>
    </section>
  )
}
