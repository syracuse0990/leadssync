import { useLayoutEffect } from 'react'
import { ChevronRight, Ellipsis, Plus, Star } from 'lucide-react'
import type { Project, ProjectModule } from '../types'
import { useLocalState } from '../ui'
import './project-tree.css'

interface Props {
  projects: Project[]
  activeProjectId?: string
  activeModuleId?: string
  favorites: string[]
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
  const ordered = [...projects].sort((a, b) => Number(starred.has(b.id)) - Number(starred.has(a.id)))
  return (
    <nav className="side-nav project-links project-tree" aria-label="Projects">
      {ordered.map((project) => {
        const current = activeProjectId === project.id
        const open = expanded.includes(project.id)
        const groupId = 'modules-' + project.id
        const toggleLabel = (open ? 'Collapse ' : 'Expand ') + project.name
        return (
          <div key={project.id} className="project-branch">
            <div className={'project-branch-head' + (current ? ' current' : '')}>
              <button
                type="button"
                className="project-branch-name"
                title={project.name}
                aria-label={project.name}
                onClick={() => {
                  if (!open) setExpanded([...expanded, project.id])
                  onProject(project)
                }}
              >
                <b aria-hidden="true" style={{ backgroundColor: project.color }}>
                  {Array.from(project.name)[0]?.toUpperCase()}
                </b>
                <span>{project.name}</span>
                {starred.has(project.id) && (
                  <Star size={13} color="#f3a526" fill="#ffbb38" aria-hidden="true" />
                )}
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
                    <li key={module.id}>
                      <a
                        title={module.name + ' · ' + href}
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
