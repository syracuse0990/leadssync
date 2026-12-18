import {
  Activity as KeepView,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  type MouseEvent,
} from 'react'
import {
  Activity,
  Bell,
  CalendarCheck,
  ChevronRight,
  CircleHelp,
  FolderClosed,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  PanelLeft,
  PenTool,
  Plus,
  Search,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useWorkspace, errorMessage, type WorkspaceStore } from './workspace'
import { request } from './api'
import type { Project, ProjectModule, Task, TaskInput } from './types'
import { ProjectTree } from './modules/ProjectTree'
import { ModuleDialog } from './modules/ModuleDialog'
import { Avatar } from './shared'
import { ProjectPage } from './ProjectPage'
import { ProjectOverview } from './projects/ProjectOverview'
import { Dashboard } from './views/Dashboard'
import { Modal, Popover, useLocalState } from './ui'
import { ActivityFeed, CommandSearch, Help, ProjectForm, InviteMembers, type Panel } from './dialogs'
import { AuthPage, type AuthRoute } from './auth/AuthPage'
import { AdminPage } from './admin/AdminPage'
import { Homepage } from './home/Homepage'
import { VerificationNotice } from './account/Branding'
import { SidebarNavigationGroup } from './SidebarNavigationGroup'
import { authRoutes, isTool, modulePath, routePath, tools, type Section } from './routes'
import { useAppRoute } from './useAppRoute'

const AttendancePage = lazy(async () => ({
  default: (await import('./attendance/AttendancePage')).AttendancePage,
}))
const MaintenancePage = lazy(() => import('./maintenance/MaintenancePage'))
const TeamPage = lazy(() => import('./team/TeamPage'))
const DesignPage = lazy(() => import('./design/DesignPage'))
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

export function App() {
  const store = useWorkspace()
  const router = useAppRoute(!!store.data && !store.demo)
  const { route, change } = router
  const page = route.page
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
  const demoRoute = page === 'demo' || page === 'demo/users' || page === 'demo/app/design'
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
          change(isTool(page) ? page : 'app', true, route.view, route.taskId, route.scope, route.design)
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
      router={router}
      store={workspace}
      onSignOut={signOut}
    />
  )
}

function Workspace({
  router,
  store,
  onSignOut,
}: {
  router: ReturnType<typeof useAppRoute>
  store: WorkspaceStore
  onSignOut: () => Promise<void>
}) {
  const { route, change, closeTask, guard } = router
  const { data, demo, notify, refresh } = store
  const { user, members, projects, workspace } = data
  const pref = workspace.id + '.'
  const [lastProject, select] = useLocalState(pref + 'selected', projects[0]?.id ?? '')
  const [lastModules, remember] = useLocalState<Record<string, string>>(pref + 'modules', {})
  const task = route.taskId ? data.tasks.find((t) => t.id === route.taskId) : undefined
  const taskProject = task && projects.find((p) => p.id === task.projectId)
  const taskModule = taskProject?.modules.find((m) => m.id === task?.moduleId)
  // An in-app history entry remembers IDs across renames. A pasted URL must
  // resolve its slugs inside this user's visible projects.
  const scoped = route.scope && !route.taskId
  const projectId = route.view?.projectId ?? taskProject?.id ?? lastProject
  const project =
    scoped && !route.view?.projectId
      ? projects.find((p) => p.slug === route.scope?.projectSlug)
      : (projects.find((p) => p.id === projectId) ?? (scoped ? undefined : projects[0]))
  const activeModule = scoped
    ? project?.modules.find((m) =>
        route.view?.moduleId ? m.id === route.view.moduleId : m.slug === route.scope?.moduleSlug,
      )
    : (project?.modules.find(
        (m) => m.id === (route.view?.moduleId ?? taskModule?.id ?? lastModules[project.id]),
      ) ?? project?.modules[0])
  const tool = isTool(route.page) ? tools[route.page] : undefined
  const teamRoute = demo ? 'demo/users' : 'users'
  const designRoute = demo ? 'demo/app/design' : 'app/design'
  const section = route.taskId
    ? 'Task'
    : scoped && !route.scope?.moduleSlug
      ? 'Overview'
      : (tool ?? route.view?.section ?? 'Projects')
  const canMaintain = !demo && user.role === 'owner'
  const favorites = data.starredProjects
  const [mobile, drawer] = useState(false)
  const [collapsed, collapse] = useLocalState('leadssync.sidebar.collapsed.' + user.id, false)
  const [panel, setPanel] = useState<Panel>()
  const [editingProjectId, setEditingProjectId] = useState<string>()
  const [managing, manage] = useState<{ projectId: string; moduleId?: string }>()
  const managedProject = projects.find((p) => p.id === managing?.projectId)
  const managedModule = managedProject?.modules.find((m) => m.id === managing?.moduleId)
  const [creation, edit] = useState<{ project: Project; defaults: Partial<TaskInput> }>()
  const editorProject = route.taskId
    ? taskProject
    : creation && projects.find((p) => p.id === creation.project.id)
  // A workspace refresh can revoke access while an editor is open.
  if (creation && (route.taskId || !editorProject)) edit(undefined)
  if (panel === 'project' && editingProjectId !== project?.id) setPanel(undefined)
  const [seen, markRead] = useLocalState(pref + 'seen', '')
  const unread = [...data.activities, ...data.comments].some(
    (e) => e.authorId !== user.id && e.createdAt > seen,
  )
  const page =
    section === 'Overview' && !project
      ? 'Project unavailable'
      : section === 'Projects' && !activeModule
        ? scoped
          ? 'Module unavailable'
          : 'Dashboard'
        : section
  const title =
    page === 'Task'
      ? (taskProject?.name ?? 'Task unavailable')
      : page === 'Projects' || page === 'Overview'
        ? (project?.name ?? 'Projects')
        : page
  const visible = page === 'Projects'
  const overview = page === 'Overview'
  const workspaceRoute = demo ? 'demo' : 'app'
  const currentProject = taskProject ?? (visible || overview ? project : undefined)
  const currentModule = taskModule ?? (visible ? activeModule : undefined)
  useLayoutEffect(() => {
    if (!currentProject) return
    if (
      overview &&
      (route.scope?.projectSlug !== currentProject.slug || route.view?.projectId !== currentProject.id)
    ) {
      change(workspaceRoute, true, { section: 'Overview', projectId: currentProject.id }, undefined, {
        projectSlug: currentProject.slug,
      })
      return
    }
    if (!currentModule) return
    const scope = modulePath(currentProject, currentModule)
    if (
      route.scope?.projectSlug !== scope.projectSlug ||
      route.scope?.moduleSlug !== scope.moduleSlug ||
      (!route.taskId && route.view?.moduleId !== currentModule.id)
    ) {
      const view = route.taskId
        ? route.view
        : { section: 'Projects' as const, projectId: currentProject.id, moduleId: currentModule.id }
      change(workspaceRoute, true, view, route.taskId, scope)
    }
  }, [change, currentModule, currentProject, overview, route, workspaceRoute])
  useEffect(() => {
    if (!(visible || overview) || !project) return
    select(project.id)
    if (!visible || !activeModule) return
    remember((prev) =>
      prev[project.id] === activeModule.id ? prev : { ...prev, [project.id]: activeModule.id },
    )
  }, [activeModule, project, visible, overview, select, remember])
  function leave(action: () => void) {
    if (guard.current) guard.current(action)
    else action()
  }
  function closeEditor() {
    if (route.taskId)
      closeTask(
        taskProject?.id,
        taskModule?.id,
        taskProject && taskModule ? modulePath(taskProject, taskModule) : undefined,
      )
    else edit(undefined)
  }
  function navigate(section: Section) {
    leave(() => {
      change(workspaceRoute, !tool && !route.taskId && !route.scope, {
        section,
        projectId: project?.id,
        moduleId: activeModule?.id,
      })
    })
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
    if (target !== route.page || route.design) leave(() => change(target))
    drawer(false)
  }
  function show(next?: Panel) {
    drawer(false)
    if (next === 'team') {
      openTool(teamRoute)
      return
    }
    if (next === 'login' || next === 'register') {
      leave(() => change(next === 'login' ? 'login' : 'signup'))
      return
    }
    if (next === 'notifications') markRead(new Date().toISOString())
    if (next === 'project') setEditingProjectId(project?.id)
    setPanel(next)
  }
  function go(p: Project, module?: ProjectModule, replace = false) {
    const here = module ? visible && activeModule?.id === module.id : overview && project?.id === p.id
    leave(() =>
      change(
        workspaceRoute,
        replace || here,
        { section: module ? 'Projects' : 'Overview', projectId: p.id, moduleId: module?.id },
        undefined,
        module ? modulePath(p, module) : { projectSlug: p.slug },
      ),
    )
    drawer(false)
  }
  function open(target: Task) {
    show()
    const owner = projects.find((p) => p.id === target.projectId)
    const module = owner?.modules.find((m) => m.id === target.moduleId)
    if (target.id === route.taskId || !owner || !module) return
    leave(() => change(workspaceRoute, !!route.taskId, route.view, target.id, modulePath(owner, module)))
  }
  function create(defaults: Partial<TaskInput> = {}) {
    if (project && activeModule) edit({ project, defaults: { ...defaults, moduleId: activeModule.id } })
    else show('newProject')
  }
  function manageModule(p: Project, module?: ProjectModule) {
    drawer(false)
    manage({ projectId: p.id, moduleId: module?.id })
  }
  async function signOut() {
    try {
      await onSignOut()
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  useEffect(() => {
    document.title =
      (task ? task.title + ' · ' : '') +
      (currentModule ? currentModule.name + ' · ' : '') +
      title +
      ' · LeadsSync'
    function shortcuts(e: KeyboardEvent) {
      if (route.design?.kind === 'files') return
      if (e.key === 'Escape') drawer(false)
      if (panel || managing || creation || document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPanel('search')
      } else if (
        e.key === 'c' &&
        visible &&
        activeModule?.methodology !== 'dex' &&
        project &&
        activeModule &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !(e.target as HTMLElement)?.closest('input,select,textarea,[contenteditable]')
      ) {
        e.preventDefault()
        edit({ project, defaults: { moduleId: activeModule.id } })
      }
    }
    document.addEventListener('keydown', shortcuts)
    return () => document.removeEventListener('keydown', shortcuts)
  }, [
    panel,
    managing,
    creation,
    title,
    visible,
    project,
    task,
    activeModule,
    currentModule,
    route.design,
  ])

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
            leave(() => void signOut())
          }}
        >
          <LogOut /> Sign out
        </button>
      )}
    </>
  )

  return (
    <div
      className={'shell' + (collapsed ? ' collapsed' : '') + (mobile ? ' mobile-open' : '')}
      data-design-editor={route.design?.kind === 'files'}
    >
      {mobile && (
        <button aria-label="Close navigation" className="scrim" onClick={() => drawer(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <button
            className="workspace-brand"
            aria-label="LeadsSync"
            title={demo ? 'Back to LeadsSync' : 'Dashboard'}
            onClick={() => (demo ? leave(() => change('home')) : navigate('Dashboard'))}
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
            <a
              href={routePath(designRoute)}
              title="Design"
              aria-current={page === 'Design' ? 'page' : undefined}
              className={page === 'Design' ? 'selected' : ''}
              onClick={(event) => openTool(designRoute, event)}
            >
              <PenTool />
              <span>Design</span>
            </a>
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
        <ProjectTree
          projects={projects}
          activeProjectId={currentProject?.id}
          activeModuleId={currentModule?.id}
          favorites={favorites}
          ordering={store.ordering}
          onOrder={store.changeOrder}
          userId={user.id}
          onProject={go}
          onModule={go}
          onManage={manageModule}
          onNewProject={() => show('newProject')}
          moduleUrl={(p, module) => routePath(workspaceRoute, undefined, modulePath(p, module))}
        />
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
          <div className={'crumbs' + (currentModule ? ' module-crumbs' : '')}>
            {currentProject && (
              <>
                <button onClick={() => navigate('Dashboard')}>
                  <FolderClosed size={16} />
                  Projects
                </button>
                <ChevronRight size={14} />
              </>
            )}
            {currentModule && currentProject ? (
              <>
                <button
                  className="project-crumb"
                  aria-label={'Overview of ' + currentProject.name}
                  title={currentProject.name}
                  onClick={() => go(currentProject)}
                >
                  {currentProject.name}
                </button>
                <ChevronRight size={14} />
                <strong title={currentModule.name}>{currentModule.name}</strong>
              </>
            ) : (
              <strong>{overview ? 'Overview' : title}</strong>
            )}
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
        {page === 'Design' && (
          <Suspense
            fallback={
              <div className="section-area" role="status">
                Opening Design…
              </div>
            }
          >
            <DesignPage
              data={data}
              demo={demo}
              guard={guard}
              path={route.design}
              navigate={(destination) =>
                leave(() => change(designRoute, false, undefined, undefined, undefined, destination))
              }
            />
          </Suspense>
        )}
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
        {(page === 'Module unavailable' || page === 'Project unavailable') && (
          <section className="section-area flow">
            <h1>{page}</h1>
            <p>The project or module may have been renamed, deleted or made private.</p>
            <button className="text-link" onClick={() => navigate('Dashboard')}>
              Back to dashboard
            </button>
          </section>
        )}
        {route.taskId && !editorProject && (
          <section className="section-area flow">
            <h1>Task unavailable</h1>
            <p>This task was deleted or you don’t have access to it.</p>
            <button className="text-link" onClick={closeEditor}>
              Back to workspace
            </button>
          </section>
        )}
        {editorProject && (
          <Suspense
            fallback={
              <div className="section-area" role="status">
                Opening task…
              </div>
            }
          >
            <TaskEditor
              key={task?.id ?? 'new'}
              task={task}
              defaults={creation?.defaults ?? {}}
              guard={route.taskId ? guard : undefined}
              notify={notify}
              project={editorProject}
              projectTasks={data.tasks.filter((t) => t.projectId === editorProject.id)}
              files={store}
              user={user}
              members={members}
              comments={data.comments}
              activities={data.activities}
              onClose={closeEditor}
              onDelete={async (id) => {
                await store.destroy(id)
                closeEditor()
                notify('Task deleted')
              }}
              onComment={store.comment}
              onSave={store.saveTask}
              onSaved={(moduleId) => {
                const destination = editorProject.modules.find((m) => m.id === moduleId)
                const moved = destination && moduleId !== (task?.moduleId ?? activeModule?.id)
                if (moved) {
                  edit(undefined)
                  change(
                    workspaceRoute,
                    !!task,
                    { section: 'Projects', projectId: editorProject.id, moduleId },
                    undefined,
                    modulePath(editorProject, destination),
                  )
                } else closeEditor()
                notify(
                  moved && task
                    ? 'Moved to ' + destination.name
                    : task
                      ? 'Changes saved'
                      : 'Task created',
                )
              }}
            />
          </Suspense>
        )}
        {project && (overview || (route.taskId && route.view?.section === 'Overview')) && (
          <KeepView mode={overview ? 'visible' : 'hidden'}>
            <ProjectOverview
              key={project.id}
              project={project}
              data={data}
              onSettings={() => show('project')}
              onAddModule={() => manageModule(project)}
              onModule={(module) => go(project, module)}
              onTask={open}
              starred={favorites.includes(project.id)}
              ordering={store.ordering}
              onStar={() =>
                void store.changeOrder({
                  kind: 'star',
                  projectId: project.id,
                  starred: !favorites.includes(project.id),
                })
              }
            />
          </KeepView>
        )}
        {project &&
          activeModule &&
          (visible || (route.taskId && route.view?.section === 'Projects')) && (
            <KeepView mode={visible ? 'visible' : 'hidden'}>
              <ProjectPage
                key={activeModule.id + (activeModule.methodology ?? 'default')}
                demo={demo}
                project={project}
                module={activeModule}
                manageModule={manageModule}
                data={data}
                show={show}
                open={open}
                create={create}
                update={store.update}
                saveColumn={store.saveColumn}
                deleteColumn={store.deleteColumn}
                notify={notify}
                favorites={favorites}
                ordering={store.ordering}
                toggleFavorite={() =>
                  void store.changeOrder({
                    kind: 'star',
                    projectId: project.id,
                    starred: !favorites.includes(project.id),
                  })
                }
              />
            </KeepView>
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
      {managedProject && (!managing?.moduleId || managedModule) && (
        <ModuleDialog
          key={managedModule?.id ?? managedProject.id}
          demo={demo}
          project={managedProject}
          members={data.members}
          module={managedModule}
          taskCount={
            managedModule ? data.tasks.filter((t) => t.moduleId === managedModule.id).length : 0
          }
          canDelete={user.role === 'owner'}
          onClose={() => manage(undefined)}
          onSave={async (name, settings) => {
            const saved = await store.saveModule(managedProject.id, name, settings, managedModule?.id)
            manage(undefined)
            if (!managedModule) go(managedProject, saved)
            notify(managedModule ? 'Module settings saved' : 'Module created')
          }}
          onDelete={async () => {
            if (!managedModule) return
            await store.deleteModule(managedProject.id, managedModule.id)
            manage(undefined)
            if (currentModule?.id === managedModule.id)
              go(
                managedProject,
                managedProject.modules.find((m) => m.id !== managedModule.id),
                true,
              )
            notify('Module deleted')
          }}
        />
      )}
      {(panel === 'project' || panel === 'newProject') && (
        <ProjectForm
          project={panel === 'project' ? project : undefined}
          store={store}
          go={(saved) => {
            if (!saved) change(workspaceRoute, true, { section: 'Dashboard' })
            else if (panel === 'newProject') go(saved, saved.modules[0])
            else {
              go(saved, overview ? undefined : activeModule, true)
              notify('Project settings saved')
            }
          }}
          close={() => show()}
        />
      )}
      {panel === 'search' && <CommandSearch data={data} close={() => show()} go={go} open={open} />}
      {panel === 'invite' && <InviteMembers store={store} show={show} />}
      {panel === 'help' && <Help close={() => show()} />}
      {store.toast && (
        <div className="toast" role="status">
          {store.toast}
        </div>
      )}
    </div>
  )
}
