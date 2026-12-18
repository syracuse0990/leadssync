import type { AuthRoute } from './auth/AuthPage'

const sections = ['Dashboard', 'Activity', 'Projects'] as const
export type Section = (typeof sections)[number]
export const tools = {
  attendance: 'Attendance',
  maintenance: 'Maintenance',
  users: 'Team',
  'demo/users': 'Team',
} as const
export function isTool(page: string): page is keyof typeof tools {
  return Object.hasOwn(tools, page)
}
export type Route = AuthRoute | 'home' | 'app' | 'demo' | keyof typeof tools
export type WorkspaceView = { section: Section; projectId?: string }
export type AppRoute = { page: Route; token?: string; view?: WorkspaceView; taskId?: string }
export const authRoutes: string[] = ['login', 'signup', 'forgot', 'verify', 'reset', 'invite', 'setup']
const tokenRoutes = new Set(['verify', 'reset', 'invite', 'setup'])
const taskIdPattern = /^[A-Za-z0-9_-]{1,64}$/

export function routePath(page: Route, taskId?: string) {
  if ((page === 'app' || page === 'demo') && taskId && taskIdPattern.test(taskId)) {
    return '/' + page + '/tasks/' + taskId
  }
  return page === 'home' ? '/' : '/' + page
}

export function readRoute(url: URL, view?: WorkspaceView): AppRoute {
  // History entries may refer to sections removed in a later release.
  if (view && !sections.includes(view.section)) view = { section: 'Dashboard' }
  const path = url.pathname.slice(1).replace(/\/$/, '')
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
