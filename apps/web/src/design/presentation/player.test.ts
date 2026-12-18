import { describe, it, expect } from 'vitest'
import { layer } from '../scene'
import { begin, layout, next, screen } from './player'

const A = layer('frame', 'home', { x: 400, y: 120, w: 390, h: 844 })
const B = layer('frame', 'home', { x: 1400, y: 120, w: 390, h: 844 })
const C = layer('frame', 'home', { x: 2000, y: 120, w: 320, h: 210 })
const frames = [A, B, C]
const go = { link: B.id, id: 'a-to-b' }
const back = { interaction: 'back', link: '', id: 'back' } as const
const open = { interaction: 'overlay', link: C.id, id: 'open' } as const
describe('Prototype player', () => {
  it('fits and scrolls a long screen instead of allocating a giant backing canvas', () => {
    const { zoom, x, y } = layout(A, 900, 820, 'fit', 24)
    expect(zoom).toBeCloseTo(772 / 844)
    expect(A.y * zoom + y).toBeCloseTo(24)
    expect(A.x * zoom + x).toBeCloseTo((900 - A.w * zoom) / 2)
    const full = layout({ ...A, h: 10000 }, 780, 780, 'width', 0)
    expect(full.h).toBe(20000)
    expect(full.y).toBe(-240)
    expect(layout(A, 320, 640, 'actual', 24)).toMatchObject({ w: 390, h: 844, zoom: 1 })
  })
  it('dismisses overlays before walking back and skips removed frames', () => {
    const navigated = next(begin(A.id), go, frames)
    const over = next(navigated, open, frames)
    expect(over).toMatchObject({ frame: B.id, overlay: C.id })
    const closed = next(over, back, frames)
    expect(closed.overlay).toBeUndefined()
    expect(closed.frame).toBe(B.id)
    expect(next(closed, back, frames).frame).toBe(A.id)
    expect(next(closed, back, [B, C])).toBe(closed)
    expect(next(over, { ...back, interaction: 'close' }, frames).frame).toBe(B.id)
  })
  it('halts repeating timers but accepts manual navigation', () => {
    const start = begin(A.id)
    const toB = { ...go, trigger: 'delay' } as const
    const toA = { ...back, trigger: 'delay' } as const
    const cycle = next(next(start, toB, frames), toA, frames)
    const stopped = next(cycle, toB, frames)
    expect(stopped).toMatchObject({ frame: A.id, paused: true })
    expect(next(stopped, go, frames)).toMatchObject({ frame: B.id, paused: false, automatic: [] })
  })
  it('ignores hidden layers and broken links and picks the earliest valid timer', () => {
    const item = layer('text', 'home', { x: 2, y: 2, w: 100, h: 42 }, { parent: A.id, link: B.id })
    const timer = { ...item, id: 'automatic', trigger: 'delay' as const, delayMs: 600 }
    const result = screen(
      A,
      [
        ...frames,
        item,
        timer,
        { ...item, id: 'hidden', hidden: true },
        { ...item, id: 'broken', link: 'missing' },
        { ...timer, id: 'later', delayMs: 900 },
      ],
      frames,
    )
    expect(result.targets).toEqual([item])
    expect(result.timer).toBe(timer)
  })
})
