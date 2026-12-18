import { CalendarDays, ChartNoAxesGantt, Columns3, List } from 'lucide-react'
import type { ProjectView } from '../types'

export const viewIcons = { Board: Columns3, List, Timeline: ChartNoAxesGantt, Calendar: CalendarDays }
export const allViews = Object.keys(viewIcons) as ProjectView[]

// Store the default first, but always present the tabs in a consistent order.
export function projectViews(selection?: ProjectView[]): ProjectView[] {
  const first = selection?.find((view) => allViews.includes(view))
  if (!first) return [...allViews]
  return [first, ...allViews.filter((view) => view !== first && selection?.includes(view))]
}

export function toggleView(views: ProjectView[], view: ProjectView) {
  if (!views.includes(view)) return projectViews([...views, view])
  return views.length === 1 ? views : views.filter((v) => v !== view)
}

// Before shared defaults, the browser stored only the last tab name.
export type ViewPreference = ProjectView | { configuration: string; view: ProjectView }

export function selectedView(views: ProjectView[], preference?: ViewPreference) {
  const configuration = views.join(',')
  if (typeof preference === 'string') {
    if (configuration === allViews.join(',') && views.includes(preference)) return preference
  } else if (preference?.configuration === configuration && views.includes(preference.view)) {
    return preference.view
  }
  return views[0]
}
