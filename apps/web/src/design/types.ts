import type { Snapshot } from '../types'
import type { Box } from './engine'

export type StudioProject = {
  id: string
  name: string
  projectId: string | null
  linkedProjectRemoved: boolean
  archived: boolean
  updatedAt: string
}
export type FileInfo = {
  id: string
  designProjectId: string
  name: string
  archived: boolean
  version: number
  updatedAt: string
  updatedBy: string
  thumbnail: string
}
export type StudioFile = FileInfo & { content: string }
export type Catalog = { projects: StudioProject[]; files: FileInfo[] }
export type Template = 'blank' | 'mobile' | 'dashboard' | 'landing'
export interface LibraryProps {
  data: Snapshot
  library: Catalog
  projectId?: string
  busy: boolean
  openProject: (id?: string) => void
  openFile: (id: string) => void
  createProject: (name: string, projectId: string | null) => Promise<void>
  changeProject: (project: StudioProject, name: string, archived: boolean) => Promise<void>
  createFile: (project: StudioProject, name: string, template: Template) => Promise<void>
  changeFile: (file: FileInfo, name: string, archived: boolean) => Promise<void>
  duplicateFile: (file: FileInfo) => Promise<void>
}

export type Kind = 'frame' | 'group' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'image'
export type Tool = Exclude<Kind, 'group' | 'image'> | 'select' | 'hand' | 'comment'
export type Layer = Box & {
  id: string
  page: string
  parent: string
  order: number
  name: string
  kind: Kind
  fill: string
  stroke: string
  weight: number
  radius: number
  opacity: number
  angle: number
  hidden: boolean
  locked: boolean
  flip: boolean
  shadow: boolean
  clip: boolean
  text: string
  font: string
  size: number
  bold: number
  align: 'left' | 'center' | 'right'
  image: string
  flow: 'free' | 'row' | 'column'
  padding: number
  gap: number
  cross: 'start' | 'center' | 'end'
  link: string
  interaction?: 'navigate' | 'back' | 'overlay' | 'close'
  trigger?: 'click' | 'hover' | 'delay'
  delayMs?: number
  transition?: 'instant' | 'dissolve' | 'slide' | 'push'
  transitionMs?: number
  component: boolean
  source: string
  path?: string
  motion?: string
  skewX?: number
  skewY?: number
  overlay?: string
  tint?: number
  fromId?: string
  toId?: string
  styleName?: string
}
export const devices = ['none', 'phone', 'tablet', 'laptop', 'browser'] as const
export type Device = (typeof devices)[number]
export type Sheet = {
  id: string
  name: string
  order: number
  background: string
  motionMs?: number
  device?: Device
  startFrame?: string
  make?: string
}
export type Note = {
  id: string
  page: string
  x: number
  y: number
  author: string
  text: string
  resolved: boolean
  at: string
}
export type Scene = { pages: Sheet[]; layers: Layer[]; notes: Note[] }
export type Edit = (scene: Scene) => void
export type Apply = (edit: Edit, select?: string[]) => void
export type View = { x: number; y: number; zoom: number }
