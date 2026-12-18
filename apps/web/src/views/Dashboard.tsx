import { useState } from 'react'
import { ChevronRight, FolderPlus, Plus } from 'lucide-react'
import { Avatar, priorities, statuses } from '../shared'
import type { Member, Project, Snapshot, Status, Task } from '../types'
import { dueLabel, localToday, longDay } from './dates'
import './dashboard.css'

interface DashboardProps {
  data: Snapshot
  onOpenProject: (project: Project) => void
  onOpenTask: (task: Task) => void
  onCreateProject: () => void
}

const statusKeys = Object.keys(statuses) as Status[]

function TaskOverview({ tasks }: { tasks: Task[] }) {
  const counts = { todo: 0, progress: 0, review: 0, done: 0 }
  for (const task of tasks) counts[task.status]++
  let total = 0
  const segments: string[] = []
  for (const key of statusKeys) {
    if (!counts[key]) continue
    const start = total
    total += (100 * counts[key]) / tasks.length
    segments.push(`${statuses[key].color} ${start}% ${total}%`)
  }

  return (
    <section className="dash-card">
      <header>
        <h2>Task overview</h2>
        <span className="dash-caption">{tasks.length - counts.done} active</span>
      </header>
      <div className="dash-summary">
        <div
          className="dash-donut"
          style={{ background: segments.length ? `conic-gradient(${segments.join(',')})` : '#eef0f5' }}
        >
          <div>
            <strong>{tasks.length}</strong>
            <span>Total tasks</span>
          </div>
        </div>
        <dl>
          {statusKeys.map((key) => (
            <div key={key}>
              <dt>
                <i style={{ background: statuses[key].color }} />
                {statuses[key].label}
              </dt>
              <dd>{counts[key]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

function ProjectProgress({ data, onOpenProject }: Pick<DashboardProps, 'data' | 'onOpenProject'>) {
  const totals = new Map(data.projects.map((p) => [p.id, { count: 0, done: 0 }]))
  for (const task of data.tasks) {
    const stat = totals.get(task.projectId)
    if (!stat) continue
    stat.count++
    if (task.status === 'done') stat.done++
  }

  return (
    <section className="dash-card">
      <header>
        <h2>Project progress</h2>
        <span className="dash-caption">Tasks completed</span>
      </header>
      <div className="dash-projects">
        {data.projects.map((project) => {
          const { done, count } = totals.get(project.id)!
          const percent = count ? Math.round((done / count) * 100) : 0
          return (
            <button
              type="button"
              key={project.id}
              className="dash-project"
              onClick={() => onOpenProject(project)}
              title={project.name}
            >
              <i style={{ background: project.color }} />
              <span className="dash-cut">{project.name}</span>
              <span className="dash-meter">
                <span style={{ width: percent + '%', background: project.color }} />
              </span>
              <span className="dash-caption">{count ? `${done} / ${count}` : 'No tasks'}</span>
              <span>{percent}%</span>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
    </section>
  )
}

type Deadline = Task & { dueDate: string }

function DeadlineRow({
  task,
  project,
  member,
  today,
  onOpenTask,
}: {
  task: Deadline
  project: Project
  member?: Member
  today: string
  onOpenTask: DashboardProps['onOpenTask']
}) {
  const due = task.dueDate
  const priority = priorities[task.priority]
  return (
    <button type="button" className="dash-task" onClick={() => onOpenTask(task)} title={task.title}>
      <span className="dash-cut">{task.title}</span>
      <span className="dash-project-label">
        <i style={{ background: project.color }} />
        <span className="dash-cut">{project.name}</span>
      </span>
      <span className="dash-assignee">
        <Avatar member={member} size={24} />
        <span className="dash-cut">{member?.name ?? 'Unassigned'}</span>
      </span>
      <span className="dash-priority">
        <i style={{ background: priority.color }} />
        {priority.label}
      </span>
      <time dateTime={due} title={longDay(due)} data-late={due < today}>
        {dueLabel(due, today)}
      </time>
      <ChevronRight size={15} />
    </button>
  )
}

function Deadlines({
  data,
  onOpenTask,
  today,
}: Pick<DashboardProps, 'data' | 'onOpenTask'> & { today: string }) {
  const [mine, setMine] = useState(false)
  const [late, setLate] = useState(false)
  const projects = new Map(data.projects.map((p) => [p.id, p]))
  const people = new Map(data.members.map((m) => [m.id, m]))
  const active = data.tasks.filter(
    (task): task is Deadline =>
      task.status !== 'done' && !!task.dueDate && (!mine || task.assigneeId === data.user.id),
  )
  const overdue = active.filter((task) => task.dueDate < today)
  const upcoming = active.filter((task) => task.dueDate >= today)
  const tasks = (late ? overdue : upcoming).sort((a, b) => a.dueDate.localeCompare(b.dueDate))

  return (
    <section className="dash-card">
      <header>
        <h2>Deadlines</h2>
        <div className="dash-tabs">
          <button type="button" aria-pressed={!late} onClick={() => setLate(false)}>
            Upcoming ({upcoming.length})
          </button>
          <button type="button" aria-pressed={late} onClick={() => setLate(true)}>
            Overdue ({overdue.length})
          </button>
        </div>
        <select
          aria-label="Deadline assignee"
          value={mine ? 'mine' : 'all'}
          onChange={(e) => setMine(e.target.value === 'mine')}
        >
          <option value="all">Everyone</option>
          <option value="mine">Assigned to me</option>
        </select>
      </header>
      {tasks.length ? (
        tasks.map((task) => (
          <DeadlineRow
            key={task.id}
            task={task}
            project={projects.get(task.projectId)!}
            member={people.get(task.assigneeId ?? '')}
            today={today}
            onOpenTask={onOpenTask}
          />
        ))
      ) : (
        <p className="dash-empty">
          No {late ? 'overdue tasks' : 'upcoming deadlines'}
          {mine ? ' assigned to you' : ''}.
        </p>
      )}
    </section>
  )
}

export function Dashboard({ data, onOpenProject, onOpenTask, onCreateProject }: DashboardProps) {
  const today = localToday()
  const hasProjects = data.projects.length > 0
  const createButton = (
    <button type="button" className="primary dash-create" onClick={onCreateProject}>
      <Plus size={17} /> New project
    </button>
  )

  return (
    <section className="dash" aria-label="Workspace dashboard">
      <header className="dash-header">
        <div>
          <h1>Dashboard</h1>
          <time dateTime={today}>{longDay(today)}</time>
        </div>
        {hasProjects && createButton}
      </header>
      {hasProjects ? (
        <>
          <div className="dash-grid">
            <TaskOverview tasks={data.tasks} />
            <ProjectProgress data={data} onOpenProject={onOpenProject} />
          </div>
          <Deadlines data={data} onOpenTask={onOpenTask} today={today} />
        </>
      ) : (
        <div className="dash-intro">
          <FolderPlus size={34} />
          <h2>Welcome, {data.user.name.split(' ')[0]}</h2>
          <p>Create a project to organize tasks and track deadlines with your team.</p>
          {createButton}
        </div>
      )}
    </section>
  )
}
