import { describe, expect, it } from 'vitest'
import { sampleWorkspace } from './demo'
import { descendants, groupedRows } from './hierarchy'

const task = sampleWorkspace().tasks[0]
const root = { ...task, id: 'parent', status: 'todo' }
const child = { ...task, id: 'child', parentId: root.id, status: 'progress' }
const note = { ...task, id: 'note', parentId: child.id, status: 'review' }
const sibling = { ...task, id: 'sibling', parentId: root.id, status: 'done' }

describe('List hierarchy', () => {
  it('groups mixed-status branches under the root, respecting the order of siblings', () => {
    const tasks = [sibling, note, child, root]
    const groups = groupedRows(tasks, new Set())
    expect(groups.size).toBe(1)
    expect(groups.get('todo')?.rows.map((row) => [row.task.id, row.depth])).toEqual([
      ['parent', 0],
      ['sibling', 1],
      ['child', 1],
      ['note', 2],
    ])
    expect(descendants(tasks, child.id)).toEqual(new Set(['child', 'note']))
    const collapsed = groupedRows(tasks, new Set([child.id])).get('todo')
    expect(collapsed?.rows).toHaveLength(3)
    expect(collapsed?.total).toBe(4)
  })
  it('retains matching children when a filter excludes the parent', () => {
    const groups = groupedRows([note, child], new Set([root.id]))
    expect(groups.get('progress')?.rows.map((row) => row.task.id)).toEqual(['child', 'note'])
  })
})
