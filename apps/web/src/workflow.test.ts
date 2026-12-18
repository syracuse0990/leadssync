import { describe, expect, it } from 'vitest'
import { sampleWorkspace } from './demo'
import type { WorkflowStatus } from './types'
import { initialStatus, projectStatuses, statusFor, taskSummary } from './workflow'

const {
  projects: [legacy, other],
  tasks: [task],
} = sampleWorkspace()
const released: WorkflowStatus = { id: 'shipped', name: 'Released', color: '#116644', isClosed: true }
const queued: WorkflowStatus = { id: 'done', name: 'Queued', color: '#2266ff', isClosed: false }
const cancelled: WorkflowStatus = {
  id: 'cancelled',
  name: 'Cancelled',
  color: '#878887',
  isClosed: true,
}
const custom = { ...other, statuses: [released, queued, cancelled] }

describe('project workflows', () => {
  it('keeps the four demo lanes when opening a local project without a saved workflow', () => {
    expect(projectStatuses(legacy).map((s) => s.id)).toEqual(['todo', 'progress', 'review', 'done'])
    expect(initialStatus(legacy)).toBe('todo')
    expect(statusFor(legacy, 'done').isClosed).toBe(true)
  })

  it('keeps the snapshot order and starts new tasks in the first open lane', () => {
    expect(projectStatuses(custom)).toEqual([released, queued, cancelled])
    expect(initialStatus(custom)).toBe(queued.id)
    expect(initialStatus({ ...custom, statuses: [cancelled, released] })).toBe(cancelled.id)
    expect(statusFor(custom, 'done')).toEqual(queued)
  })

  it('computes active work and project progress using the closed flag from each project', () => {
    const tasks = [
      { ...task, projectId: legacy.id, status: 'done' },
      { ...task, projectId: custom.id, status: queued.id },
      { ...task, projectId: custom.id, status: cancelled.id },
      { ...task, projectId: custom.id, status: released.id },
    ]
    const { groups, progress, active } = taskSummary({ projects: [legacy, custom], tasks })
    expect(progress.get(legacy.id)).toEqual({ count: 1, done: 1 })
    expect(progress.get(custom.id)).toEqual({ count: 3, done: 2 })
    expect(active).toEqual([tasks[1]])
    expect([...groups.values()].filter((group) => group.count).map((group) => group.name)).toEqual([
      'Done',
      'Released',
      'Queued',
      'Cancelled',
    ])
  })

  it('combines equivalent labels but separates a label that changed completion behavior', () => {
    const changed = {
      ...legacy,
      statuses: [
        { ...queued, id: 'wait', isClosed: true },
        { ...released, id: 'published' },
      ],
    }
    const { groups } = taskSummary({
      projects: [changed, custom],
      tasks: [
        { ...task, projectId: changed.id, status: 'published' },
        { ...task, projectId: custom.id, status: released.id },
      ],
    })
    expect([...groups.values()].filter((group) => group.name === 'Queued')).toHaveLength(2)
    expect([...groups.values()].find((group) => group.name === 'Released')?.count).toBe(2)
  })
})
