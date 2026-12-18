import { afterEach, expect, it, vi } from 'vitest'
import { sampleWorkspace } from '../demo'
import { applyOrder, importStars, legacyStars, pinnedFirst } from './order'

afterEach(() => vi.unstubAllGlobals())

it('keeps personal stars in their original team slots during a regular drag', () => {
  const original = sampleWorkspace()
  original.starredProjects = ['brand', 'web']
  const sorted = applyOrder(original, { kind: 'projects', starred: false, ids: ['launch', 'app'] })!
  expect(sorted.projects.map((p) => p.id)).toEqual(['web', 'launch', 'brand', 'app'])
  expect(pinnedFirst(sorted.projects, sorted.starredProjects).map((p) => p.id)).toEqual([
    'brand',
    'web',
    'launch',
    'app',
  ])
  expect(original.projects.map((p) => p.id)).toEqual(['web', 'app', 'brand', 'launch'])
})

it('rejects stale, duplicate and cross-group IDs before previewing the new order', () => {
  const data = sampleWorkspace()
  for (const ids of [
    ['brand', 'app'],
    ['brand', 'app', 'app'],
    ['web', 'app', 'brand'],
  ]) {
    expect(applyOrder(data, { kind: 'projects', starred: false, ids })).toBeUndefined()
  }
  expect(
    applyOrder(data, { kind: 'modules', projectId: 'web', ids: [data.projects[1].modules[0].id] }),
  ).toBeUndefined()
})

it('reads visible legacy stars newest first and keeps preferences already saved on the server', async () => {
  const data = sampleWorkspace()
  const saved = ['launch', 'missing', null, 'app', 'app']
  const getItem = vi.fn(() => JSON.stringify(saved))
  const removeItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem, removeItem })
  expect(legacyStars(data.workspace.id, data.projects)).toEqual(['app', 'launch'])
  await importStars(data)
  expect(data.starredProjects).toEqual(['web'])
  expect(removeItem).toHaveBeenCalledWith(data.workspace.id + '.favorites')
})
