import type { Task } from './types'

export function descendants(tasks: Task[], id: string) {
  const children = childrenByParent(tasks)
  const ids = new Set([id])
  for (const key of ids) {
    for (const child of children.get(key) ?? []) ids.add(child.id)
  }
  return ids
}

function childrenByParent(tasks: Task[]) {
  const children = new Map<string, Task[]>()
  for (const task of tasks) {
    if (!task.parentId) continue
    const siblings = children.get(task.parentId) ?? []
    siblings.push(task)
    children.set(task.parentId, siblings)
  }
  return children
}

export type Row = { task: Task; depth: number; childCount: number }

// The project sort orders siblings. A matching child stays visible when filters hide its parent.
export function groupedRows(tasks: Task[], collapsed: Set<string>) {
  const ids = new Set(tasks.map((t) => t.id))
  const children = childrenByParent(tasks)
  const groups = new Map<string, { rows: Row[]; total: number }>()
  for (const root of tasks) {
    if (root.parentId && ids.has(root.parentId)) continue
    const group = groups.get(root.status) ?? { rows: [], total: 0 }
    groups.set(root.status, group)
    const stack = [{ task: root, depth: 0, hidden: false }]
    while (stack.length) {
      const { task, depth, hidden } = stack.pop()!
      const nested = children.get(task.id) ?? []
      group.total++
      if (!hidden) group.rows.push({ task, depth, childCount: nested.length })
      for (let i = nested.length - 1; i >= 0; i--) {
        stack.push({ task: nested[i], depth: depth + 1, hidden: hidden || collapsed.has(task.id) })
      }
    }
  }
  return groups
}
