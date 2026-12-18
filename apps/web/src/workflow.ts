import type { Project, Snapshot, Status, Task, WorkflowStatus } from './types'

// Local demo projects and older snapshots predate per-project workflows.
const standard: readonly WorkflowStatus[] = [
  { id: 'todo', name: 'To do', color: '#8991a3', isClosed: false },
  { id: 'progress', name: 'In progress', color: '#4383ed', isClosed: false },
  { id: 'review', name: 'In review', color: '#ed9823', isClosed: false },
  { id: 'done', name: 'Done', color: '#22ab7c', isClosed: true },
]

export function projectStatuses(project: Project) {
  return project.statuses?.length ? project.statuses : standard
}

export function statusFor(project: Project, id: Status): WorkflowStatus {
  return (
    projectStatuses(project).find((status) => status.id === id) ?? {
      id,
      name: 'Unknown status',
      color: '#8991a3',
      isClosed: false,
    }
  )
}

export function initialStatus(project: Project) {
  const statuses = projectStatuses(project)
  return (statuses.find((status) => !status.isClosed) ?? statuses[0]).id
}

export function taskSummary({ projects, tasks }: Pick<Snapshot, 'projects' | 'tasks'>) {
  const progress = new Map(projects.map((project) => [project.id, { count: 0, done: 0 }]))
  const active: Task[] = []
  const groups = new Map<string, { name: string; color: string; isClosed: boolean; count: number }>()
  // A default can be renamed or switch between open and closed before the next
  // project is created. Resolve IDs within each snapshot, then group equivalent labels.
  const byProject = new Map(
    projects.map((project) => {
      const labels = projectStatuses(project).map(({ id, name, color, isClosed }) => {
        const key = (isClosed ? 'closed:' : 'open:') + name
        const group = groups.get(key) ?? { name, color, isClosed, count: 0 }
        groups.set(key, group)
        return [id, group] as const
      })
      return [project.id, new Map(labels)]
    }),
  )
  for (const task of tasks) {
    const stats = progress.get(task.projectId)
    const group = byProject.get(task.projectId)?.get(task.status)
    if (!stats || !group) continue
    group.count++
    stats.count++
    if (group.isClosed) stats.done++
    else active.push(task)
  }
  return { groups, progress, active }
}
