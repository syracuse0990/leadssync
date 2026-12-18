import { afterEach, expect, it, vi } from 'vitest'
import binary from './generated/geometry.wasm?url&inline'

const box = { x: 30, y: 10, w: 80, h: 20 }
const children = [
  { x: 0, y: 0, w: 8, h: 4 },
  { x: 0, y: 0, w: 10, h: 8 },
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('remains usable when the browser blocks WebAssembly', async () => {
  const request = vi.fn().mockRejectedValue(new Error('blocked'))
  vi.stubGlobal('fetch', request)
  const engine = await import('./engine')
  await Promise.all([engine.initEngine(), engine.initEngine()])
  expect(request).toHaveBeenCalledTimes(1)
  expect(engine.hit(box, 'frame', 90, { x: 70, y: 50 }, 0)).toBe(true)
  expect(engine.hit(box, 'line', 0, { x: 30, y: 30 }, 1)).toBe(false)
  expect(engine.hit(box, 'arrow', 0, { x: 30, y: 30 }, 1, true)).toBe(true)
  expect(engine.hit(box, 'ellipse', 0, { x: 30, y: 30 }, 1)).toBe(false)
  expect(engine.intersects(box, { x: 120, y: 50, w: -12, h: -24 })).toBe(true)
  expect(engine.resize(box, 'e', { x: 0, y: 20 }, 90, true)).toEqual({ x: 20, y: 17.5, w: 100, h: 25 })
  expect(engine.layout(box, children, 'row', 4, 2, 'center')).toEqual([
    { x: 34, y: 18 },
    { x: 44, y: 16 },
  ])
  expect(engine.layout(box, children, 'column', 4, 2, 'end')).toEqual([
    { x: 98, y: 14 },
    { x: 96, y: 20 },
  ])
})

it('compiles and calls the generated binary and matches fallback geometry on every handle', async () => {
  const request = fetch
  vi.stubGlobal('fetch', () => request(binary))
  const native = WebAssembly
  const used = new Set<string>()
  vi.stubGlobal('WebAssembly', {
    async instantiate(buffer: ArrayBuffer) {
      const { instance } = await native.instantiate(buffer)
      const exports = Object.fromEntries(
        Object.entries(instance.exports).map(([name, fn]) => [
          name,
          (...args: number[]) => {
            if (typeof fn !== 'function') throw Error(name)
            used.add(name)
            return fn(...args)
          },
        ]),
      )
      return { instance: { exports } }
    },
  })
  const engine = await import('./engine')
  const handles = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
  const targets = [
    { x: 113, y: 80, w: 9, h: 4 },
    { x: 112, y: -40, w: 3, h: 49 },
  ]
  const operations = () => ({
    sizes: handles.flatMap((handle) =>
      [true, false].map((lock) => engine.resize(box, handle, { x: 18, y: -7 }, 32, lock)),
    ),
    hits: ['rect', 'line', 'arrow', 'ellipse'].flatMap((kind) =>
      [0, -27, 90, 180].map((angle) => engine.hit(box, kind, angle, { x: 65, y: 25 }, 5, true)),
    ),
    marquee: engine.intersects(box, children[0]),
    positions: engine.layout(box, children, 'column', 4, 3, 'end'),
    guides: engine.snap(box, targets, 4),
    noGuides: engine.snap(box, targets, 0.5),
  })
  const before = operations()
  await engine.initEngine()
  const after = operations()
  expect(used).toEqual(new Set(['ls_hit', 'ls_intersects', 'ls_resize', 'ls_snap', 'ls_align']))
  const { sizes, ...other } = after
  const { sizes: expected, ...reference } = before
  expect(other).toEqual(reference)
  expect(after.guides).toEqual({ dx: 2, dy: -1, guideX: 112, guideY: 9 })
  expect(after.noGuides).toEqual({ dx: 0, dy: 0 })
  sizes.forEach((size, i) => {
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(size[key]).toBeCloseTo(expected[i][key], 9)
  })
})
