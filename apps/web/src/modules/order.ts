import type { Project, Snapshot } from '../types'
import { request } from '../api'

export type OrderChange =
  | { kind: 'star'; projectId: string; starred: boolean }
  | { kind: 'projects'; starred: boolean; ids: string[] }
  | { kind: 'modules'; projectId: string; ids: string[] }

export function persistOrder(change: OrderChange) {
  switch (change.kind) {
    case 'star':
      return request('projects/' + change.projectId + '/star', 'PUT', { starred: change.starred })
    case 'projects':
      return request('projects/order', 'PUT', { ids: change.ids, starred: change.starred })
    case 'modules':
      return request('projects/' + change.projectId + '/modules/order', 'PUT', { ids: change.ids })
  }
}

// Pinning changes the personal display order, never the underlying team order.
export function pinnedFirst(projects: Project[], stars: string[]) {
  const rank = new Map(stars.map((id, index) => [id, index]))
  return [...projects].sort(
    (a, b) => (rank.get(a.id) ?? stars.length) - (rank.get(b.id) ?? stars.length),
  )
}

// Replace only the selected slots so a personal star will keep its original
// position in the shared list when unstarred. Reject stale or partial lists.
function permute<T extends { id: string }>(rows: T[], ids: string[], eligible: (row: T) => boolean) {
  const items = new Map(rows.filter(eligible).map((row) => [row.id, row]))
  if (items.size !== ids.length || new Set(ids).size !== ids.length || ids.some((id) => !items.has(id)))
    return
  let i = 0
  return rows.map((row) => (items.has(row.id) ? items.get(ids[i++])! : row))
}

export function applyOrder(data: Snapshot, change: OrderChange): Snapshot | undefined {
  const { projects, starredProjects: stars } = data
  if (change.kind === 'star') {
    if (!projects.some((p) => p.id === change.projectId)) return
    if (stars.includes(change.projectId) === change.starred) return data
    const starredProjects = change.starred
      ? [change.projectId, ...stars]
      : stars.filter((id) => id !== change.projectId)
    return { ...data, starredProjects }
  }
  if (change.kind === 'modules') {
    const project = projects.find((p) => p.id === change.projectId)
    if (!project) return
    const modules = permute(project.modules, change.ids, () => true)
    if (!modules) return
    return { ...data, projects: projects.map((p) => (p === project ? { ...p, modules } : p)) }
  }
  const ordered = permute(projects, change.ids, (p) => stars.includes(p.id) === change.starred)
  if (!ordered) return
  return change.starred ? { ...data, starredProjects: change.ids } : { ...data, projects: ordered }
}

// The previous release used this browser key and appended each new star.
export function legacyStars(workspaceId: string, projects: Project[]) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(workspaceId + '.favorites') ?? 'null')
    if (Array.isArray(saved)) {
      const visible = new Set(projects.map((p) => p.id))
      return [
        ...new Set(saved.filter((id): id is string => typeof id === 'string' && visible.has(id))),
      ].reverse()
    }
  } catch {
    /* Storage may be disabled. */
  }
}

export async function importStars(data: Snapshot) {
  const ids = legacyStars(data.workspace.id, data.projects)
  if (!ids?.length) return
  // Never override preferences already saved on another device.
  if (!data.starredProjects.length) {
    for (const projectId of ids.reverse()) {
      await persistOrder({ kind: 'star', projectId, starred: true })
      data.starredProjects.unshift(projectId)
    }
  }
  try {
    localStorage.removeItem(data.workspace.id + '.favorites')
  } catch {
    /* Browser-only settings. */
  }
}
