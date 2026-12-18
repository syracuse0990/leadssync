import { expect, it } from 'vitest'
import { sampleWorkspace } from '../demo'
import type { Task } from '../types'
import { summarizeProject } from './summary'

const data = sampleWorkspace()
const [web, other] = data.projects
const [creator, reviewer, assignee, outsider] = data.members
const [general] = web.modules
const sales = { id: 'sales', name: 'Sales', slug: 'sales' }
const project = {
  ...web,
  modules: [sales, general],
  statuses: [
    { id: 'done', name: 'Needs review', color: '#bb9955', isClosed: false },
    { id: 'approved', name: 'Approved', color: '#118855', isClosed: true },
  ],
}
const today = '2026-12-19'
const task: Task = {
  ...data.tasks[0],
  projectId: project.id,
  moduleId: general.id,
  status: 'done',
  assigneeId: assignee.id,
  createdBy: creator.id,
  dueDate: '2026-12-18',
}
const subtask = {
  ...task,
  id: 'child',
  parentId: task.id,
  status: 'approved',
}
const outside = {
  ...task,
  id: 'outside',
  projectId: other.id,
  moduleId: other.modules[0].id,
  assigneeId: outsider.id,
}

it('uses project-specific closed flags, includes subtasks and keeps the stored order of modules', () => {
  const dueToday = { ...task, id: 'today', moduleId: sales.id, assigneeId: null, dueDate: today }
  const noDate = { ...task, id: 'later', moduleId: sales.id, assigneeId: null, dueDate: null }
  const tasks = [task, subtask, dueToday, noDate]
  const summary = summarizeProject({ ...data, tasks: [outside, ...tasks], comments: [] }, project, today)
  expect(summary.tasks).toEqual(tasks)
  expect(summary).toMatchObject({ closed: 1, overdue: 1, unassigned: 2 })
  expect(summary.modules).toEqual([
    { module: sales, tasks: [dueToday, noDate], people: [creator], closed: 0, overdue: 0 },
    { module: general, tasks: [task, subtask], people: [assignee, creator], closed: 1, overdue: 1 },
  ])
})

it('distinguishes involvement from assigned workload and counts each discussion once per person', () => {
  const tasks = [task, outside, subtask]
  const comments = [
    { taskId: task.id, authorId: reviewer.id },
    { taskId: task.id, authorId: reviewer.id },
    { taskId: subtask.id, authorId: reviewer.id },
    { taskId: task.id, authorId: assignee.id },
    { taskId: outside.id, authorId: outsider.id },
  ].map((comment, index) => ({
    ...comment,
    id: String(index),
    text: 'Reply',
    createdAt: task.createdAt,
  }))
  const summary = summarizeProject({ ...data, tasks, comments }, project, today)
  expect(summary.people).toEqual([
    {
      member: assignee,
      assigned: [task, subtask],
      created: [],
      commented: [task],
      closed: 1,
      overdue: 1,
    },
    { member: creator, assigned: [], created: [task, subtask], commented: [], closed: 0, overdue: 0 },
    { member: reviewer, assigned: [], created: [], commented: [task, subtask], closed: 0, overdue: 0 },
  ])
  expect(summary.modules[1].people).toEqual([assignee, creator, reviewer])
})

it('keeps empty modules visible without counting unrelated workspace members', () => {
  expect(summarizeProject({ ...data, tasks: [outside] }, web, today)).toEqual({
    tasks: [],
    people: [],
    unassigned: 0,
    closed: 0,
    overdue: 0,
    modules: [{ module: general, tasks: [], people: [], closed: 0, overdue: 0 }],
  })
})

it('supports unassigned tasks with no creator and falls back to the legacy workflow', () => {
  const unassigned = { ...task, createdBy: null, assigneeId: null }
  const summary = summarizeProject({ ...data, tasks: [unassigned], comments: [] }, web, today)
  expect(summary).toMatchObject({ people: [], unassigned: 1, closed: 1, overdue: 0 })
})
