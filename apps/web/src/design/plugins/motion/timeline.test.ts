import { describe, expect, it } from 'vitest'
import { layer, sheet } from '../../scene'
import { base, makeClip, parseMotion, presets, sample, updateKey } from './timeline'
import { encodeMotion, outputSize } from './encode'
import { animatedSvg } from './svg'

const box = { x: 0, y: 0, w: 339, h: 95 }
function drawing() {
  const page = { ...sheet(0), motionMs: 3250 }
  const frame = layer('frame', page.id, box)
  const button = layer('rect', page.id, box, { parent: frame.id, motion: JSON.stringify(presets.Pulse) })
  const other = layer('ellipse', page.id, box, { motion: JSON.stringify(presets['Fade in']) })
  const scene = { layers: [frame, button, other], pages: [page], notes: [] }
  return { scene, frame, page, button, other }
}

describe('Motion', () => {
  it('samples each interval with the arriving easing and holds the ends', () => {
    const from = base(200, { opacity: 0 }),
      to = base(800, { y: 400, ease: 'out', angle: 180, scale: 50 })
    const track = [from, to]
    expect(sample(track, 0)).toMatchObject({ opacity: 0, y: 0 })
    expect(sample(track, 500)).toMatchObject({ opacity: 75, y: 300, angle: 135, scale: 62.5 })
    expect(sample(track, 920)).toMatchObject({ opacity: 100, y: 400 })
    expect(sample(presets.Spin, 250).angle).toBe(90)
    expect(sample(presets.Pulse, 500).scale).toBe(120)
  })
  it('inserts sorted keys, edits one property and round trips the document payload', () => {
    const keys = updateKey(presets.Spin, 250, { x: 55 })
    const changed = updateKey(keys, 250, { opacity: 60 })
    expect(changed.map((k) => k.at)).toEqual([0, 250, 1000])
    expect(changed[1]).toMatchObject({ x: 55, opacity: 60, angle: 90 })
    expect(parseMotion(JSON.stringify(changed))).toEqual(changed)
    expect(updateKey([], 130, { y: 35 })[0]).toEqual(base(0))
  })
  it('rejects malformed, unordered and unsafe keyframes', () => {
    for (const raw of [
      '',
      'bad',
      '{}',
      '[null]',
      JSON.stringify([base(123), base(0)]),
      JSON.stringify([{ ...base(1), ease: '__proto__' }]),
      JSON.stringify([base(0, { x: Infinity })]),
      JSON.stringify([base(1, { scale: -1 })]),
    ])
      expect(parseMotion(raw)).toEqual([])
  })
  it('keeps frame clips private to their own layers and uses codec-compatible sizes', () => {
    const { scene, frame, page, button } = drawing()
    const clip = makeClip(scene, page.id, frame.id, new Map())
    expect(Array.from(clip.tracks.keys())).toEqual([button.id])
    expect(clip.duration).toEqual(3250)
    expect(outputSize(clip.box, 'mp4')).toEqual({ width: 340, height: 96 })
    expect(outputSize(clip.box, 'svg')).toEqual({ width: 339, height: 95 })
    expect(outputSize({ ...box, w: 1600, h: 900 }, 'gif')).toEqual({ width: 640, height: 360 })
    const all = makeClip(scene, page.id, '', new Map())
    expect(all.tracks.size).toBe(2)
  })
  it('generates an animated vector with a matching duration, clipped contents and no executable input', async () => {
    const { scene, frame, page, button } = drawing()
    button.path = 'M0 0"/><script>alert(1)</script>'
    button.name = button.path
    const clip = makeClip(scene, page.id, frame.id, new Map())
    const svg = await animatedSvg(clip, 339, 95).text()
    expect(svg).toContain('<animateTransform')
    expect(svg).toContain('dur="3250ms"')
    expect(svg).toContain('keyTimes="0;0.5;1"')
    expect(svg).toContain('clipPath')
    expect(svg).not.toContain('script')
  })
  it('aborts an export and refuses to encode an empty scene', async () => {
    const { scene, frame, page } = drawing()
    const clip = makeClip(scene, page.id, frame.id, new Map())
    const job = new AbortController()
    job.abort()
    await expect(encodeMotion(clip, 'svg', job.signal, () => {})).rejects.toMatchObject({
      name: 'AbortError',
    })
    clip.tracks.clear()
    await expect(encodeMotion(clip, 'mp4', job.signal, () => {})).rejects.toThrow('Animate a layer')
  })
})
