import { describe, expect, it } from 'vitest'
import { bounds, layer, sanitize, sheet } from '../scene'
import { hit } from '../engine'
import { compose, templates, wireframe } from './layout'
import { contrast, readable } from './style-utils'
describe('design plugin geometry and color', () => {
  it('preserves portrait frames and fits skewed and rotated layers', () => {
    const box = { x: 0, y: 0, w: 390, h: 844 }
    expect(bounds([box])).toEqual(box)
    const rotated = bounds([{ ...box, angle: 90 }])
    expect(rotated.h).toBeCloseTo(390)
    expect(rotated.w).toBeCloseTo(844)
    expect(bounds([{ ...box, skewX: 45 }]).w).toBeCloseTo(1234)
    expect(bounds([{ ...box, skewY: 45 }]).h).toBeCloseTo(1234)
    expect(hit({ ...box, skewX: 45 }, 'rect', 0, { x: 624, y: 810 }, 0)).toBe(true)
    expect(hit({ ...box, skewX: 45 }, 'rect', 0, { x: 11, y: 810 }, 0)).toBe(false)
  })
  it('builds editable templates in all supported sizes', () => {
    const page = sheet(0)
    for (const name of templates)
      for (const width of [390, 820, 1440]) {
        const draft = wireframe(name, 'New screen', width, 'Continue', 8)
        const layers = compose(draft, width, page.id, { x: 0, y: 0 }, [])
        sanitize({ pages: [page], layers, notes: [] })
        expect(layers.slice(1).every((l) => l.parent === layers[0].id)).toBe(true)
        expect(
          draft.layers.every(
            (l) => l.w > 0 && l.h > 0 && l.y + l.h <= draft.height && l.x + l.w <= width,
          ),
        ).toBe(true)
      }
  })
  it('tracks connectors across moves and safely detaches missing ends', () => {
    const page = sheet(0)
    const a = layer('rect', page.id, { x: 0, y: 0, w: 70, h: 30 })
    const b = layer('ellipse', page.id, { x: 220, y: 0, w: 50, h: 30 })
    const arrow = layer('arrow', page.id, { x: 0, y: 0, w: 1, h: 1 }, { fromId: a.id, toId: b.id })
    const scene = { layers: [a, b, arrow], pages: [page], notes: [] }
    sanitize(scene)
    expect(arrow.w).toBeCloseTo(138)
    b.x += 20
    sanitize(scene)
    expect(arrow.w).toBeCloseTo(158)
    scene.layers = [a, arrow]
    sanitize(scene)
    expect(arrow.fromId).toBe('')
  })
  it('uses unrounded contrast for pass/fail and provides a passing color', () => {
    expect(contrast('#ffffff', '#000000')).toBe(21)
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.5)
    for (const c of ['#050505', '#777777', '#fffffe', '#ee5c43'])
      expect(contrast(readable(c, c), c)).toBeGreaterThanOrEqual(4.5)
  })
})
