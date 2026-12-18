import { beforeAll, describe, expect, it } from 'vitest'
import init from 'loro-crdt/web/loro_wasm.js'
import loroBinary from 'loro-crdt/web/loro_wasm_bg.wasm?url&inline'
import { ArtDocument } from './document'
import {
  ancestors,
  branch,
  children,
  duplicate,
  layer,
  paintOrder,
  roots,
  sanitize,
  sheet,
  uid,
} from './scene'
import type { Scene } from './types'

beforeAll(async () => {
  // Exercise the actual browser build, including its snapshot and undo code.
  const bytes = await (await fetch(loroBinary)).arrayBuffer()
  await init({ module_or_path: bytes })
})

const bounds = { x: 10, y: 20, w: 240, h: 120 }
function drawing(): Scene {
  const page = sheet(0)
  const frame = layer('frame', page.id, bounds)
  const title = layer(
    'text',
    page.id,
    { x: 40, y: 50, w: 80, h: 20 },
    {
      parent: frame.id,
      text: 'Welcome',
      order: 1,
    },
  )
  return { pages: [page], layers: [frame, title], notes: [] }
}

function peers(scene: Scene) {
  const base = new ArtDocument(scene).snapshot()
  return [new ArtDocument(base), new ArtDocument(base)]
}

describe('Shared design documents', () => {
  it('recovers one editable page when two peers delete opposite pages', () => {
    const [a, b] = peers({ pages: [sheet(0), sheet(1)], layers: [], notes: [] })
    a.edit((s) => s.pages.pop())
    b.edit((s) => s.pages.shift())
    a.merge(b.snapshot())
    b.merge(a.snapshot())
    expect(a.scene.pages).toHaveLength(1)
    expect(a.scene.pages).toEqual(b.scene.pages)
    b.edit((s) => {
      s.pages[0].name = 'New flow'
      s.layers.push(layer('frame', s.pages[0].id, bounds))
    })
    a.merge(b.snapshot())
    expect(a.scene.pages[0].name).toBe('New flow')
    expect(new ArtDocument(a.snapshot()).scene.layers).toHaveLength(1)
  })

  it('converges on independent edits to a single layer and undoes only local changes', () => {
    const [alice, bob] = peers(drawing())
    const original = alice.scene.layers[1]
    expect(alice.canUndo).toBe(false)
    expect(
      alice.edit((scene) => {
        scene.layers[1].x = original.x
      }),
    ).toBe(false)
    expect(alice.canUndo).toBe(false)
    alice.edit((scene) => {
      scene.layers[1].x = 75
      scene.layers[1].y = 65
    })
    bob.edit((scene) => {
      scene.layers[1].fill = '#1379aa'
      scene.layers[1].text = 'Welcome back'
    })
    const aliceCopy = alice.snapshot()
    alice.merge(bob.snapshot())
    bob.merge(aliceCopy)
    expect(alice.scene).toEqual(bob.scene)
    const merged = { ...original, x: 75, y: 65, fill: '#1379aa', text: 'Welcome back' }
    expect(alice.scene.layers[1]).toEqual(merged)
    expect(alice.undo()).toBe(true)
    expect(alice.scene.layers[1]).toEqual({ ...merged, x: original.x, y: original.y })
    bob.merge(alice.snapshot())
    expect(bob.scene).toEqual(alice.scene)
    expect(alice.canRedo).toBe(true)
    expect(alice.undo(true)).toBe(true)
    expect(alice.scene.layers[1]).toEqual(merged)
    expect(new ArtDocument(alice.snapshot()).scene).toEqual(alice.scene)
  })

  it('retains concurrent insertions, page edits and comments across repeated snapshot imports', () => {
    const [alice, bob] = peers(drawing())
    const page = alice.scene.pages[0].id
    const a = layer('ellipse', page, bounds, { order: 2 })
    const b = layer('rect', page, bounds, { order: 2 })
    alice.edit((scene) => {
      scene.layers.push(a)
      scene.pages[0].name = 'Checkout'
    })
    bob.edit((scene) => {
      scene.layers.push(b)
      scene.notes.push({
        id: uid(),
        page,
        author: 'Bob',
        x: 90,
        y: 30,
        text: 'Check spacing',
        resolved: false,
        at: '2026-12-18T18:00:00Z',
      })
    })
    const aliceCopy = alice.snapshot(),
      bobCopy = bob.snapshot()
    alice.merge(bobCopy)
    bob.merge(aliceCopy)
    bob.merge(aliceCopy)
    expect(bob.scene).toEqual(alice.scene)
    expect(bob.scene.layers.slice(-2).map((l) => l.id)).toEqual([a.id, b.id].sort())
    expect(bob.scene.pages[0].name).toBe('Checkout')
    expect(bob.scene.notes.map((n) => n.text)).toEqual(['Check spacing'])
  })

  it('rejects invalid edits before they can change the snapshot or undo history', () => {
    const doc = new ArtDocument(drawing())
    const before = structuredClone(doc.scene)
    expect(() =>
      doc.edit((s) => {
        s.layers[0].x = Number.POSITIVE_INFINITY
      }),
    ).toThrow()
    expect(() =>
      doc.edit((s) => {
        s.layers[1].fill = 'url(https://example.org)'
      }),
    ).toThrow()
    expect(() =>
      doc.edit((s) => {
        s.pages.length = 0
      }),
    ).toThrow()
    expect(doc.canUndo).toBe(false)
    expect(doc.scene).toEqual(before)
    expect(new ArtDocument(doc.snapshot()).scene).toEqual(before)
  })

  it('converges when two editors simultaneously move sibling frames into one another', () => {
    const scene = drawing()
    const first = scene.layers[0]
    const second = layer('frame', first.page, bounds, { order: 2 })
    scene.layers.push(second)
    const [alice, bob] = peers(scene)
    alice.edit((s) => {
      s.layers[0].parent = second.id
    })
    bob.edit((s) => {
      s.layers[2].parent = first.id
    })
    const beforeMerge = alice.snapshot()
    alice.merge(bob.snapshot())
    bob.merge(beforeMerge)
    expect(alice.scene).toEqual(bob.scene)
    expect(paintOrder(alice.scene.layers)).toHaveLength(3)
    expect(new ArtDocument(alice.snapshot()).scene).toEqual(bob.scene)
  })
})

describe('Design scene tree', () => {
  it('breaks parent cycles and detaches invalid links without losing visible children', () => {
    const s = drawing()
    const [frame, text] = s.layers
    const group = layer('group', frame.page, bounds, { parent: frame.id, order: 2 })
    frame.parent = group.id
    text.parent = text.id
    text.source = uid()
    text.link = uid()
    s.layers.push(group)
    sanitize(s)
    expect(text).toMatchObject({ parent: '', source: '', link: '' })
    for (const row of s.layers) expect(ancestors(s.layers, row)).not.toContain(row)
    expect(paintOrder(s.layers)).toHaveLength(3)
  })

  it('drops layers from deleted pages and detaches cross-page parents', () => {
    const s = drawing()
    const other = sheet(1)
    s.pages.unshift(other)
    const detached = layer('rect', other.id, bounds, { parent: s.layers[0].id })
    s.layers.push(detached, layer('rect', uid(), bounds))
    sanitize(s)
    expect(s.pages[1]).toBe(other)
    expect(s.layers).toHaveLength(3)
    expect(detached.parent).toBe('')
  })

  it('orders the stack, skips hidden layers in auto layout and moves nested children together', () => {
    const s = drawing()
    const [frame, text] = s.layers
    Object.assign(frame, { flow: 'row', padding: 12, gap: 10, cross: 'center' })
    const hidden = layer('ellipse', frame.page, bounds, { order: 2, parent: frame.id, hidden: true })
    const nested = layer(
      'frame',
      frame.page,
      { x: 0, y: 0, w: 40, h: 40 },
      { order: 3, parent: frame.id },
    )
    const icon = layer('rect', frame.page, { x: 3, y: 6, w: 12, h: 12 }, { order: 4, parent: nested.id })
    s.layers.push(icon, nested, hidden)
    sanitize(s)
    expect(children(s.layers, frame.id)).toEqual([text, hidden, nested])
    expect(paintOrder(s.layers)).toEqual([frame, text, nested, icon])
    expect(text).toMatchObject({ x: 22, y: 70 })
    expect(nested).toMatchObject({ x: 112, y: 60 })
    expect(icon).toMatchObject({ x: 115, y: 66 })
    expect(roots(s.layers, [text.id, nested.id, icon.id])).toEqual([text, nested])
    frame.flow = 'column'
    sanitize(s)
    expect(text).toMatchObject({ x: 90, y: 32 })
    expect(nested).toMatchObject({ x: 110, y: 62 })
    expect(icon).toMatchObject({ x: 113, y: 68 })
  })

  it('duplicates descendants and internal frame links without mutating the originals', () => {
    const s = drawing()
    const [frame, text] = s.layers
    text.link = frame.id
    const [copyId] = duplicate(s, [frame], 30)
    sanitize(s)
    const copied = branch(s.layers, copyId)
    expect(copied).toHaveLength(1)
    expect(copied[0].id).not.toBe(text.id)
    expect(copied[0]).toMatchObject({ parent: copyId, link: copyId, x: text.x + 30, y: text.y + 30 })
    expect(text.parent).toBe(frame.id)
    expect(text.link).toBe(frame.id)
  })
})
