import { expect, it } from 'vitest'
import { allViews, projectViews, selectedView, toggleView } from './views'

it('preserves the last tab for projects created before view settings', () => {
  expect(projectViews()).toEqual(['Board', 'List', 'Timeline', 'Calendar'])
  expect(selectedView(projectViews(), 'Calendar')).toBe('Calendar')
  expect(selectedView(projectViews(['Board', 'Calendar']), 'Calendar')).toBe('Board')
})

it('promotes the default once and keeps at least one module view enabled', () => {
  const initial = projectViews(['Calendar', ...allViews])
  expect(initial).toEqual(['Calendar', 'Board', 'List', 'Timeline'])
  expect(toggleView(initial, 'Calendar')).toEqual(['Board', 'List', 'Timeline'])
  expect(toggleView(['List'], 'List')).toEqual(['List'])
  expect(toggleView(['List', 'Calendar'], 'Board')).toEqual(['List', 'Board', 'Calendar'])
})

it('keeps the last tab until the enabled set or the default changes', () => {
  const saved = { configuration: 'List,Board,Timeline', view: 'Timeline' } as const
  expect(selectedView(['List', 'Board', 'Timeline'], saved)).toBe('Timeline')
  expect(selectedView(['Board', 'List', 'Timeline'], saved)).toBe('Board')
  expect(selectedView(['List', 'Timeline'], saved)).toBe('List')
})
