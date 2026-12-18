import { useState } from 'react'
import { format, parseISO, startOfToday } from 'date-fns'
import {
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock3,
  Ellipsis,
  Flag,
  ListChecks,
  MessageSquare,
  Paperclip,
  Plus,
  SquarePen,
} from 'lucide-react'
import { Avatar, priorities, Tag } from './shared'
import { descriptionSummary } from './attachments'
import type { Member, Project, Status, Task, TaskInput, WorkflowStatus } from './types'
import { projectStatuses } from './workflow'
import { insertionRank } from './workspace'
import { Popover } from './ui'

const openIcons = new Map([
  ['progress', CircleDot],
  ['review', Clock3],
])

export function StatusIcon({ status }: { status: WorkflowStatus }) {
  const Icon = status.isClosed ? CheckCircle2 : (openIcons.get(status.id) ?? CircleDashed)
  return (
    <Icon
      size={17}
      stroke={status.isClosed ? 'white' : 'currentColor'}
      fill={status.isClosed ? 'currentColor' : 'none'}
      strokeWidth={2.45}
      className="state-icon"
      style={{ color: status.color }}
      data-variant={status.isClosed ? 'closed' : status.id}
    />
  )
}
export interface DisplayOptions {
  covers: boolean
  descriptions: boolean
  priorities: boolean
  keys: boolean
}
type BoardProps = {
  members: Member[]
  tasks: Task[]
  comments: Map<string, number>
  project: Project
  manual: boolean
  options: DisplayOptions
  onOpen: (task: Task) => void
  onUpdate: (task: Task, patch: Partial<TaskInput>) => Promise<void>
  createIn: (status: Status) => void
}

type CardProps = Pick<BoardProps, 'onOpen' | 'onUpdate' | 'options' | 'project'> & {
  task: Task
  done: boolean
  member?: Member
  comments: number
}

function TaskCard({ task, member, comments, onOpen, onUpdate, options, project, done }: CardProps) {
  const date = task.dueDate ? parseISO(task.dueDate) : null
  const total = task.checklist.length,
    checked = task.checklist.filter((i) => i.done).length
  const cover = options.covers && task.cover
  const priority = priorities[task.priority]
  return (
    <div className="task-card">
      <button className="open-card" aria-label={'Open ' + task.title} onClick={() => onOpen(task)} />
      {cover && <img className="cover" src={'/' + cover + '.svg'} draggable={false} alt="" />}
      <div className="card-top">
        {task.tag ? (
          <Tag name={task.tag} />
        ) : (
          <span className="card-key">
            {project.key}-{task.number}
          </span>
        )}
        {options.keys && task.tag && (
          <span className="card-key">
            {project.key}-{task.number}
          </span>
        )}
        <span className="spacer" />
        {options.priorities && (
          <span
            className="priority-flag"
            title={priority.label + ' priority'}
            aria-label={priority.label + ' priority'}
          >
            <Flag size={14} strokeWidth={2} color={priority.color} fill={priority.color} />
          </span>
        )}
        <Popover label={'Actions for ' + task.title} trigger={<Ellipsis size={17} />}>
          {(close) => (
            <>
              <button
                onClick={() => {
                  close()
                  onOpen(task)
                }}
              >
                <SquarePen /> Edit task
              </button>
              <hr />
              <small>Move to</small>
              {projectStatuses(project).map((status) => (
                <button
                  key={status.id}
                  title={status.name}
                  onClick={() => {
                    close()
                    if (task.status !== status.id)
                      void onUpdate(task, { status: status.id }).catch(() => {})
                  }}
                >
                  <StatusIcon status={status} />
                  <span className="status-label">{status.name}</span>
                  {task.status === status.id && <Check className="trailing" />}
                </button>
              ))}
            </>
          )}
        </Popover>
      </div>
      <h3>{task.title}</h3>
      {options.descriptions && task.description && <p>{descriptionSummary(task)}</p>}
      {total > 0 && (
        <div className="progress-wrap">
          <ListChecks size={16} />
          <span>
            {checked}/{total}
          </span>
          <div className="progress-track" aria-label={checked + ' of ' + total + ' steps complete'}>
            <div
              style={{
                width: (checked / total) * 100 + '%',
                background: checked === total ? '#24b382' : undefined,
              }}
            />
          </div>
        </div>
      )}
      <div className="card-meta">
        {date && (
          <span className={!done && date < startOfToday() ? 'overdue' : ''} title={task.dueDate ?? ''}>
            <CalendarDays size={14} />
            {format(date, 'MMM d')}
          </span>
        )}
        {!!task.attachments?.length && (
          <span title={task.attachments.length + ' attachments'}>
            <Paperclip size={14} />
            {task.attachments.length}
          </span>
        )}
        {comments > 0 && (
          <span aria-label={comments + ' comments'}>
            <MessageSquare size={14} />
            {comments}
          </span>
        )}
        <span className="spacer" />
        <Avatar member={member} size={25} />
      </div>
    </div>
  )
}

export function Board({ tasks, members, comments, manual, createIn, ...cardProps }: BoardProps) {
  const [moving, setMoving] = useState<Task>()
  const [target, setTarget] = useState<{ status: Status; before?: string }>()
  const [hidden, setHidden] = useState<Status[]>([])
  const statuses = projectStatuses(cardProps.project)
  const columns = new Map(statuses.map(({ id }) => [id, [] as Task[]]))
  for (const task of tasks) columns.get(task.status)?.push(task)
  const stop = () => {
    setMoving(undefined)
    setTarget(undefined)
  }
  function drop(status: Status, before?: string) {
    if (!moving) return
    stop()
    if (!manual && moving.status === status) return
    const column = columns.get(status)!.filter((t) => t.id !== moving.id)
    const rank = insertionRank(column, before)
    void cardProps.onUpdate(moving, { status, rank }).catch(() => {})
  }
  return (
    <div className="board" aria-label="Project board">
      {statuses.map((meta) => {
        const status = meta.id
        const column = columns.get(status)!
        const collapsed = hidden.includes(status)
        const active = target?.status === status
        if (collapsed)
          return (
            <button
              key={status}
              className="folded"
              onClick={() => setHidden(hidden.filter((s) => s !== status))}
              title={'Expand ' + meta.name}
            >
              <StatusIcon status={meta} />
              <span className="status-label">
                {meta.name} · {column.length}
              </span>
            </button>
          )
        return (
          <section
            key={status}
            aria-label={meta.name}
            className={'lane' + (active ? ' target' : '')}
            onDragOver={(e) => {
              if (!moving) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const before = manual
                ? [...e.currentTarget.querySelectorAll<HTMLElement>('[data-task]')].find((el) => {
                    const r = el.getBoundingClientRect()
                    return el.dataset.task !== moving.id && e.clientY < r.y + r.height / 2
                  })?.dataset.task
                : undefined
              if (!active || target?.before !== before) setTarget({ status, before })
            }}
            onDrop={(e) => {
              e.preventDefault()
              drop(status, target?.before)
            }}
          >
            <header className="lane-head">
              <StatusIcon status={meta} />
              <h2 className="status-label" title={meta.name}>
                {meta.name}
              </h2>
              <span className="lane-count">{column.length}</span>
              <Popover label={meta.name + ' options'} trigger={<Ellipsis size={17} />}>
                {(close) => (
                  <>
                    <button
                      onClick={() => {
                        close()
                        createIn(status)
                      }}
                    >
                      <Plus /> Add task
                    </button>
                    <button
                      onClick={() => {
                        close()
                        setHidden([...hidden, status])
                      }}
                    >
                      Collapse column
                    </button>
                  </>
                )}
              </Popover>
              <button
                className="icon-btn"
                aria-label={'Add task to ' + meta.name}
                title="Add task"
                onClick={() => createIn(status)}
              >
                <Plus size={18} />
              </button>
            </header>
            {column.map((task) => (
              <div
                key={task.id}
                data-task={task.id}
                draggable
                className={
                  'card-wrap' +
                  (moving?.id === task.id ? ' dragging' : '') +
                  (active && target?.before === task.id ? ' insert' : '')
                }
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', task.id)
                  setMoving(task)
                }}
                onDragEnd={stop}
              >
                <TaskCard
                  {...cardProps}
                  done={meta.isClosed}
                  task={task}
                  member={members.find((m) => m.id === task.assigneeId)}
                  comments={comments.get(task.id) ?? 0}
                />
              </div>
            ))}
            <button
              className={'lane-add' + (active && !target?.before ? ' insert' : '')}
              onClick={() => createIn(status)}
            >
              <Plus size={16} />
              Add task
            </button>
          </section>
        )
      })}
    </div>
  )
}
