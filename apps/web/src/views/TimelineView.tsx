import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, CalendarPlus } from 'lucide-react'
import { Avatar } from '../shared'
import { statusFor } from '../workflow'
import type { Task, WorkflowStatus } from '../types'
import { AddTask, DateNavigation } from './common'
import type { ViewProps } from './common'
import {
  addDays,
  dayIndex,
  dayNumber,
  localToday,
  longDay,
  monday,
  shortDay,
  weekdayName,
} from './dates'

function rangeLabel(first: string, last: string) {
  if (first === last) return longDay(first)
  const start =
    shortDay(first) + (first.slice(0, 4) === last.slice(0, 4) ? '' : ', ' + first.slice(0, 4))
  const end = first.slice(0, 7) === last.slice(0, 7) ? dayNumber(last) : shortDay(last)
  return `${start} – ${end}, ${last.slice(0, 4)}`
}

interface BarProps {
  task: Task
  status: WorkflowStatus
  first: string
  count: number
  onJump: (date: string) => void
  onOpen: (task: Task) => void
}

function TimelineBar({ task, status, first, count, onJump, onOpen }: BarProps) {
  const start = task.startDate ?? task.dueDate
  const end = task.dueDate ?? task.startDate
  if (!start || !end) {
    return (
      <button type="button" className="pv-jump" onClick={() => onOpen(task)}>
        <CalendarPlus size={13} /> Set dates
      </button>
    )
  }
  const left = dayIndex(first, start)
  const right = dayIndex(first, end) + 1
  if (left >= count || right <= 0) {
    const later = left >= count
    const target = later ? start : end
    return (
      <button
        type="button"
        className="pv-jump"
        data-later={later}
        onClick={() => onJump(target)}
        title={`Jump to ${longDay(target)}`}
      >
        {later ? (
          <>
            {shortDay(target)} <ArrowRight size={13} />
          </>
        ) : (
          <>
            <ArrowLeft size={13} /> {shortDay(target)}
          </>
        )}
      </button>
    )
  }
  const label = `${task.title} · ${status.name} · ${rangeLabel(start, end)}`
  return (
    <button
      type="button"
      className="pv-bar"
      data-before={left < 0}
      data-after={right > count}
      style={
        {
          gridColumn: `${Math.max(0, left) + 1} / ${Math.min(count, right) + 1}`,
          '--pv-color': status.color,
        } as CSSProperties
      }
      title={label}
      aria-label={label}
      onClick={() => onOpen(task)}
    >
      {Math.min(count, right) - Math.max(0, left) > 1 && (
        <span className="pv-ellipsis">{status.name}</span>
      )}
    </button>
  )
}

export function TimelineView({ tasks, members, project, onOpen, onCreate }: ViewProps) {
  const today = localToday()
  const [anchor, setAnchor] = useState(today)
  const [count, setCount] = useState(() => (window.matchMedia('(max-width: 760px)').matches ? 7 : 14))
  const scroller = useRef<HTMLDivElement>(null)
  const first = monday(anchor)
  const days = Array.from({ length: count }, (_, i) => addDays(first, i))
  const people = new Map(members.map((m) => [m.id, m]))

  // On narrow screens bring the user's chosen date into view past the sticky task column.
  const scrollToAnchor = useCallback(() => {
    const node = scroller.current
    const axis = node?.querySelector<HTMLElement>('.pv-axis')
    if (!node || !axis) return
    const rail = axis.offsetLeft
    node.scrollLeft =
      ((dayIndex(first, anchor) + 0.5) * axis.offsetWidth) / count - (node.clientWidth - rail) / 2
  }, [first, anchor, count])
  useLayoutEffect(scrollToAnchor, [scrollToAnchor])

  return (
    <section className="pv" aria-label="Task timeline">
      <DateNavigation
        title={rangeLabel(first, days[count - 1])}
        unit={count === 7 ? 'week' : `${count / 7} weeks`}
        onMove={(offset) => setAnchor(addDays(first, count * offset))}
        onToday={() => (anchor === today ? scrollToAnchor() : setAnchor(today))}
      >
        <select
          aria-label="Timeline range"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        >
          <option value="7">1 week</option>
          <option value="14">2 weeks</option>
          <option value="28">4 weeks</option>
        </select>
      </DateNavigation>
      <div className="pv-scroll" ref={scroller}>
        <div className="pv-timeline" style={{ '--pv-count': count } as CSSProperties}>
          <div className="pv-line pv-head">
            <div className="pv-rail">Task</div>
            <div className="pv-axis">
              {days.map((day) => (
                <time key={day} dateTime={day} title={longDay(day)} data-today={day === today}>
                  {weekdayName(day)} <b>{dayNumber(day)}</b>
                </time>
              ))}
            </div>
          </div>
          <div className="pv-gridlines" aria-hidden="true">
            {days.map((day) => (
              <span key={day} data-today={day === today} />
            ))}
          </div>
          {tasks.map((task) => (
            <div className="pv-line" key={task.id}>
              <button type="button" className="pv-rail" onClick={() => onOpen(task)} title={task.title}>
                <Avatar member={people.get(task.assigneeId ?? '')} size={24} />
                <span className="pv-ellipsis">
                  <span className="pv-key">
                    {project.key}-{task.number}
                  </span>
                  {task.title}
                </span>
              </button>
              <div className="pv-track">
                <TimelineBar
                  task={task}
                  status={statusFor(project, task.status)}
                  first={first}
                  count={count}
                  onJump={setAnchor}
                  onOpen={onOpen}
                />
              </div>
            </div>
          ))}
          <div className="pv-rail">
            <AddTask onClick={() => onCreate()} />
          </div>
        </div>
      </div>
    </section>
  )
}
