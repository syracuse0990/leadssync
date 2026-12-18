import { describe, expect, it } from 'vitest'
import { layer, sanitize, children } from '../scene'
import { starter } from '../starters'
import { analyze, candidates, canFill, describe as describeReference, suggestedFrame } from './context'
import { prepare, insert, stale, type FrameDraft } from './draft'

const draft: FrameDraft = {
  name: 'Customers',
  background: '#F5F6FB',
  layers: [],
  sourceLabel: 'Customers',
  returnLabel: 'Overview',
  table: {
    title: 'Customers',
    subtitle: 'Manage customers',
    action: 'Add customer',
    columns: ['Customer', 'Status'],
    rows: [['Ana Reyes', 'Active']],
    accent: '#111111',
  },
}
function fixture() {
  const scene = starter('dashboard')
  const rows = scene.layers
  const page = scene.pages[0].id
  const frame = rows[0]
  const target = layer(
    'frame',
    page,
    { x: -80, y: 894, w: 1207, h: 756 },
    { name: 'Empty', order: rows.length },
  )
  rows.push(target)
  const context = analyze(frame, rows, target.w, target.h)
  const options = {
    draft,
    rows,
    page,
    width: target.w,
    height: target.h,
    target,
    center: { x: 0, y: 0 },
    context,
  }
  return { scene, rows, page, frame, context, target, options }
}
describe('AI frame context and prototype', () => {
  it('matches a punctuated frame title even when a different screen is selected, and honors a new theme', () => {
    const { rows, frame, target } = fixture()
    const other = { ...frame, name: 'Analytics', id: 'second' }
    const list = [other, frame]
    expect(suggestedFrame(list, 'Copy the Analytics Desktop Frame design', other.id)).toBe(frame)
    expect(suggestedFrame(list, 'Create a profile', other.id)).toBe(other)
    for (const prompt of ['start fresh', 'Use a new theme', 'Build from scratch'])
      expect(suggestedFrame(list, prompt)).toBeUndefined()
    expect(candidates(children(rows), rows)).toEqual([frame])
    expect(canFill(target, rows)).toBe(true)
  })
  it('shares only bounded visible reference fields and skips hidden content', () => {
    const { rows, frame, page } = fixture()
    const hidden = layer(
      'group',
      page,
      { x: 0, y: 0, w: 220, h: 550 },
      { parent: frame.id, hidden: true },
    )
    rows.push(
      hidden,
      layer(
        'text',
        page,
        { x: 32, y: 380, w: 165, h: 32 },
        { parent: hidden.id, fill: '#ABCDEF', size: 16, text: 'Private' },
      ),
    )
    const context = analyze(frame, rows, 1200, 800)
    const ref = describeReference(context, 'synthetic')
    expect(ref.navigation).toEqual(['Overview', 'Customers', 'Transactions', 'Reports', 'Settings'])
    expect(ref.active).toEqual('Overview')
    expect(ref.colors).not.toContain('#ABCDEF')
    expect(JSON.stringify(ref)).not.toContain(frame.id)
  })
  it('copies the active indicator, preserves the empty frame geometry and supports a round trip', () => {
    const { scene, options, frame, target, context } = fixture()
    const next = prepare(options)
    const result = structuredClone(scene)
    insert(result, next, next.initial)
    sanitize(result)
    const menu = children(result.layers, target.id)
    const customer = menu.find((l) => l.text === 'Customers' && l.x < target.x + 222)!
    const active = menu.find((l) => l.name === 'Active navigation')!
    expect(customer.fill).toBe(context.active!.fill)
    expect(active.y).toBe(customer.y - 12)
    expect(menu.find((l) => l.text === 'Overview')!.link).toBe(frame.id)
    expect(result.layers.find((l) => l.id === next.initial.forward)!.link).toBe(target.id)
    expect(result.layers.find((l) => l.id === target.id)).toMatchObject({
      name: 'Customers',
      w: 1207,
      h: 756,
      x: -80,
      y: 894,
    })
    expect(scene.layers.find((l) => l.id === next.initial.forward)!.link).toBe('')
    expect(new Set(result.layers.map((l) => l.id)).size).toBe(result.layers.length)
  })
  it('rejects stale drafts if another editor changes the reference or fills the destination', () => {
    const { scene, rows, page, target, options } = fixture()
    const next = prepare(options)
    expect(stale(rows, next)).toBe(false)
    const other = structuredClone(scene)
    other.layers[1].fill = '#AAAAAA'
    expect(() => insert(other, next, next.initial)).toThrow('changed')
    rows.push(layer('rect', page, { x: 0, y: 910, w: 22, h: 22 }, { parent: target.id }))
    expect(canFill(target, rows)).toBe(false)
    expect(() => insert(scene, next, next.initial)).toThrow('changed')
  })
  it('leaves locked or linked sources alone and supports opting out of prototype links', () => {
    const { scene, options, context, frame } = fixture()
    const control = context.menu[1]
    control.locked = true
    expect(prepare(options).initial.forward).toBe('')
    control.locked = false
    control.link = frame.id
    const next = prepare(options)
    expect(next.initial.forward).toBe('')
    insert(scene, next, { forward: '', back: '' })
    expect(control.link).toBe(frame.id)
    expect(scene.layers.filter((l) => l.link)).toEqual([control])
  })
})
