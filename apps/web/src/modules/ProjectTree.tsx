import { useLayoutEffect } from 'react'
import { ChevronRight, Ellipsis, Plus, Star } from 'lucide-react'
import type { Project, ProjectModule } from '../types'
import { useLocalState } from '../ui'
import { useTreeSort } from './useTreeSort'
import type { OrderChange } from './order'
import './project-tree.css'

interface Props {
  projects: Project[]
  activeProjectId?: string
  activeModuleId?: string
  favorites: string[]
  ordering: boolean
  onOrder: (change: OrderChange) => void
  userId: string
  onProject: (project: Project) => void
  onModule: (project: Project, module: ProjectModule) => void
  onManage: (project: Project, module?: ProjectModule) => void
  onNewProject: () => void
  moduleUrl: (project: Project, module: ProjectModule) => string
}

export function ProjectTree({
  projects,
  activeProjectId,
  activeModuleId,
  favorites,
  ordering,
  onOrder,
  userId,
  onProject,
  onModule,
  onManage,
  onNewProject,
  moduleUrl,
}: Props) {
  const [expanded, setExpanded] = useLocalState<string[]>(
    'leadssync.sidebar.projects.expanded.' + userId,
    [],
  )
  // Reveal the destination on navigation, including when a task opens from search.
  // A refresh of the same module should leave manual collapses alone.
  useLayoutEffect(() => {
    if (activeProjectId)
      setExpanded((ids) => (ids.includes(activeProjectId) ? ids : [...ids, activeProjectId]))
  }, [activeProjectId, activeModuleId, setExpanded])

  const starred = new Set(favorites)
  const regular = projects.filter((p) => !starred.has(p.id)).map((p) => p.id)
  const sort = useTreeSort(ordering, onOrder)
  return (
    <nav
      className="side-nav project-links project-tree"
      aria-label="Projects"
      aria-busy={ordering}
      {...sort.container}
    >
      <span className="tree-sort-notice" aria-live="polite">
        {sort.announcement}
      </span>
      {projects.map((project) => {
        const current = activeProjectId === project.id
        const pinned = starred.has(project.id)
        const starLabel = (pinned ? 'Unstar ' : 'Star ') + project.name
        const projectIds = pinned ? favorites : regular
        const modules = project.modules.map((m) => m.id)
        const open = expanded.includes(project.id)
        const groupId = 'modules-' + project.id
        const toggleLabel = (open ? 'Collapse ' : 'Expand ') + project.name
        return (
          <div
            key={project.id}
            className="project-branch"
            data-sort-project={project.id}
            data-sort={sort.indicator(project.id)}
          >
            <div className={'project-branch-head' + (current ? ' current' : '')}>
              <button
                type="button"
                className="project-branch-name"
                {...sort.sortable(project.id, { kind: 'projects', starred: pinned, ids: projectIds })}
                title={project.name + (projectIds.length > 1 ? ' · Drag or use Alt+↑/↓ to reorder' : '')}
                aria-label={project.name}
                aria-current={current && !activeModuleId ? 'page' : undefined}
                onClick={() => {
                  if (!open) setExpanded([...expanded, project.id])
                  onProject(project)
                }}
              >
                <b data-grip="" aria-hidden="true" style={{ backgroundColor: project.color }}>
                  {Array.from(project.name)[0]?.toUpperCase()}
                </b>
                <span>{project.name}</span>
              </button>
              <button
                type="button"
                className="project-branch-action project-pin"
                disabled={ordering}
                title={starLabel}
                aria-label={starLabel}
                aria-pressed={pinned}
                onClick={() => onOrder({ kind: 'star', projectId: project.id, starred: !pinned })}
              >
                <Star size={14} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="project-branch-action"
                aria-label={'Add module to ' + project.name}
                title={'Add module to ' + project.name}
                onClick={() => onManage(project)}
              >
                <Plus size={15} />
              </button>
              <button
                type="button"
                className="project-branch-action project-branch-toggle"
                aria-label={toggleLabel}
                title={toggleLabel}
                aria-expanded={open}
                aria-controls={groupId}
                onClick={() =>
                  setExpanded(
                    open ? expanded.filter((id) => id !== project.id) : [...expanded, project.id],
                  )
                }
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <ul
              id={groupId}
              className="project-modules"
              aria-label={project.name + ' modules'}
              hidden={!open}
            >
              {open &&
                project.modules.map((module) => {
                  const href = moduleUrl(project, module)
                  return (
                    <li
                      key={module.id}
                      data-sort-module={module.id}
                      data-sort={sort.indicator(module.id)}
                    >
                      <a
                        {...sort.sortable(module.id, {
                          kind: 'modules',
                          projectId: project.id,
                          ids: modules,
                        })}
                        title={
                          module.name +
                          ' · ' +
                          href +
                          (modules.length > 1 ? ' · Drag or use Alt+↑/↓ to reorder' : '')
                        }
                        href={href}
                        aria-current={current && activeModuleId === module.id ? 'page' : undefined}
                        onClick={(event) => {
                          if (
                            event.button !== 0 ||
                            event.altKey ||
                            event.ctrlKey ||
                            event.metaKey ||
                            event.shiftKey
                          )
                            return
                          event.preventDefault()
                          onModule(project, module)
                        }}
                      >
                        <i data-grip="" aria-hidden="true" />
                        <span>{module.name}</span>
                      </a>
                      <button
                        type="button"
                        className="project-branch-action"
                        aria-label={'Manage ' + module.name}
                        title={'Manage ' + module.name}
                        onClick={() => onManage(project, module)}
                      >
                        <Ellipsis size={15} />
                      </button>
                    </li>
                  )
                })}
            </ul>
          </div>
        )
      })}
      {!projects.length && (
        <button type="button" title="Create project" onClick={onNewProject}>
          <Plus />
          <span>Create project</span>
        </button>
      )}
    </nav>
  )
}
