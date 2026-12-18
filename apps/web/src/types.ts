export type Status = string
export interface WorkflowStatus {
  id: Status
  name: string
  color: string
  isClosed: boolean
}
export type Priority = 'low' | 'medium' | 'high' | 'urgent'
export interface Member {
  id: string
  name: string
  avatar?: string
  avatarColor?: string | null
}
export interface User extends Member {
  email: string
  role: 'owner' | 'member' | 'super_admin'
  verified: boolean
  verificationRequired: boolean
}
export interface ModuleSettings {
  methodology: 'default' | 'dex'
  description: string
  analystId: string | null
  developerId: string | null
  qaId: string | null
}
export interface ProjectModule extends Partial<ModuleSettings> {
  id: string
  name: string
  slug: string
}
export type ProjectView = 'Board' | 'List' | 'Timeline' | 'Calendar'
export interface Project {
  id: string
  name: string
  slug: string
  modules: ProjectModule[]
  key: string
  color: string
  description: string
  /** First enabled view opens by default for every module. */
  views?: ProjectView[]
  statuses?: WorkflowStatus[]
  columns?: CustomColumn[]
}
export interface CustomColumn {
  id: string
  name: string
  type: 'text' | 'number' | 'date' | 'dropdown' | 'checkbox' | 'link' | 'email'
  options: string[]
  required: boolean
}
export interface Attachment {
  id: string
  name: string
  size: number
  mimeType: string
}
export interface DescriptionImage {
  attachmentId: string
  offset: number
  concern?: string
  expectedOutput?: string
}
export interface ChecklistItem {
  id: string
  text: string
  done: boolean
}
export interface TaskInput {
  parentId?: string | null
  customValues?: Record<string, string>
  rank?: number
  cover?: 'landscape' | 'palette' | 'pricing' | null
  projectId: string
  moduleId: string
  title: string
  description: string
  descriptionImages?: DescriptionImage[]
  status: Status
  priority: Priority
  tag: string
  assigneeId: string | null
  startDate: string | null
  dueDate: string | null
  checklist: ChecklistItem[]
}
export interface Task extends TaskInput {
  createdBy?: string | null
  attachments?: Attachment[]
  id: string
  number: number
  version: number
  createdAt: string
  updatedAt: string
}
export interface Comment {
  id: string
  taskId: string
  authorId: string
  text: string
  attachments?: Attachment[]
  createdAt: string
}
export interface Activity {
  id: string
  taskId: string
  authorId: string
  text: string
  createdAt: string
}
export interface Snapshot {
  user: User
  workspace: { id: string; name: string; kind: 'company' | 'group' | 'individual'; logoVersion: number }
  members: Member[]
  projects: Project[]
  starredProjects: string[]
  tasks: Task[]
  comments: Comment[]
  activities: Activity[]
}
