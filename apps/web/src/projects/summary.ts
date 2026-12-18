import type { Member, Project, ProjectModule, Snapshot, Task } from '../types'
import { projectStatuses } from '../workflow'

interface Progress {
  closed: number
  overdue: number
}

export interface ModuleSummary extends Progress {
  module: ProjectModule
  tasks: Task[]
  people: Member[]
}

export interface PersonSummary extends Progress {
  member: Member
  assigned: Task[]
  created: Task[]
  commented: Task[]
}

export interface ProjectSummary extends Progress {
  tasks: Task[]
  unassigned: number
  modules: ModuleSummary[]
  people: PersonSummary[]
}

export function summarizeProject(data: Snapshot, project: Project, today: string): ProjectSummary {
  const closedStatuses = new Set(
    projectStatuses(project)
      .filter((s) => s.isClosed)
      .map((s) => s.id),
  )
  const modules: ModuleSummary[] = project.modules.map((module) => ({
    module,
    tasks: [],
    people: [],
    closed: 0,
    overdue: 0,
  }))
  const byModule = new Map(modules.map((row) => [row.module.id, { row, seen: new Set<string>() }]))
  const people: PersonSummary[] = data.members.map((member) => ({
    member,
    assigned: [],
    created: [],
    commented: [],
    closed: 0,
    overdue: 0,
  }))
  const byMember = new Map(people.map((row) => [row.member.id, row]))
  const tasks = data.tasks.filter((task) => task.projectId === project.id)
  const summary: ProjectSummary = { tasks, modules, people: [], closed: 0, overdue: 0, unassigned: 0 }

  // Count the tasks each person discussed, regardless of the number of replies.
  const commenters = new Map(tasks.map((task) => [task.id, new Set<string>()]))
  for (const comment of data.comments) commenters.get(comment.taskId)?.add(comment.authorId)

  for (const task of tasks) {
    const group = byModule.get(task.moduleId)
    group?.row.tasks.push(task)
    const participant = (id: string) => {
      const person = byMember.get(id)
      if (person && group && !group.seen.has(id)) {
        group.row.people.push(person.member)
        group.seen.add(id)
      }
      return person
    }

    const assignee = task.assigneeId ? participant(task.assigneeId) : undefined
    if (!task.assigneeId) summary.unassigned++
    assignee?.assigned.push(task)
    if (task.createdBy) participant(task.createdBy)?.created.push(task)
    for (const id of commenters.get(task.id)!) participant(id)?.commented.push(task)

    // Dates are local calendar days (yyyy-MM-dd), so work due today stays on time.
    const closed = closedStatuses.has(task.status)
    if (closed || (task.dueDate && task.dueDate < today)) {
      const metric = closed ? 'closed' : 'overdue'
      summary[metric]++
      if (group) group.row[metric]++
      if (assignee) assignee[metric]++
    }
  }

  summary.people = people
    .filter((p) => p.assigned.length || p.created.length || p.commented.length)
    .sort((a, b) => b.assigned.length - a.assigned.length)
  return summary
}
