import { lazy, Suspense, useEffect, useLayoutEffect, useState, type MouseEvent } from 'react'
import {
  Activity,
  Bell,
  CalendarCheck,
  ChevronRight,
  CircleHelp,
  FolderClosed,
  Globe,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  Palette,
  PanelLeft,
  Plus,
  Search,
  Smartphone,
  Square,
  Star,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useWorkspace, errorMessage, type WorkspaceStore } from './workspace'
import { request } from './api'
import type { Project, Task, TaskInput } from './types'
import { Avatar } from './shared'
import { ProjectPage } from './ProjectPage'
import { Dashboard } from './views/Dashboard'
import { Modal, Popover, useLocalState } from './ui'
import { ActivityFeed, CommandSearch, Help, ProjectForm, InviteMembers, type Panel } from './dialogs'
import { AuthPage, type AuthRoute } from './auth/AuthPage'
import { AdminPage } from './admin/AdminPage'
import { Homepage } from './home/Homepage'
import { VerificationNotice } from './account/Branding'
import { SidebarNavigationGroup } from './SidebarNavigationGroup'
import {
  authRoutes,
  isTool,
  readRoute,
  routePath,
  tools,
  type AppRoute,
  type Route,
  type Section,
  type WorkspaceView,
} from './routes'

const AttendancePage = lazy(async () => ({
  default: (await import('./attendance/AttendancePage')).AttendancePage,
}))
const MaintenancePage = lazy(() => import('./maintenance/MaintenancePage'))
const TeamPage = lazy(() => import('./team/TeamPage'))
const TaskEditor = lazy(async () => ({ default: (await import('./editor/TaskEditor')).TaskEditor }))

function Attendance({ store }: { store: WorkspaceStore }) {
  useEffect(() => {
    if (store.data.user.role === 'super_admin') document.title = 'Attendance · LeadsSync Admin'
  }, [store.data.user.role])
  return (
    <Suspense
      fallback={
        <div className="section-area" role="status">
          Opening Attendance…
        </div>
      }
    >
      <AttendancePage store={store} />
    </Suspense>
  )
}

const projectIcons: Record<string, typeof Globe> = {
  web: Globe,
  app: Smartphone,
  brand: Palette,
  launch: Megaphone,
}

function currentRoute(): AppRoute {
  return readRoute(new URL(location.href), history.state?.view)
}

export function App() {
  const store = useWorkspace()
  const [route, setRoute] = useState(currentRoute)
  const page = route.page === 'demo/users' && store.data && !store.demo ? 'users' : route.page
  useLayoutEffect(() => {
    // Keep one-time credentials in this page's memory only, never in history.state.
    const path = routePath(page)
    if (location.pathname !== path || location.hash || location.search) {
      history.replaceState(history.state, '', path)
    }
  }, [page, route])
  useEffect(() => {
    function change() {
      setRoute(currentRoute())
    }
    function legacyLink() {
      if (location.hash) change()
    }
    window.addEventListener('hashchange', legacyLink)
    window.addEventListener('popstate', change)
    return () => {
      window.removeEventListener('hashchange', legacyLink)
      window.removeEventListener('popstate', change)
    }
  }, [])
  function change(page: Route, replace = false, view?: WorkspaceView) {
    const next = routePath(page)
    const state = view ? { view } : null
    if (replace || route.token) history.replaceState(state, '', next)
    else history.pushState(state, '', next)
    setRoute({ page, view })
  }
  async function signOut() {
    await request('logout', 'POST', {})
    await store.refresh()
    change('home', true)
  }
  if (!store.data)
    return (
      <div className="splash">
        <img src="/logo.svg" alt="" width={34} />
        {store.problem || 'Opening LeadsSync…'}
      </div>
    )

  const { token } = route
  const demoRoute = page === 'demo' || page === 'demo/users'
  const needsLogin = store.demo && !demoRoute && (page === 'app' || isTool(page))
  if (authRoutes.includes(page) || needsLogin) {
    return (
      <AuthPage
        page={needsLogin ? 'login' : (page as AuthRoute)}
        token={token}
        navigate={(to) => {
          if (to === 'app' || to === 'login') void store.refresh()
          change(to)
        }}
        onSuccess={async () => {
          await store.refresh()
          change(isTool(page) ? page : 'app', true)
        }}
      />
    )
  }
  const workspace = { ...store, data: store.data }
  if (!store.demo && store.data.user.role === 'super_admin') {
    if (page === 'attendance' || page === 'users') {
      return (
        <div className="shell">
          <main className="main">
            {page === 'attendance' ? (
              <Attendance store={workspace} />
            ) : (
              <Suspense
                fallback={
                  <div className="section-area" role="status">
                    Opening Team…
                  </div>
                }
              >
                <TeamPage store={workspace} />
              </Suspense>
            )}
          </main>
          {store.toast && (
            <div className="toast" role="status">
              {store.toast}
            </div>
          )}
        </div>
      )
    }
    return <AdminPage user={store.data.user} onSignOut={signOut} />
  }
  if (store.demo && !demoRoute) return <Homepage navigate={change} />
  return (
    <Workspace
      key={store.data.workspace.id + '.' + store.data.user.id}
      route={page === route.page ? route : { ...route, page }}
      store={workspace}
      onSignOut={signOut}
      change={change}
    />
  )
}

function Workspace({
  route,
  store,
  onSignOut,
  change,
}: {
  route: AppRoute
  store: WorkspaceStore
  onSignOut: () => Promise<void>
  change: (page: Route, replace?: boolean, view?: WorkspaceView) => void
}) {
  const { data, demo, notify, refresh } = store
  const { user, members, projects, workspace } = data
  const pref = workspace.id + '.'
  const [lastProject, select] = useLocalState(pref + 'selected', projects[0]?.id ?? '')
  const projectId = route.view?.projectId ?? lastProject
  const project = projects.find((p) => p.id === projectId) ?? projects[0]
  const tool = isTool(route.page) ? tools[route.page] : undefined
  const teamRoute = demo ? 'demo/users' : 'users'
  const section = tool ?? route.view?.section ?? 'Projects'
  const canMaintain = !demo && user.role === 'owner'
  const [favorites, star] = useLocalState<string[]>(pref + 'favorites', demo ? ['web'] : [])
  const [mobile, drawer] = useState(false)
  const [collapsed, collapse] = useLocalState('leadssync.sidebar.collapsed.' + user.id, false)
  const [panel, setPanel] = useState<Panel>()
  const [editingProjectId, setEditingProjectId] = useState<string>()
  const [editor, edit] = useState<{ task?: Task; project: Project; defaults: Partial<TaskInput> }>()
  // A workspace refresh can revoke access while an editor is open.
  if (editor && !projects.some((p) => p.id === editor.project.id)) edit(undefined)
  if (panel === 'project' && editingProjectId !== project?.id) setPanel(undefined)
  const [seen, markRead] = useLocalState(pref + 'seen', '')
  const unread = [...data.activities, ...data.comments].some(
    (e) => e.authorId !== user.id && e.createdAt > seen,
  )
  const page = section === 'Projects' && !project ? 'Dashboard' : section
  const title = page === 'Projects' ? project.name : page
  const visible = page === 'Projects'
  function navigate(section: Section, id = project?.id) {
    change(tool ? (demo ? 'demo' : 'app') : route.page, !tool, { section, projectId: id })
    drawer(false)
  }
  function openTool(target: keyof typeof tools, event?: MouseEvent<HTMLAnchorElement>) {
    if (
      event &&
      (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    )
      return
    event?.preventDefault()
    // Preserve the current board or dashboard when following a tool link.
    if (!route.view && (page === 'Dashboard' || page === 'Activity' || page === 'Projects'))
      navigate(page)
    if (target !== route.page) change(target)
    drawer(false)
  }
  function show(next?: Panel) {
    drawer(false)
    if (next === 'team') {
      openTool(teamRoute)
      return
    }
    if (next === 'login' || next === 'register') {
      change(next === 'login' ? 'login' : 'signup')
      return
    }
    if (next === 'notifications') markRead(new Date().toISOString())
    if (next === 'project') setEditingProjectId(project?.id)
    setPanel(next)
  }
  function go(p?: Project) {
    select(p?.id ?? '')
    navigate('Projects', p?.id ?? '')
  }
  function open(task: Task) {
    const parent = projects.find((p) => p.id === task.projectId)
    if (parent) edit({ task, project: parent, defaults: {} })
    show()
  }
  function create(defaults: Partial<TaskInput> = {}) {
    if (project) edit({ project, defaults })
    else show('newProject')
  }
  async function signOut() {
    try {
      await onSignOut()
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  useEffect(() => {
    document.title = title + ' · LeadsSync'
    function shortcuts(e: KeyboardEvent) {
      if (e.key === 'Escape') drawer(false)
      if (panel || editor || document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPanel('search')
      } else if (
        e.key === 'c' &&
        visible &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !(e.target as HTMLElement)?.closest('input,select,textarea,[contenteditable]')
      ) {
        e.preventDefault()
        edit({ project, defaults: {} })
      }
    }
    document.addEventListener('keydown', shortcuts)
    return () => document.removeEventListener('keydown', shortcuts)
  }, [panel, editor, title, visible, project])

  const profileActions = (close: () => void) => (
    <>
      <small>{demo ? 'Demo workspace' : user.email}</small>
      {demo && (
        <>
          <button
            onClick={() => {
              close()
              show('login')
            }}
          >
            <LogIn /> Sign in
          </button>
          <button
            onClick={() => {
              close()
              show('register')
            }}
          >
            <Plus /> Create account
          </button>
        </>
      )}
      {!demo && (
        <button
          onClick={() => {
            close()
            void signOut()
          }}
        >
          <LogOut /> Sign out
        </button>
      )}
    </>
  )

  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '') + (mobile ? ' mobile-open' : '')}>
      {mobile && (
        <button aria-label="Close navigation" className="scrim" onClick={() => drawer(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <button
            className="workspace-brand"
            aria-label="LeadsSync"
            title={demo ? 'Back to LeadsSync' : 'Dashboard'}
            onClick={() => (demo ? change('home') : navigate('Dashboard'))}
          >
            <img src="/logo.svg" width="30" alt="" />
            <span>LeadsSync</span>
          </button>
          <span className="spacer" />
          <button title="Collapse sidebar" className="icon-btn desktop" onClick={() => collapse(true)}>
            <PanelLeft size={17} />
          </button>
          <button title="Close sidebar" className="icon-btn mobile" onClick={() => drawer(false)}>
            <X size={19} />
          </button>
        </div>
        <nav className="side-nav" aria-label="Workspace">
          <button
            title="Dashboard"
            aria-current={page === 'Dashboard' ? 'page' : undefined}
            className={page === 'Dashboard' ? 'selected' : ''}
            onClick={() => navigate('Dashboard')}
          >
            <LayoutDashboard />
            <span>Dashboard</span>
          </button>
          <SidebarNavigationGroup
            userId={user.id}
            activeLabel={tool ?? (page === 'Activity' ? 'Activity' : '')}
          >
            {!demo && (
              <a
                href="/attendance"
                title="Attendance"
                aria-current={page === 'Attendance' ? 'page' : undefined}
                className={page === 'Attendance' ? 'selected' : ''}
                onClick={(event) => openTool('attendance', event)}
              >
                <CalendarCheck />
                <span>Attendance</span>
              </a>
            )}
            <button
              title="Activity"
              aria-current={page === 'Activity' ? 'page' : undefined}
              className={page === 'Activity' ? 'selected' : ''}
              onClick={() => {
                navigate('Activity')
                markRead(new Date().toISOString())
              }}
            >
              <Activity />
              <span>Activity</span>
            </button>
            <a
              href={routePath(teamRoute)}
              title="Team"
              aria-current={page === 'Team' ? 'page' : undefined}
              className={page === 'Team' ? 'selected' : ''}
              onClick={(event) => openTool(teamRoute, event)}
            >
              <Users />
              <span>Team</span>
            </a>
            {canMaintain && (
              <a
                href="/maintenance"
                title="Maintenance"
                aria-current={page === 'Maintenance' ? 'page' : undefined}
                className={page === 'Maintenance' ? 'selected' : ''}
                onClick={(event) => openTool('maintenance', event)}
              >
                <Wrench />
                <span>Maintenance</span>
              </a>
            )}
          </SidebarNavigationGroup>
        </nav>
        <div className="projects-label">
          <span>Projects</span>
          <button
            onClick={() => show('newProject')}
            className="icon-btn"
            aria-label="New project"
            title="New project"
          >
            <Plus size={17} />
          </button>
        </div>
        <nav className="side-nav project-links" aria-label="Projects">
          {[...projects]
            .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)))
            .map((p) => {
              const Icon = projectIcons[p.id] ?? Square
              return (
                <button
                  key={p.id}
                  title={p.name}
                  aria-current={visible && project.id === p.id ? 'page' : undefined}
                  className={visible && project.id === p.id ? 'selected' : ''}
                  onClick={() => go(p)}
                >
                  <Icon color={p.color} />
                  <span>{p.name}</span>
                  {favorites.includes(p.id) && !(visible && project.id === p.id) && (
                    <Star size={13} fill="#ffc44e" color="#ffc44e" />
                  )}
                </button>
              )
            })}
          {!projects.length && (
            <button title="Create project" onClick={() => show('newProject')}>
              <Plus />
              <span>Create project</span>
            </button>
          )}
        </nav>
        <nav className="side-nav bottom" aria-label="Account">
          <button title="Help & support" onClick={() => show('help')}>
            <CircleHelp />
            <span>Help & support</span>
          </button>
          {demo && (
            <button className="sign-in" title="Sign in" onClick={() => show('login')}>
              <LogIn />
              <span>Sign in</span>
            </button>
          )}
        </nav>
      </aside>
      <main className="main">
        <div className="topbar">
          <button className="mobile icon-btn" title="Open navigation" onClick={() => drawer(true)}>
            <Menu size={20} />
          </button>
          {collapsed && (
            <button className="icon-btn desktop" title="Expand sidebar" onClick={() => collapse(false)}>
              <PanelLeft size={18} />
            </button>
          )}
          <div className="crumbs">
            {visible && (
              <>
                <button onClick={() => navigate('Dashboard')}>
                  <FolderClosed size={16} />
                  Projects
                </button>
                <ChevronRight size={14} />
              </>
            )}
            <strong>{title}</strong>
          </div>
          <div className="spacer" />
          <button className="global-search" aria-label="Search workspace" onClick={() => show('search')}>
            <Search size={16} />
            <span>Search</span>
            <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <button
            className={'icon-btn bell' + (unread ? ' unread' : '')}
            title="Notifications"
            onClick={() => show('notifications')}
          >
            <Bell size={19} />
          </button>
          <span className="divider" />
          <Popover
            label="Account menu"
            width={224}
            className="account"
            trigger={<Avatar member={members.find((m) => m.id === user.id) ?? user} size={33} />}
          >
            {profileActions}
          </Popover>
        </div>
        <VerificationNotice user={user} />
        {store.problem && (
          <button className="connection" onClick={() => void refresh()}>
            Couldn’t reach the server. Click to retry.
          </button>
        )}
        {page === 'Attendance' && <Attendance store={store} />}
        {page === 'Team' && (
          <Suspense
            fallback={
              <div className="section-area" role="status">
                Opening Team…
              </div>
            }
          >
            <TeamPage store={store} onTask={open} />
          </Suspense>
        )}
        {page === 'Maintenance' &&
          (canMaintain ? (
            <Suspense
              fallback={
                <div className="section-area" role="status">
                  Opening Maintenance…
                </div>
              }
            >
              <MaintenancePage store={store} />
            </Suspense>
          ) : (
            <div className="section-area flow">
              <h1>Maintenance</h1>
              <p>Only the Account Holder can manage project access and default statuses.</p>
              <button className="text-link" onClick={() => navigate('Dashboard')}>
                Back to dashboard
              </button>
            </div>
          ))}
        {visible && (
          <ProjectPage
            key={project.id}
            project={project}
            data={data}
            show={show}
            open={open}
            create={create}
            update={store.update}
            saveColumn={store.saveColumn}
            deleteColumn={store.deleteColumn}
            notify={notify}
            favorites={favorites}
            toggleFavorite={() =>
              star(
                favorites.includes(project.id)
                  ? favorites.filter((id) => id !== project.id)
                  : [...favorites, project.id],
              )
            }
          />
        )}
        {page === 'Dashboard' && (
          <div className="section-area">
            <Dashboard
              data={data}
              onOpenProject={go}
              onOpenTask={open}
              onCreateProject={() => show('newProject')}
            />
          </div>
        )}
        {page === 'Activity' && (
          <div className="section-area flow">
            <h1>Activity</h1>
            <ActivityFeed data={data} open={open} />
          </div>
        )}
      </main>
      {panel === 'notifications' && (
        <Modal title="Notifications" onClose={() => show()} wide>
          <ActivityFeed data={data} open={open} />
        </Modal>
      )}
      {(panel === 'project' || panel === 'newProject') && (
        <ProjectForm
          project={panel === 'project' ? project : undefined}
          store={store}
          go={go}
          close={() => show()}
        />
      )}
      {panel === 'search' && <CommandSearch data={data} close={() => show()} go={go} open={open} />}
      {panel === 'invite' && <InviteMembers store={store} show={show} />}
      {panel === 'help' && <Help close={() => show()} />}
      {editor && (
        <Suspense
          fallback={
            <div className="toast" role="status">
              Opening task…
            </div>
          }
        >
          <TaskEditor
            key={editor.task?.id ?? 'new'}
            {...editor}
            project={projects.find((p) => p.id === editor.project.id) ?? editor.project}
            projectTasks={data.tasks.filter((t) => t.projectId === editor.project.id)}
            files={store}
            user={user}
            members={members}
            comments={data.comments}
            activities={data.activities}
            onClose={() => edit(undefined)}
            onDelete={async (id) => {
              await store.destroy(id)
              edit(undefined)
              notify('Task deleted')
            }}
            onComment={store.comment}
            onSave={store.saveTask}
            onSaved={() => {
              edit(undefined)
              notify(editor.task ? 'Changes saved' : 'Task created')
            }}
          />
        </Suspense>
      )}
      {store.toast && (
        <div className="toast" role="status">
          {store.toast}
        </div>
      )}
    </div>
  )
}
