import { useState } from 'react'
import { Check, ChevronRight, FolderPlus, Plus } from 'lucide-react'
import { Avatar, priorities } from '../shared'
import { taskSummary } from '../workflow'
import type { Member, Project, Snapshot, Task } from '../types'
import { dueLabel, localToday, longDay } from './dates'
import './dashboard.css'

interface DashboardProps {
  data: Snapshot
  onOpenProject: (project: Project) => void
  onOpenTask: (task: Task) => void
  onCreateProject: () => void
}

type Summary = ReturnType<typeof taskSummary>

export function TaskOverview({
  groups,
  active,
  count,
}: Pick<Summary, 'groups' | 'active'> & { count: number }) {
  let total = 0
  const segments: string[] = []
  for (const group of groups.values()) {
    if (!group.count) continue
    const start = total
    total += (100 * group.count) / count
    segments.push(`${group.color} ${start}% ${total}%`)
  }

  return (
    <section className="dash-card">
      <header>
        <h2>Task overview</h2>
        <span className="dash-caption">{active.length} active</span>
      </header>
      <div className="dash-summary">
        <div
          className="dash-donut"
          style={{ background: segments.length ? `conic-gradient(${segments.join(',')})` : '#eef0f5' }}
        >
          <div>
            <strong>{count}</strong>
            <span>Total tasks</span>
          </div>
        </div>
        <dl>
          {[...groups].map(([key, group]) => (
            <div key={key}>
              <dt title={group.name + (group.isClosed ? ' · Closed' : ' · Open')}>
                <i style={{ background: group.color }} />
                <span className="dash-cut">{group.name}</span>
                {group.isClosed && <Check size={13} aria-label="Closed" />}
              </dt>
              <dd>{group.count}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

function ProjectProgress({
  data,
  onOpenProject,
  progress,
}: Pick<DashboardProps, 'data' | 'onOpenProject'> & Pick<Summary, 'progress'>) {
  return (
    <section className="dash-card">
      <header>
        <h2>Project progress</h2>
        <span className="dash-caption">Tasks completed</span>
      </header>
      <div className="dash-projects">
        {data.projects.map((project) => {
          const { done, count } = progress.get(project.id)!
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
  active,
  onOpenTask,
  today,
}: Pick<DashboardProps, 'data' | 'onOpenTask'> & Pick<Summary, 'active'> & { today: string }) {
  const [mine, setMine] = useState(false)
  const [late, setLate] = useState(false)
  const projects = new Map(data.projects.map((p) => [p.id, p]))
  const people = new Map(data.members.map((m) => [m.id, m]))
  const deadlines = active.filter(
    (task): task is Deadline => !!task.dueDate && (!mine || task.assigneeId === data.user.id),
  )
  const overdue = deadlines.filter((task) => task.dueDate < today)
  const upcoming = deadlines.filter((task) => task.dueDate >= today)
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
  const { active, groups, progress } = taskSummary(data)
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
            <TaskOverview count={data.tasks.length} active={active} groups={groups} />
            <ProjectProgress data={data} progress={progress} onOpenProject={onOpenProject} />
          </div>
          <Deadlines data={data} onOpenTask={onOpenTask} today={today} active={active} />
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
