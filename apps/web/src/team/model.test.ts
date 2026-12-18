import { describe, expect, it } from 'vitest'
import { sampleWorkspace } from '../demo'
import { demoDirectory, directoryCsv, directoryRows } from './model'

const data = sampleWorkspace()
const { users } = demoDirectory(data)

describe('Team directory', () => {
  it('counts only the tasks assigned to each person and identifies the demo owner', () => {
    expect(users.filter((person) => person.role === 'owner').map((person) => person.id)).toEqual([
      data.user.id,
    ])
    for (const user of users) {
      const tasks = data.tasks.filter((task) => task.assigneeId === user.id)
      expect(user.taskCount).toBe(tasks.length)
      expect(user.openCount).toBe(tasks.filter((task) => task.status !== 'done').length)
    }
  })

  it('combines access, workspace, role and text filters before sorting by workload', () => {
    const base = {
      ...users[0],
      suspended: true,
      workspaceId: 'a',
      email: 'case@example.test',
      role: 'member' as const,
    }
    const busy = { ...base, name: 'Lee', openCount: 12 }
    const free = { ...base, name: 'Sam', openCount: 2 }
    const people = [
      free,
      { ...base, suspended: false },
      { ...base, workspaceId: 'b' },
      { ...base, role: 'owner' as const },
      { ...base, email: 'no-match@example.test' },
      busy,
    ]
    expect(directoryRows(people, 'Suspended', '  CASE@', 'member', 'a', 'openCount', false)).toEqual([
      busy,
      free,
    ])
    expect(people[0]).toBe(free)
  })

  it('quotes CSV fields and protects spreadsheet readers from formula-like member data', () => {
    const row = {
      ...users[0],
      name: ' =1+2',
      email: '+tag@example.test',
      workspaceName: 'Design, "East"',
    }
    const csv = directoryCsv([row]).split('\r\n')
    expect(csv).toHaveLength(2)
    expect(csv[1]).toContain(`"' =1+2","'+tag@example.test","Design, ""East"""`)
  })
})
