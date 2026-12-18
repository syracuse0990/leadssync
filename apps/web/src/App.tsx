import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Activity,
  Bell,
  CalendarCheck,
  CheckSquare,
  ChevronRight,
  ChevronsUpDown,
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
  Settings,
  Smartphone,
  Square,
  Star,
  Users,
  X,
} from 'lucide-react'
import { useWorkspace, errorMessage, type WorkspaceStore } from './workspace'
import { request } from './api'
import type { Project, Task, TaskInput } from './types'
import { Avatar } from './shared'
import { ProjectPage } from './ProjectPage'
import { Dashboard } from './views/Dashboard'
import { Modal, Popover, useLocalState } from './ui'
import {
  ActivityFeed,
  CommandSearch,
  Help,
  ProjectForm,
  Settings as SettingsDialog,
  TaskRow,
  Team,
  type Panel,
} from './dialogs'
import { AuthPage, type AuthRoute } from './auth/AuthPage'
import { AdminPage } from './admin/AdminPage'
import { ManageMembers } from './admin/ManageMembers'
import { Homepage } from './home/Homepage'
import { WorkspaceIcon, VerificationNotice } from './account/Branding'
import { TaskEditor } from './editor/TaskEditor'
import { SidebarNavigationGroup } from './SidebarNavigationGroup'

const AttendancePage = lazy(async () => ({
  default: (await import('./attendance/AttendancePage')).AttendancePage,
}))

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

type Section = 'Dashboard' | 'My tasks' | 'Activity' | 'Projects'
const projectIcons: Record<string, typeof Globe> = {
  web: Globe,
  app: Smartphone,
  brand: Palette,
  launch: Megaphone,
}
const navigation = { Dashboard: LayoutDashboard, 'My tasks': CheckSquare, Activity: Activity }

type Route = AuthRoute | 'home' | 'app' | 'demo' | 'attendance'
type WorkspaceView = { section: Section; projectId?: string }
type AppRoute = { page: Route; token?: string; view?: WorkspaceView }
const authRoutes = ['login', 'signup', 'forgot', 'verify', 'reset', 'invite', 'setup']
function currentRoute(): AppRoute {
  const [key, token] = location.hash.slice(1).split('=')
  const page =
    authRoutes.includes(key) || ['app', 'demo', 'attendance'].includes(key) ? (key as Route) : 'home'
  return { page, token, view: history.state?.view }
}

export function App() {
  const store = useWorkspace()
  const [route, setRoute] = useState(currentRoute)
  useEffect(() => {
    function change() {
      setRoute(currentRoute())
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('popstate', change)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('popstate', change)
    }
  }, [])
  function change(page: Route, replace = false, view?: WorkspaceView) {
    const next = page === 'home' ? '/' : '/#' + page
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

  const { page, token } = route
  const needsLogin = store.demo && (page === 'app' || page === 'attendance')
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
          change(page === 'attendance' ? 'attendance' : 'app', true)
        }}
      />
    )
  }
  const workspace = { ...store, data: store.data }
  if (!store.demo && store.data.user.role === 'super_admin') {
    if (page === 'attendance') {
      return (
        <div className="shell">
          <main className="main">
            <Attendance store={workspace} />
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
  if (store.demo && page !== 'demo') return <Homepage navigate={change} />
  return (
    <Workspace
      key={store.data.workspace.id + '.' + store.data.user.id}
      route={route}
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
  const { user, members, projects, tasks, workspace } = data
  const pref = workspace.id + '.'
  const [lastProject, select] = useLocalState(pref + 'selected', projects[0]?.id ?? '')
  const projectId = route.view?.projectId ?? lastProject
  const project = projects.find((p) => p.id === projectId) ?? projects[0]
  const attendance = route.page === 'attendance'
  const section = attendance ? 'Attendance' : (route.view?.section ?? 'Projects')
  const [favorites, star] = useLocalState<string[]>(pref + 'favorites', demo ? ['web'] : [])
  const [mobile, drawer] = useState(false)
  const [collapsed, collapse] = useLocalState('leadssync.sidebar.collapsed.' + user.id, false)
  const [panel, setPanel] = useState<Panel>()
  const [editor, edit] = useState<{ task?: Task; project: Project; defaults: Partial<TaskInput> }>()
  const [seen, markRead] = useLocalState(pref + 'seen', '')
  const unread = [...data.activities, ...data.comments].some(
    (e) => e.authorId !== user.id && e.createdAt > seen,
  )
  const [includeDone, setIncludeDone] = useState(false)
  const myTasks = tasks
    .filter((t) => t.assigneeId === user.id && (includeDone || t.status !== 'done'))
    .sort((a, b) => (a.dueDate ?? 'z').localeCompare(b.dueDate ?? 'z'))
  const page = section === 'Projects' && !project ? 'Dashboard' : section
  const title = page === 'Projects' ? project.name : page
  const visible = page === 'Projects'
  function navigate(section: Section, id = project?.id) {
    // Keep the current section on the app history entry when switching to and from Attendance.
    change(attendance ? 'app' : route.page, !attendance, { section, projectId: id })
    drawer(false)
  }
  function show(next?: Panel) {
    drawer(false)
    if (next === 'login' || next === 'register') {
      change(next === 'login' ? 'login' : 'signup')
      return
    }
    if (next === 'notifications') markRead(new Date().toISOString())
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
      if (panel || editor) return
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
          <hr />
        </>
      )}
      <button
        onClick={() => {
          close()
          show('settings')
        }}
      >
        <Settings /> Workspace settings
      </button>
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
  const settingsButton = (
    <button title="Settings" onClick={() => show('settings')}>
      <Settings />
      <span>Settings</span>
    </button>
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
        <Popover
          width={222}
          label="Workspace menu"
          align="left"
          className="workspace-switch"
          trigger={
            <>
              <WorkspaceIcon workspace={workspace} demo={demo} />
              <span>
                <strong>{workspace.name}</strong>
                <small>
                  {demo
                    ? 'Demo workspace'
                    : members.length + ' member' + (members.length !== 1 ? 's' : '')}
                </small>
              </span>
              <ChevronsUpDown size={15} />
            </>
          }
        >
          {profileActions}
        </Popover>
        <nav className="side-nav" aria-label="Workspace">
          {(Object.keys(navigation) as (keyof typeof navigation)[]).map((name) => {
            const Icon = navigation[name]
            return (
              <button
                key={name}
                title={name}
                aria-current={page === name ? 'page' : undefined}
                className={page === name ? 'selected' : ''}
                onClick={() => {
                  navigate(name)
                  if (name === 'Activity') markRead(new Date().toISOString())
                }}
              >
                <Icon />
                <span>{name}</span>
                {name === 'My tasks' && (
                  <span className="badge">{myTasks.filter((t) => t.status !== 'done').length}</span>
                )}
              </button>
            )
          })}
          <button title="Team" onClick={() => show('team')}>
            <Users />
            <span>Team</span>
          </button>
          {!demo && (
            <SidebarNavigationGroup userId={user.id} activeLabel={attendance ? 'Attendance' : ''}>
              <a
                href="#attendance"
                title="Attendance"
                aria-current={attendance ? 'page' : undefined}
                className={attendance ? 'selected' : ''}
                onClick={() => {
                  if (page !== 'Attendance' && !route.view) navigate(page)
                  else drawer(false)
                }}
              >
                <CalendarCheck />
                <span>Attendance</span>
              </a>
              {settingsButton}
            </SidebarNavigationGroup>
          )}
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
          {demo && settingsButton}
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
            trigger={<Avatar member={user} size={33} />}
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
        {attendance && <Attendance store={store} />}
        {visible && (
          <ProjectPage
            key={project.id}
            project={project}
            data={data}
            show={show}
            open={open}
            create={create}
            update={store.update}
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
        {page === 'My tasks' && (
          <div className="section-area flow">
            <div className="heading">
              <h1>My tasks</h1>
              <button className="secondary" onClick={() => setIncludeDone(!includeDone)}>
                {includeDone ? 'Hide' : 'Show'} completed
              </button>
            </div>
            {myTasks.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                project={projects.find((p) => p.id === t.projectId)!}
                member={user}
                open={() => open(t)}
              />
            ))}
            {!myTasks.length && <p>Tasks assigned to you will appear here.</p>}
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
      {panel === 'settings' && (
        <SettingsDialog store={store} signOut={() => void signOut()} show={show} />
      )}
      {panel === 'search' && <CommandSearch data={data} close={() => show()} go={go} open={open} />}
      {panel === 'team' && !demo && user.role === 'owner' ? (
        <ManageMembers
          onClose={() => show()}
          onInvite={() => show('invite')}
          onRefresh={() => store.refresh()}
        />
      ) : (
        (panel === 'team' || panel === 'invite') && (
          <Team store={store} invite={panel === 'invite'} show={show} />
        )
      )}
      {panel === 'help' && <Help close={() => show()} />}
      {editor && (
        <TaskEditor
          key={editor.task?.id ?? 'new'}
          {...editor}
          user={user}
          members={members}
          comments={data.comments.filter((c) => c.taskId === editor.task?.id)}
          activities={data.activities.filter((c) => c.taskId === editor.task?.id)}
          onClose={() => edit(undefined)}
          onDelete={async () => {
            await store.destroy(editor.task!.id)
            edit(undefined)
            notify('Task deleted')
          }}
          onComment={(text) => store.comment(editor.task!.id, text)}
          onSave={async (input) => {
            await store.saveTask(input, editor.task)
            edit(undefined)
            notify(editor.task ? 'Changes saved' : 'Task created')
          }}
        />
      )}
      {store.toast && (
        <div className="toast" role="status">
          {store.toast}
        </div>
      )}
    </div>
  )
}
