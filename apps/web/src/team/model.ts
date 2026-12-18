import type { Member, Snapshot } from '../types'
import { statusFor } from '../workflow'

export interface Person extends Member {
  email: string
  role: 'owner' | 'member'
  verified: boolean
  suspended: boolean
  createdAt: string
  workspaceId: string
  workspaceName: string
  projectCount: number
  taskCount: number
  openCount: number
}

export type Application = Pick<Person, 'id' | 'name' | 'email' | 'createdAt' | 'avatarColor'>
export interface Invite {
  id: string
  email: string | null
  createdAt: string
  expiresAt: string
  requireApproval: boolean
}
export interface TeamData {
  users: Person[]
  pending: Application[]
  invites: Invite[]
}
export type Action =
  | { kind: 'profile' | 'edit' | 'access' | 'reset' | 'remove'; user: Person }
  | { kind: 'approve' | 'reject'; application: Application }
  | { kind: 'revoke'; invite: Invite }
  | { kind: 'invite' }

export const roles = { owner: 'Account Holder', member: 'User' }
export type SortKey = 'name' | 'createdAt' | 'projectCount' | 'openCount' | 'workspaceName'
export type Filter = 'All' | 'Active' | 'Suspended' | 'Pending' | 'Invites'

export function directoryRows(
  users: Person[],
  filter: Filter,
  query: string,
  role: string,
  workspaceId: string,
  sort: SortKey,
  ascending: boolean,
) {
  const term = query.trim().toLowerCase()
  return users
    .filter(
      (user) =>
        (filter === 'All' || filter === (user.suspended ? 'Suspended' : 'Active')) &&
        (!role || role === user.role) &&
        (!workspaceId || user.workspaceId === workspaceId) &&
        [user.name, user.email, user.workspaceName].some((field) => field.toLowerCase().includes(term)),
    )
    .sort((a, b) => {
      const diff =
        sort === 'projectCount' || sort === 'openCount'
          ? a[sort] - b[sort]
          : a[sort].localeCompare(b[sort], undefined, { sensitivity: 'base', numeric: true })
      return (ascending ? diff : -diff) || a.name.localeCompare(b.name)
    })
}

export function demoDirectory(data: Snapshot): TeamData {
  const users = data.members.map((person, index): Person => {
    const tasks = data.tasks.filter((t) => t.assigneeId === person.id)
    return {
      ...person,
      role: person.id === data.user.id ? 'owner' : 'member',
      email:
        person.id === data.user.id
          ? data.user.email
          : person.name.toLowerCase().replaceAll(' ', '.') + '@example.com',
      verified: true,
      suspended: false,
      createdAt: new Date(Date.UTC(2026, index, 4 + index)).toISOString(),
      workspaceId: data.workspace.id,
      workspaceName: data.workspace.name,
      projectCount: data.projects.length,
      taskCount: tasks.length,
      openCount: tasks.filter((task) => {
        const project = data.projects.find((p) => p.id === task.projectId)
        return project && !statusFor(project, task.status).isClosed
      }).length,
    }
  })
  return { users, pending: [], invites: [] }
}

function cell(value: string | number) {
  let text = String(value)
  // A user-controlled name or email must stay text when opened in a spreadsheet.
  if (/^\s*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function directoryCsv(users: Person[]) {
  const rows = [
    [
      'Name',
      'Email',
      'Workspace',
      'Role',
      'Status',
      'Projects',
      'Assigned tasks',
      'Open tasks',
      'Joined',
    ],
    ...users.map((user) => [
      user.name,
      user.email,
      user.workspaceName,
      roles[user.role],
      user.suspended ? 'Suspended' : 'Active',
      user.projectCount,
      user.taskCount,
      user.openCount,
      user.createdAt.slice(0, 10),
    ]),
  ]
  return rows.map((row) => row.map(cell).join(',')).join('\r\n')
}

export function exportDirectory(users: Person[]) {
  const url = URL.createObjectURL(
    new Blob(['\ufeff', directoryCsv(users)], { type: 'text/csv;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'leadssync-team-' + new Date().toISOString().slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
