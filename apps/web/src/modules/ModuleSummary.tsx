import type { Project, ProjectModule, Snapshot, Task } from '../types'
import { People, TaskList } from '../projects/ProjectOverview'
import { summarizeProject } from '../projects/summary'
import { localToday } from '../views/dates'
import { TaskOverview } from '../views/Dashboard'
import { taskSummary } from '../workflow'
import './module-summary.css'

interface Props {
  project: Project
  module: ProjectModule
  data: Snapshot
  open: (task: Task) => void
}

export function ModuleSummary({ data, project, module, open }: Props) {
  const today = localToday()
  const tasks = data.tasks.filter((t) => t.moduleId === module.id && t.projectId === project.id)
  const summary = summarizeProject({ ...data, tasks }, { ...project, modules: [module] }, today)
  const { groups, active } = taskSummary({ projects: [project], tasks })
  const deadlines = active.filter((t) => t.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const list = { project, today, members: new Map(data.members.map((m) => [m.id, m])), onTask: open }
  return (
    <section className="dash project-overview module-summary" aria-label="Module summary">
      {module.methodology !== 'dex' && (
        <header>
          <h2>{module.name}</h2>
          {module.description && <p>{module.description}</p>}
        </header>
      )}
      <div className="po-columns">
        <div>
          <section className="dash-card ms-progress">
            <header>
              <h2>Module progress</h2>
              <span>
                {summary.closed} of {tasks.length} completed
              </span>
            </header>
            <div className="dash-meter">
              <span
                style={{ width: (tasks.length ? (summary.closed * 100) / tasks.length : 0) + '%' }}
              />
            </div>
            <div className="ms-counts">
              <span>
                <strong>{active.length}</strong> Open
              </span>
              <span data-late={summary.overdue > 0}>
                <strong>{summary.overdue}</strong> Overdue
              </span>
              <span>
                <strong>{summary.unassigned}</strong> Unassigned
              </span>
            </div>
          </section>
          <People data={data} summary={summary} {...list} />
        </div>
        <div>
          <TaskOverview groups={groups} active={active} count={tasks.length} />
          <section className="dash-card po-deadlines" aria-label="Module deadlines">
            <header>
              <h2>Deadlines</h2>
            </header>
            <TaskList tasks={deadlines} {...list} empty="No open tasks with due dates." />
          </section>
        </div>
      </div>
    </section>
  )
}
