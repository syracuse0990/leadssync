import { describe, expect, it } from 'vitest'
import { edgeSample, keyColor, toHex } from './cutout'
import { lorem, limits } from './lorem'
import { stories, devices, illustration, mockup } from './art'
import { sheet, layer, sanitize } from '../../scene'
import catalog from '../../generated/icons.json'

const origin = { x: 25, y: 16 }
const page = sheet(0)
const frame = layer('frame', page.id, { ...origin, w: 390, h: 844 })
const label = layer(
  'text',
  page.id,
  { x: 40, y: 36, w: 120, h: 32 },
  { text: 'Hello', parent: frame.id },
)
const source = { pages: [page], layers: [frame, label], notes: [] }

describe('Design asset plugins', () => {
  it('ships the Lucide paths, names, aliases and license as one local catalog', () => {
    const paths: Record<string, string> = catalog.icons
    expect(Object.keys(paths).length).toBeGreaterThan(2000)
    expect(catalog.license).toContain('Lucide')
    expect(Object.values(catalog.aliases).every((name) => !!paths[name])).toBe(true)
    expect(Object.values(paths).every((path) => /^M[MmLlHhVvCcSsQqTtAaZz0-9 .,+-]+$/.test(path))).toBe(
      true,
    )
    expect(paths.heart).toBeTruthy()
  })

  it('respects the requested word, sentence and paragraph counts', () => {
    expect(lorem('Words', 2)).toBe('Lorem ipsum')
    expect(lorem('Words', 999).split(' ')).toHaveLength(limits.Words)
    expect(lorem('Sentences', 10).match(/\./g)).toHaveLength(10)
    expect(lorem('Paragraphs', 3).split('\n\n')).toHaveLength(3)
    expect(lorem('Words', 7, 1)).not.toBe(lorem('Words', 7))
  })

  it('keeps enclosed colors unless matching across the whole image', () => {
    const data = new Uint8ClampedArray(5 * 5 * 4).fill(255)
    for (const index of [6, 7, 8, 11, 13, 16, 17, 18]) data.set([0, 0, 0, 255], 4 * index)
    const pixels = { width: 5, height: 5, data } as ImageData
    expect(edgeSample(pixels)).toBe('#ffffff')
    expect(keyColor(pixels, '#ffffff', 0, true)).toBe(16)
    expect(data[12 * 4 + 3]).toBe(255)
    expect(keyColor(pixels, '#ffffff', 0, false)).toBe(1)
    expect(data[12 * 4 + 3]).toBe(0)
    expect(data[11 * 4 + 3]).toBe(255)
  })

  it('softens nearby colors without increasing opacity', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 0, 16, 0, 0, 128, 64, 0, 0, 255])
    const pixels = { width: 3, height: 1, data } as ImageData
    expect(keyColor(pixels, toHex([0, 0, 0]), 10, true)).toBe(1)
    expect([...data]).toEqual([0, 0, 0, 0, 16, 0, 0, 64, 64, 0, 0, 255])
  })

  it('builds editable illustration groups using the chosen accent', () => {
    for (const name of stories) {
      const layers = illustration(name, '#123456', true, page.id, origin)
      expect(layers[0].kind).toBe('group')
      expect(layers.slice(1).every((l) => l.parent === layers[0].id)).toBe(true)
      expect(layers.some((l) => l.fill === '#123456')).toBe(true)
      expect(sanitize({ ...source, layers }).layers).toHaveLength(layers.length)
    }
  })

  it('clones the screen hierarchy beside the original and keeps screen coordinates', () => {
    for (const device of devices) {
      const result = mockup(source, frame, page.id, origin, device, false, '#eeeedd')
      const copied = result.at(-1)!
      const newFrame = result.find((l) => l.id === copied.parent)!
      expect(newFrame.id).not.toBe(frame.id)
      expect(copied.text).toBe(label.text)
      expect(copied.x - newFrame.x).toBe(label.x - frame.x)
      expect(copied.y - newFrame.y).toBe(label.y - frame.y)
      expect(result[0].x).toBeGreaterThan(frame.x + frame.w)
      expect(sanitize({ ...source, layers: result }).layers).toHaveLength(result.length)
    }
    expect(source.layers).toEqual([frame, label])
  })
})
