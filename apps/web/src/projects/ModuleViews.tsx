import { Check } from 'lucide-react'
import type { ProjectView } from '../types'
import { allViews, projectViews, toggleView, viewIcons } from './views'
import './project-form.css'

export function ModuleViews({
  views,
  onChange,
  disabled,
}: {
  views: ProjectView[]
  onChange: (views: ProjectView[]) => void
  disabled: boolean
}) {
  const enabled = allViews.filter((view) => views.includes(view))
  return (
    <fieldset className="module-views" disabled={disabled}>
      <legend>Module views</legend>
      <small>Choose the tabs available in every module of this project.</small>
      <div>
        {allViews.map((view) => {
          const Icon = viewIcons[view]
          const active = views.includes(view)
          const last = active && views.length === 1
          return (
            <button
              key={view}
              type="button"
              aria-pressed={active}
              disabled={last}
              title={last ? 'Keep at least one view enabled.' : undefined}
              onClick={() => onChange(toggleView(views, view))}
            >
              <Icon size={16} aria-hidden="true" />
              {view}
              <span>{active && <Check size={12} aria-hidden="true" />}</span>
            </button>
          )
        })}
      </div>
      <label>
        Default view
        <select
          value={views[0]}
          disabled={views.length === 1}
          onChange={(e) => onChange(projectViews([e.target.value as ProjectView, ...views]))}
        >
          {enabled.map((view) => (
            <option key={view}>{view}</option>
          ))}
        </select>
      </label>
    </fieldset>
  )
}
