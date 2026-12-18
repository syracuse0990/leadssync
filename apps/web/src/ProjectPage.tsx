import { useState } from 'react'
import {
  ArrowDownUp,
  Check,
  Ellipsis,
  FolderPlus,
  FolderPen,
  LayoutDashboard,
  Settings,
  Pencil,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  UserRoundPlus,
  X,
} from 'lucide-react'
import { CalendarView, ListView, TimelineView } from './views'
import { Board, type DisplayOptions } from './Board'
import type { Priority, Project, ProjectModule, Snapshot, Status, Task, TaskInput } from './types'
import { Avatar, priorities } from './shared'
import { projectStatuses } from './workflow'
import { rank, type WorkspaceStore } from './workspace'
import { Popover, useLocalState } from './ui'
import { matches, type ShowPanel } from './dialogs'
import { allViews, projectViews, selectedView, viewIcons, type ViewPreference } from './projects/views'
import { ModuleSummary } from './modules/ModuleSummary'
import { DexModule } from './dex/DexModule'

const otherViews = { Calendar: CalendarView, Timeline: TimelineView }
const sortLabels = {
  manual: 'Manual order',
  priority: 'Priority',
  date: 'Due date',
  title: 'Task name',
  recent: 'Recently updated',
}
type Sort = keyof typeof sortLabels
const priorityKeys = Object.keys(priorities) as Priority[]
const order: Record<Sort, (a: Task, b: Task) => number> = {
  manual: (a, b) => rank(a) - rank(b) || a.number - b.number,
  priority: (a, b) => priorityKeys.indexOf(a.priority) - priorityKeys.indexOf(b.priority),
  title: (a, b) => a.title.localeCompare(b.title),
  date: (a, b) => (a.dueDate ?? 'z').localeCompare(b.dueDate ?? 'z'),
  recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
}
const defaultOptions = { covers: true, descriptions: true, priorities: true, keys: false }
const fields: Record<keyof DisplayOptions, string> = {
  covers: 'Cover images',
  descriptions: 'Descriptions',
  priorities: 'Priority flags',
  keys: 'Task IDs',
}
type Filters = { status?: Status; priority?: Priority; assignee?: string; tag?: string }
type Props = {
  demo: boolean
  data: Snapshot
  project: Project
  module: ProjectModule
  manageModule: (project: Project, module?: ProjectModule) => void
  favorites: string[]
  ordering: boolean
  toggleFavorite: () => void
  show: ShowPanel
  open: (task: Task) => void
  create: (values: Partial<TaskInput>) => void
  update: WorkspaceStore['update']
  saveColumn: WorkspaceStore['saveColumn']
  deleteColumn: WorkspaceStore['deleteColumn']
  notify: WorkspaceStore['notify']
}
export function ProjectPage(props: Props) {
  const { data, project, module, manageModule, demo, open } = props
  if (module.methodology === 'dex')
    return (
      <DexModule
        data={data}
        project={project}
        module={module}
        demo={demo}
        open={open}
        settings={() => manageModule(project, module)}
      >
        <TaskViews {...props} embedded />
      </DexModule>
    )
  return <TaskViews {...props} />
}

function TaskViews({
  embedded,
  data,
  project,
  module,
  manageModule,
  favorites,
  ordering,
  toggleFavorite,
  show,
  open,
  create,
  update,
  saveColumn,
  deleteColumn,
  notify,
}: Props & { embedded?: boolean }) {
  const [summary, showSummary] = useState(false)
  const views = projectViews(project.views)
  const configuration = views.join(',')
  const [preference, remember] = useLocalState<ViewPreference>('view.' + project.id, {
    configuration,
    view: views[0],
  })
  const view = selectedView(views, preference)
  if (typeof preference === 'string' || preference?.configuration !== configuration)
    remember({ configuration, view })
  const [sort, setSort] = useLocalState<Sort>('sort.' + project.id, 'manual')
  const [options, setOptions] = useLocalState<DisplayOptions>('cards.' + project.id, defaultOptions)
  const [filters, setFilters] = useState<Filters>({})
  const [query, setQuery] = useState('')
  const [search, searching] = useState(false)
  const moduleTasks = data.tasks.filter((t) => t.moduleId === module.id)
  const tags = [...new Set(moduleTasks.map((t) => t.tag).filter(Boolean))]
  const tasks = moduleTasks
    .filter(
      (t) =>
        matches(t, project, query) &&
        (!filters.priority || filters.priority === t.priority) &&
        (!filters.tag || filters.tag === t.tag) &&
        (!filters.status || filters.status === t.status) &&
        (!filters.assignee || filters.assignee === (t.assigneeId ?? 'unassigned')),
    )
    .sort(order[sort])
  const filterCount = Object.values(filters).filter(Boolean).length
  const starred = favorites.includes(project.id)
  const comments = new Map<string, number>()
  for (const c of data.comments) comments.set(c.taskId, (comments.get(c.taskId) ?? 0) + 1)
  function add(values: Partial<TaskInput> = {}) {
    create({
      assigneeId: filters.assignee === 'unassigned' ? null : filters.assignee,
      priority: filters.priority,
      status: filters.status,
      tag: filters.tag,
      ...values,
    })
  }
  const shared = {
    project,
    tasks,
    members: data.members,
    onOpen: open,
    onCreate: (dueDate?: string) => add({ dueDate }),
    onUpdate: update,
  }
  const Alternate = view === 'Calendar' || view === 'Timeline' ? otherViews[view] : undefined
  function clear() {
    setFilters({})
    setQuery('')
    searching(false)
  }

  return (
    <>
      <section className={'project-header' + (embedded ? ' embedded-tasks' : '')}>
        <div className="heading">
          {!embedded && (
            <div className="heading-title">
              <h1 title={project.description || project.name}>{project.name}</h1>
              <button
                className="icon-btn"
                title={starred ? 'Unstar project' : 'Star project'}
                aria-pressed={starred}
                disabled={ordering}
                onClick={toggleFavorite}
              >
                <Star
                  size={19}
                  fill={starred ? '#ffc44e' : 'none'}
                  color={starred ? '#f3ab29' : 'currentColor'}
                />
              </button>
              <Popover label="Project options" trigger={<Ellipsis size={20} />} align="left">
                {(close) => (
                  <>
                    <button
                      onClick={() => {
                        close()
                        manageModule(project)
                      }}
                    >
                      <FolderPlus /> Add module
                    </button>
                    <button
                      onClick={() => {
                        close()
                        manageModule(project, module)
                      }}
                    >
                      <FolderPen /> Edit module
                    </button>
                    <button
                      onClick={() => {
                        close()
                        show('project')
                      }}
                    >
                      <Pencil /> Project settings
                    </button>
                    <button
                      disabled={ordering}
                      onClick={() => {
                        close()
                        toggleFavorite()
                      }}
                    >
                      <Star />
                      {starred ? 'Unstar' : 'Star'} project
                    </button>
                  </>
                )}
              </Popover>
            </div>
          )}
          <div className="project-actions">
            {!embedded && (
              <button
                type="button"
                title="Module settings"
                aria-label="Module settings"
                className="secondary module-gear"
                onClick={() => manageModule(project, module)}
              >
                <Settings size={16} />
                <span>Module settings</span>
              </button>
            )}
            <button className="avatars" aria-label="View team members" onClick={() => show('team')}>
              {data.members.slice(0, 4).map((m) => (
                <Avatar key={m.id} member={m} size={32} />
              ))}
              {data.members.length > 4 && <span>+{data.members.length - 4}</span>}
            </button>
            {data.user.role === 'owner' && (
              <button onClick={() => show('invite')} className="secondary invite" aria-label="Invite">
                <UserRoundPlus size={16} />
                <span>Invite</span>
              </button>
            )}
            <span className="divider" />
            <button className="primary" onClick={() => add()}>
              <Plus size={18} />
              Add task
            </button>
          </div>
        </div>
        <div className="view-nav">
          <div className="module-tabs">
            {!embedded && (
              <button
                type="button"
                className="module-summary-tab"
                aria-pressed={summary}
                onClick={() => showSummary(true)}
              >
                <LayoutDashboard size={16} />
                Summary
              </button>
            )}
            <nav aria-label="Project views">
              {allViews
                .filter((key) => views.includes(key))
                .map((key) => {
                  const Icon = viewIcons[key]
                  return (
                    <button
                      key={key}
                      className={!summary && key === view ? 'active' : ''}
                      aria-pressed={!summary && key === view}
                      onClick={() => {
                        showSummary(false)
                        remember({ configuration, view: key })
                      }}
                    >
                      <Icon size={17} />
                      {key}
                    </button>
                  )
                })}
            </nav>
          </div>
          {!summary && (
            <div className="tools">
              {search ? (
                <div className="quick-find">
                  <input
                    aria-label="Search tasks"
                    placeholder="Search tasks…"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        searching(false)
                        setQuery('')
                      }
                    }}
                  />
                  <button
                    className="icon-btn"
                    onClick={() => {
                      searching(false)
                      setQuery('')
                    }}
                    aria-label="Close search"
                  >
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <button className="icon-btn" title="Search tasks" onClick={() => searching(true)}>
                  <Search size={17} />
                </button>
              )}
              <Popover
                label="Filter tasks"
                trigger={
                  <>
                    <SlidersHorizontal size={16} />
                    <span>Filter{filterCount ? ' (' + filterCount + ')' : ''}</span>
                  </>
                }
                className={'tool' + (filterCount ? ' applied' : '')}
                width={246}
              >
                {(close) => (
                  <div className="stack filter">
                    <strong>Filter tasks</strong>
                    <label>
                      Assignee
                      <select
                        value={filters.assignee ?? ''}
                        onChange={(e) =>
                          setFilters({ ...filters, assignee: e.target.value || undefined })
                        }
                      >
                        <option value="">Everyone</option>
                        <option value="unassigned">Unassigned</option>
                        {data.members.map((m) => (
                          <option value={m.id} key={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Priority
                      <select
                        value={filters.priority ?? ''}
                        onChange={(e) =>
                          setFilters({ ...filters, priority: (e.target.value || undefined) as Priority })
                        }
                      >
                        <option value="">Any priority</option>
                        {priorityKeys.map((p) => (
                          <option key={p} value={p}>
                            {priorities[p].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Status
                      <select
                        value={filters.status ?? ''}
                        onChange={(e) => setFilters({ ...filters, status: e.target.value || undefined })}
                      >
                        <option value="">All statuses</option>
                        {projectStatuses(project).map((status) => (
                          <option key={status.id} value={status.id}>
                            {status.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Tag
                      <select
                        value={filters.tag ?? ''}
                        onChange={(e) => setFilters({ ...filters, tag: e.target.value || undefined })}
                      >
                        <option value="">All tags</option>
                        {tags.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <footer>
                      <button className="text-link" onClick={clear}>
                        Reset
                      </button>
                      <button className="primary" onClick={close}>
                        Done
                      </button>
                    </footer>
                  </div>
                )}
              </Popover>
              {!['Timeline', 'Calendar'].includes(view) && (
                <Popover
                  label="Sort tasks"
                  trigger={
                    <>
                      <ArrowDownUp size={16} />
                      <span>Sort</span>
                    </>
                  }
                  className={'tool' + (sort !== 'manual' ? ' applied' : '')}
                >
                  {(close) => (
                    <>
                      <small>Sort by</small>
                      {(Object.keys(sortLabels) as Sort[]).map((key) => (
                        <button
                          key={key}
                          onClick={() => {
                            setSort(key)
                            close()
                          }}
                        >
                          {sortLabels[key]}
                          {sort === key && <Check className="trailing" />}
                        </button>
                      ))}
                    </>
                  )}
                </Popover>
              )}
              {view === 'Board' && (
                <>
                  <span className="divider" />
                  <Popover label="Board settings" trigger={<Settings2 size={18} />}>
                    {() => (
                      <>
                        <small>Show on cards</small>
                        {(Object.keys(fields) as (keyof DisplayOptions)[]).map((key) => (
                          <button
                            key={key}
                            aria-pressed={options[key]}
                            onClick={() => setOptions({ ...options, [key]: !options[key] })}
                          >
                            {fields[key]}
                            {options[key] && <Check className="trailing" />}
                          </button>
                        ))}
                      </>
                    )}
                  </Popover>
                </>
              )}
            </div>
          )}
        </div>
      </section>
      {summary ? (
        <div className="section-area flow">
          <ModuleSummary data={data} project={project} module={module} open={open} />
        </div>
      ) : (
        <>
          {(filterCount > 0 || query) && (
            <div className="filtered">
              {tasks.length} of {moduleTasks.length} tasks
              <button className="text-link" onClick={clear}>
                Clear filters <X size={13} />
              </button>
            </div>
          )}
          <div className="canvas">
            {view === 'List' ? (
              <ListView
                {...shared}
                allTasks={moduleTasks}
                add={add}
                saveColumn={saveColumn}
                deleteColumn={deleteColumn}
                notify={notify}
              />
            ) : Alternate ? (
              <Alternate {...shared} />
            ) : (
              <Board
                {...shared}
                comments={comments}
                options={options}
                manual={sort === 'manual'}
                createIn={(status) => add({ status })}
              />
            )}
          </div>
        </>
      )}
    </>
  )
}
