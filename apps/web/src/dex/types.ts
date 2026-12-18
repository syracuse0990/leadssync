import type { Attachment } from '../types'

export type Methodology = 'default' | 'dex'
export type Timeline = {
  startDate?: string
  designDate?: string
  qaDate?: string
  targetDate?: string
}
export type Priority = 'high' | 'normal' | 'low'
export type Stage =
  'discovery' | 'review' | 'development' | 'qa' | 'staging' | 'production' | 'journey' | 'complete'
export type Stakeholder = {
  id: string
  kind: 'stakeholder' | 'department' | 'person'
  name: string
  contact: string
  need: string
}
export type Requirement = {
  id: string
  stakeholderId: string
  neededBy?: string
  priority?: Priority
  title: string
  details: string
  evidence: string
  files: Attachment[]
}
export type Feedback = {
  author: string
  text: string
  kind: 'comment' | 'changes' | 'approve'
  at: string
  internal: boolean
  reviewer?: string
}
export type Design = {
  id: string
  version: number
  title: string
  notes: string
  flow: string
  url: string
  files: Attachment[]
  feedback: Feedback[]
}
export type DeliveryAction = 'submit' | 'return' | 'pass' | 'stage' | 'release' | 'finish'
export type LogEntry = {
  action: DeliveryAction
  author: string
  text: string
  at: string
  designId: string
}
export type DexState = {
  version: number
  stage: Stage
  timeline?: Timeline
  stakeholders: Stakeholder[]
  requirements: Requirement[]
  designs: Design[]
  review: { stakeholderId: string; expiresAt: string } | null
  history: LogEntry[]
  journey: string
}
export type DexAction =
  | { action: 'timeline'; timeline: Timeline }
  | ({ action: 'stakeholder'; id?: string } & Omit<Stakeholder, 'id'>)
  | { action: 'removeStakeholder'; id: string }
  | ({ action: 'requirement'; id?: string; fileIds: string[] } & Omit<Requirement, 'id' | 'files'>)
  | { action: 'removeRequirement'; id: string }
  | ({ action: 'design'; fileIds: string[] } & Pick<Design, 'title' | 'notes' | 'flow' | 'url'>)
  | { action: 'comment'; text: string }
  | { action: 'share'; stakeholderId: string; durationHours: number }
  | { action: 'revoke' }
  | { action: 'deliver'; step: DeliveryAction; text: string }
  | { action: 'journey'; text: string }

export type DexResult = { state: DexState; token?: string }
export type Send = (action: DexAction) => Promise<DexResult>
export type PublicReviewData = {
  projectName: string
  moduleName: string
  reviewer: string
  design: Design
  expiresAt: string
}
export type ReviewAction = {
  kind: 'comment' | 'changes' | 'approve'
  author: string
  text: string
  designId: string
}
