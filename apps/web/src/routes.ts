import type { AuthRoute } from './auth/AuthPage'
import { reservedProjects } from './modules/slugs'
import type { Project, ProjectModule } from './types'
import { devices, type Device } from './design/types'

const sections = ['Dashboard', 'Activity', 'Projects', 'Overview'] as const
export type Section = (typeof sections)[number]
export const tools = {
  'app/design': 'Design',
  'demo/app/design': 'Design',
  attendance: 'Attendance',
  maintenance: 'Maintenance',
  users: 'Team',
  'demo/users': 'Team',
} as const
export function isTool(page: string): page is keyof typeof tools {
  return Object.hasOwn(tools, page)
}
export type Route = AuthRoute | 'home' | 'app' | 'demo' | keyof typeof tools
export type WorkspaceView = { section: Section; projectId?: string; moduleId?: string }
export type ProjectPath = { projectSlug: string; moduleSlug?: string }
export type PreviewLink = {
  mode: 'mirror' | 'make'
  page: string
  frame?: string
  device?: Device
  room?: string
}
export type DesignPath = { kind: 'projects' | 'files'; id: string; preview?: PreviewLink }

function previewLink(url: URL): PreviewLink | undefined {
  const q = url.searchParams
  const mode = q.get('preview')
  const valid = (name: string) => {
    const v = q.get(name)
    return v && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v) ? v : undefined
  }
  const page = valid('page')
  if (!page || (mode !== 'mirror' && mode !== 'make')) return
  if (mode === 'make') return { mode, page }
  return {
    mode,
    page,
    frame: valid('frame'),
    room: valid('room'),
    device: devices.find((d) => d === q.get('device')),
  }
}
export type AppRoute = {
  page: Route
  token?: string
  view?: WorkspaceView
  taskId?: string
  scope?: ProjectPath
  design?: DesignPath
}
export const authRoutes: string[] = ['login', 'signup', 'forgot', 'verify', 'reset', 'invite', 'setup']
const tokenRoutes = new Set(['verify', 'reset', 'invite', 'setup'])
const taskIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const validSlug = (s: string) => s.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)

export const modulePath = (project: Project, module: ProjectModule): ProjectPath => ({
  projectSlug: project.slug,
  moduleSlug: module.slug,
})

export function routePath(page: Route, taskId?: string, scope?: ProjectPath, design?: DesignPath) {
  if (design && (page === 'app/design' || page === 'demo/app/design') && taskIdPattern.test(design.id)) {
    const base = '/' + page + '/' + design.kind + '/' + design.id
    const p = design.preview
    if (design.kind !== 'files' || !p) return base
    const q = new URLSearchParams({ preview: p.mode, page: p.page })
    if (p.frame) q.set('frame', p.frame)
    if (p.room) q.set('room', p.room)
    if (p.device) q.set('device', p.device)
    return base + '?' + q.toString()
  }
  if (scope && (page === 'app' || page === 'demo')) {
    const prefix = page === 'demo' ? '/demo/' : '/'
    if (!scope.moduleSlug) return prefix + scope.projectSlug + '/'
    return (
      prefix +
      scope.projectSlug +
      '/' +
      scope.moduleSlug +
      '/' +
      (taskId && taskIdPattern.test(taskId) ? 'tasks/' + taskId : '')
    )
  }
  if ((page === 'app' || page === 'demo') && taskId && taskIdPattern.test(taskId)) {
    return '/' + page + '/tasks/' + taskId
  }
  return page === 'home' ? '/' : '/' + page
}

export function readRoute(url: URL, view?: WorkspaceView): AppRoute {
  // History entries may refer to sections removed in a later release.
  if (view && !sections.includes(view.section)) view = { section: 'Dashboard' }
  const path = url.pathname.slice(1).replace(/\/$/, '')
  const studio = /^(demo\/)?app\/design\/(projects|files)\/([A-Za-z0-9_-]{1,64})$/.exec(path)
  if (studio)
    return {
      page: studio[1] ? 'demo/app/design' : 'app/design',
      design: {
        kind: studio[2] === 'files' ? 'files' : 'projects',
        id: studio[3],
        preview: studio[2] === 'files' ? previewLink(url) : undefined,
      },
    }
  const [workspace, resource, taskId, extra] = path.split('/')
  if (
    (workspace === 'app' || workspace === 'demo') &&
    resource === 'tasks' &&
    taskId &&
    taskIdPattern.test(taskId) &&
    extra === undefined
  ) {
    return { page: workspace, taskId, view }
  }
  const parts = path.split('/')
  const demo = parts[0] === 'demo'
  if (demo) parts.shift()
  if (parts.length === 1 && validSlug(parts[0]) && !reservedProjects.has(parts[0])) {
    return {
      page: demo ? 'demo' : 'app',
      scope: { projectSlug: parts[0] },
      view,
    }
  }
  if (
    (parts.length === 2 ||
      (parts.length === 4 && parts[2] === 'tasks' && taskIdPattern.test(parts[3]))) &&
    validSlug(parts[0]) &&
    validSlug(parts[1]) &&
    !reservedProjects.has(parts[0])
  ) {
    return {
      page: demo ? 'demo' : 'app',
      scope: { projectSlug: parts[0], moduleSlug: parts[1] },
      taskId: parts[3],
      view,
    }
  }
  // Bookmarks and email links from earlier releases used fragments at the site root.
  const legacy = url.pathname === '/' && url.hash.length > 1
  const [key, legacyToken] = legacy ? url.hash.slice(1).split('=') : [path]
  const name = key === 'default-statuses' ? 'maintenance' : key === 'team' ? 'users' : key
  const page =
    authRoutes.includes(name) || name === 'app' || name === 'demo' || isTool(name)
      ? (name as Route)
      : 'home'
  const token = tokenRoutes.has(page)
    ? legacy
      ? legacyToken
      : (url.searchParams.get('token') ?? undefined)
    : undefined
  return { page, token, view }
}
