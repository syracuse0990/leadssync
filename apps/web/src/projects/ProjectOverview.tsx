import { useMemo, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  FolderClosed,
  Plus,
  Settings2,
  Star,
  UserRoundMinus,
  X,
} from 'lucide-react'
import { Avatar } from '../shared'
import type { Member, Project, ProjectModule, Snapshot, Task } from '../types'
import { TaskOverview } from '../views/Dashboard'
import { dueLabel, localToday, longDay } from '../views/dates'
import { statusFor, taskSummary } from '../workflow'
import { summarizeProject, type ModuleSummary, type PersonSummary } from './summary'
import './overview.css'

interface Props {
  project: Project
  data: Snapshot
  onSettings: () => void
  onAddModule: () => void
  onModule: (module: ProjectModule) => void
  onTask: (task: Task) => void
  starred: boolean
  ordering: boolean
  onStar: () => void
}

type TaskListProps = Pick<Props, 'project' | 'onTask'> & {
  today: string
  members: Map<string, Member>
  tasks: Task[]
  empty?: string
}

export function TaskList({ tasks, project, onTask, today, members, empty }: TaskListProps) {
  const [limit, show] = useState(30)
  const modules = new Map(project.modules.map((m) => [m.id, m.name]))
  if (!tasks.length) return <p className="po-empty">{empty ?? 'No matching tasks.'}</p>
  return (
    <div className="po-task-list">
      {tasks.slice(0, limit).map((task) => {
        const status = statusFor(project, task.status)
        return (
          <button key={task.id} type="button" onClick={() => onTask(task)} title={task.title}>
            <i style={{ background: status.color }} />
            <span className="po-task-title">
              <strong className="dash-cut">{task.title}</strong>
              <small className="dash-cut">
                {modules.get(task.moduleId)} · {status.name}
              </small>
            </span>
            <Avatar member={members.get(task.assigneeId ?? '')} size={23} />
            {task.dueDate && (
              <time
                dateTime={task.dueDate}
                title={longDay(task.dueDate)}
                data-late={!status.isClosed && task.dueDate < today}
              >
                {dueLabel(task.dueDate, today)}
              </time>
            )}
          </button>
        )
      })}
      {tasks.length > limit && (
        <button className="text-link" onClick={() => show(limit + 30)}>
          Show more tasks ({tasks.length - limit} left)
        </button>
      )}
    </div>
  )
}

function ModuleRow({ row, onModule }: { row: ModuleSummary; onModule: Props['onModule'] }) {
  const { module, people, tasks, closed, overdue } = row
  return (
    <button
      className="po-row po-module"
      onClick={() => onModule(module)}
      aria-label={'Open module ' + module.name}
      aria-description={
        closed +
        ' of ' +
        tasks.length +
        ' completed, ' +
        overdue +
        ' overdue. ' +
        people.map((p) => p.name).join(', ')
      }
    >
      <span className="po-name">
        <FolderClosed size={16} />
        <span className="dash-cut" title={module.name}>
          {module.name}
        </span>
      </span>
      <span className="po-members" title={people.map((p) => p.name).join(', ')}>
        {people.slice(0, 3).map((p) => (
          <Avatar key={p.id} member={p} size={24} />
        ))}
        {people.length > 3 && <small>+{people.length - 3}</small>}
        {!people.length && '—'}
      </span>
      {tasks.length ? (
        <span className="po-progress" title={closed + ' of ' + tasks.length + ' completed'}>
          <span className="dash-meter">
            <span style={{ width: (100 * closed) / tasks.length + '%' }} />
          </span>
          <span>
            {closed} / {tasks.length}
          </span>
        </span>
      ) : (
        <span className="dash-caption">No tasks</span>
      )}
      <span data-late={overdue > 0}>{overdue}</span>
      <ChevronRight size={15} />
    </button>
  )
}

const roles = { assigned: 'Assigned', created: 'Created', commented: 'Commented on' }
type Role = keyof typeof roles

function Contributions({ person, ...props }: { person: PersonSummary } & Omit<TaskListProps, 'tasks'>) {
  const [role, setRole] = useState<Role>(
    person.assigned.length ? 'assigned' : person.created.length ? 'created' : 'commented',
  )
  return (
    <div className="po-contributions">
      <div className="dash-tabs" role="group" aria-label="Involvement">
        {(Object.keys(roles) as Role[]).map((key) => (
          <button key={key} aria-pressed={key === role} onClick={() => setRole(key)}>
            {roles[key]} ({person[key].length})
          </button>
        ))}
      </div>
      <TaskList key={role} {...props} tasks={person[role]} />
    </div>
  )
}

export function People({
  summary,
  data,
  ...props
}: { summary: ReturnType<typeof summarizeProject>; data: Snapshot } & Omit<TaskListProps, 'tasks'>) {
  const [expanded, setExpanded] = useState<string>()
  const [scope, setScope] = useState('')
  const selected = summary.modules.find((row) => row.module.id === scope)
  const { project, today } = props
  const people = useMemo(
    () =>
      selected
        ? summarizeProject({ ...data, tasks: selected.tasks }, project, today).people
        : summary.people,
    [selected, data, project, today, summary],
  )
  return (
    <section className="dash-card" aria-label="People">
      <header>
        <h2>
          People <span>{people.length}</span>
        </h2>
        {summary.modules.length > 1 ? (
          <select
            aria-label="Filter people by module"
            value={selected?.module.id ?? ''}
            onChange={(e) => {
              setScope(e.target.value)
              setExpanded(undefined)
            }}
          >
            <option value="">All modules</option>
            {summary.modules.map(({ module }) => (
              <option key={module.id} value={module.id}>
                {module.name}
              </option>
            ))}
          </select>
        ) : (
          people.length > 0 && <span className="dash-caption">Progress on assigned tasks</span>
        )}
      </header>
      {!people.length ? (
        <p className="po-empty">
          People appear here when they create, comment on or are assigned a task.
        </p>
      ) : (
        <>
          <div className="po-row po-labels po-person">
            <span>Person</span>
            <span>Assigned</span>
            <span>Completed</span>
            <span>Overdue</span>
          </div>
          {people.map((person) => {
            const { member, assigned, closed, overdue } = person
            const selected = expanded === member.id
            return (
              <div key={member.id}>
                <button
                  className="po-row po-person"
                  aria-label={'Tasks for ' + member.name}
                  aria-description={
                    assigned.length + ' assigned, ' + closed + ' completed, ' + overdue + ' overdue'
                  }
                  aria-expanded={selected}
                  onClick={() => setExpanded(selected ? undefined : member.id)}
                >
                  <span className="po-name">
                    <Avatar member={member} size={27} />
                    <span className="dash-cut" title={member.name}>
                      {member.name}
                    </span>
                  </span>
                  <span>{assigned.length}</span>
                  <span>{closed}</span>
                  <span data-late={overdue > 0}>{overdue}</span>
                  <ChevronRight size={15} />
                </button>
                {selected && <Contributions person={person} {...props} />}
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}

export function ProjectOverview({
  data,
  project,
  starred,
  ordering,
  onStar,
  onSettings,
  onAddModule,
  onModule,
  onTask,
}: Props) {
  const today = localToday()
  const summary = useMemo(() => summarizeProject(data, project, today), [data, project, today])
  const { tasks, modules, closed, overdue, unassigned } = summary
  const { groups, active } = taskSummary({ projects: [project], tasks })
  const deadlines = active.filter((t) => t.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const [filter, setFilter] = useState<string>()
  const metrics = [
    { label: 'Open tasks', count: active.length, icon: CircleDashed, items: () => active },
    {
      label: 'Completed',
      count: closed,
      icon: CheckCircle2,
      items: () => tasks.filter((t) => statusFor(project, t.status).isClosed),
    },
    { label: 'Overdue', count: overdue, icon: CalendarClock, items: () => deadlines.slice(0, overdue) },
    {
      label: 'Unassigned',
      count: unassigned,
      icon: UserRoundMinus,
      items: () => tasks.filter((t) => !t.assigneeId),
    },
  ]
  const selected = metrics.find((m) => m.label === filter)
  const members = useMemo(
    () => new Map(data.members.map((member) => [member.id, member])),
    [data.members],
  )
  const list = { project, onTask, today, members }

  return (
    <div className="section-area po-area">
      <section className="dash project-overview" aria-label="Project overview">
        <header className="po-header">
          <div className="po-intro">
            <div className="po-title">
              <h1>{project.name}</h1>
              <button
                className="icon-btn"
                title={starred ? 'Unstar project' : 'Star project'}
                aria-pressed={starred}
                disabled={ordering}
                onClick={onStar}
              >
                <Star
                  size={19}
                  fill={starred ? '#ffc44e' : 'none'}
                  color={starred ? '#f3ab29' : 'currentColor'}
                />
              </button>
            </div>
            <div className="po-description">
              <span>
                <i style={{ background: project.color }} />
                {project.key}
              </span>
              {project.description && <p>{project.description}</p>}
            </div>
          </div>
          <div className="po-actions">
            <button type="button" className="secondary" onClick={onSettings}>
              <Settings2 /> Project settings
            </button>
            <button type="button" className="primary" onClick={onAddModule}>
              <Plus /> Add module
            </button>
          </div>
        </header>

        <section className="dash-card po-metrics" aria-label="Task counts">
          <div className="po-stats">
            {metrics.map(({ label, count, icon: Icon }) => (
              <button
                key={label}
                onClick={() => setFilter(filter === label ? undefined : label)}
                aria-expanded={filter === label}
              >
                <span>
                  <Icon size={18} />
                </span>
                <span>
                  {label}
                  <strong>{count}</strong>
                </span>
              </button>
            ))}
          </div>
          {selected && (
            <section className="po-matches" aria-label={selected.label}>
              <div>
                <h2>{selected.label}</h2>
                <button
                  className="icon-btn"
                  aria-label="Close task list"
                  onClick={() => setFilter(undefined)}
                >
                  <X size={16} />
                </button>
              </div>
              <TaskList key={selected.label} {...list} tasks={selected.items()} />
            </section>
          )}
        </section>

        <div className="po-columns">
          <div>
            <section className="dash-card" aria-label="Modules">
              <header>
                <h2>
                  Modules <span>{modules.length}</span>
                </h2>
              </header>
              <div className="po-row po-labels po-module">
                <span>Module</span>
                <span className="po-members">People</span>
                <span>Completed</span>
                <span>Overdue</span>
              </div>
              {modules.map((row) => (
                <ModuleRow key={row.module.id} row={row} onModule={onModule} />
              ))}
            </section>
            <People data={data} summary={summary} {...list} />
          </div>
          <div>
            <TaskOverview groups={groups} active={active} count={tasks.length} />
            <section className="dash-card po-deadlines" aria-label="Deadlines">
              <header>
                <h2>Deadlines</h2>
                {overdue > 0 && <span data-late="true">{overdue} overdue</span>}
              </header>
              <TaskList {...list} tasks={deadlines} empty="No open tasks with due dates." />
            </section>
          </div>
        </div>
      </section>
    </div>
  )
}
