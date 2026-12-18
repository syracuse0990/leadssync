import type { AuthRoute } from './auth/AuthPage'

const sections = ['Dashboard', 'Activity', 'Projects'] as const
export type Section = (typeof sections)[number]
export const tools = { attendance: 'Attendance', maintenance: 'Maintenance' } as const
export type Route = AuthRoute | 'home' | 'app' | 'demo' | keyof typeof tools
export type WorkspaceView = { section: Section; projectId?: string }
export type AppRoute = { page: Route; token?: string; view?: WorkspaceView }
export const authRoutes: string[] = ['login', 'signup', 'forgot', 'verify', 'reset', 'invite', 'setup']
const tokenRoutes = new Set(['verify', 'reset', 'invite', 'setup'])

export function routePath(page: Route) {
  return page === 'home' ? '/' : '/' + page
}

export function readRoute(url: URL, view?: WorkspaceView): AppRoute {
  // Bookmarks and email links from earlier releases used fragments at the site root.
  const legacy = url.pathname === '/' && url.hash.length > 1
  const [key, legacyToken] = legacy
    ? url.hash.slice(1).split('=')
    : [url.pathname.slice(1).replace(/\/$/, '')]
  const name = key === 'default-statuses' ? 'maintenance' : key
  const page =
    authRoutes.includes(name) || name === 'app' || name === 'demo' || Object.hasOwn(tools, name)
      ? (name as Route)
      : 'home'
  const token = tokenRoutes.has(page)
    ? legacy
      ? legacyToken
      : (url.searchParams.get('token') ?? undefined)
    : undefined
  // History entries may refer to sections removed in a later release.
  if (view && !sections.includes(view.section)) view = { section: 'Dashboard' }
  return { page, token, view }
}
