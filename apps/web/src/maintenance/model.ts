import type { Member, Project, WorkflowStatus } from '../types'

export type Space = Pick<Project, 'id' | 'name' | 'color' | 'key'> & {
  visibleToAll: boolean
  memberIds: string[]
}

export interface MaintenanceData {
  statuses: WorkflowStatus[]
  projects: Space[]
  members: (Member & { email: string })[]
}

export interface Changes {
  busy: boolean
  error: string
  clear: () => void
  save: (
    path: string,
    method: 'POST' | 'PUT' | 'DELETE',
    message: string,
    data?: unknown,
  ) => Promise<boolean>
}
