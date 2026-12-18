import { bounds, center, children, clamp, paintOrder } from '../../scene'
import { paint, type Images } from '../../render'
import type { Layer, Scene } from '../../types'
import type { Box } from '../../engine'

// Time is a normalized integer so changing the duration never shifts keys off the timeline.
export const END = 1000
export const MAX_KEYS = 80
export const easeNames = {
  linear: 'Linear',
  in: 'Ease in',
  out: 'Ease out',
  smooth: 'Ease in & out',
}
export const limits = {
  x: [-10000, 10000],
  y: [-10000, 10000],
  scale: [1, 600],
  angle: [-1080, 1080],
  opacity: [0, 100],
} as const
export type Keyframe = {
  at: number
  x: number
  y: number
  scale: number
  angle: number
  opacity: number
  ease: keyof typeof easeNames
}
export const base = (at: number, values: Partial<Keyframe> = {}): Keyframe => ({
  x: 0,
  y: 0,
  scale: 100,
  angle: 0,
  opacity: 100,
  ease: 'smooth',
  ...values,
  at,
})
export const presets = {
  'Fade in': [base(0, { opacity: 0 }), base(END)],
  'Slide up': [base(0, { opacity: 0, y: 72 }), base(END, { ease: 'out' })],
  Pulse: [base(0), base(500, { scale: 120 }), base(END)],
  Spin: [base(0), base(END, { angle: 360, ease: 'linear' })],
}
export function parseMotion(raw: string | undefined): Keyframe[] {
  if (!raw || raw.length > 12000) return []
  try {
    const keys: unknown = JSON.parse(raw)
    if (!Array.isArray(keys) || keys.length > MAX_KEYS) return []
    const track: Keyframe[] = []
    for (const k of keys) {
      if (
        !k ||
        !Number.isInteger(k.at) ||
        k.at < 0 ||
        k.at > END ||
        (track.length && k.at <= track[track.length - 1].at) ||
        typeof k.ease !== 'string' ||
        !Object.hasOwn(easeNames, k.ease)
      )
        return []
      for (const [name, [min, max]] of Object.entries(limits)) {
        if (!Number.isFinite(k[name]) || k[name] < min || k[name] > max) return []
      }
      const { at, x, y, scale, angle, opacity, ease } = k
      track.push({ at, x, y, scale, angle, opacity, ease })
    }
    return track
  } catch {
    return []
  }
}
export function sample(keys: Keyframe[], at: number): Keyframe {
  if (!keys.length) return base(at)
  const index = keys.findIndex((k) => k.at >= at)
  if (index <= 0 || keys[index].at === at) return base(at, keys[index < 0 ? keys.length - 1 : index])
  const a = keys[index - 1],
    b = keys[index]
  const t = (at - a.at) / (b.at - a.at)
  const u =
    b.ease === 'smooth'
      ? t * t * (3 - 2 * t)
      : b.ease === 'in'
        ? t * t
        : b.ease === 'out'
          ? t * (2 - t)
          : t
  const mix = (p: number, q: number) => p + (q - p) * u
  return {
    at,
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    scale: mix(a.scale, b.scale),
    angle: mix(a.angle, b.angle),
    opacity: mix(a.opacity, b.opacity),
    ease: b.ease,
  }
}
export function updateKey(keys: Keyframe[], at: number, patch: Partial<Keyframe>) {
  const key = { ...sample(keys, at), ...patch, at }
  for (const name of Object.keys(limits) as (keyof typeof limits)[]) {
    const [min, max] = limits[name]
    key[name] = Math.round(clamp(key[name], min, max) * 100) / 100
  }
  const rest = keys.filter((k) => k.at !== at)
  if (!keys.length) rest.push(base(at === 0 ? END : 0))
  return [...rest, key].sort((a, b) => a.at - b.at)
}
export type Clip = {
  layers: Layer[]
  roots: Layer[]
  visible: Layer[]
  tracks: Map<string, Keyframe[]>
  images: Images
  background: string
  duration: number
  box: Box
  title: string
}
// Parse once per document revision. Rendering and prototype playback share
// these tracks and interpolate without decoding JSON in the animation loop.
export function layerTracks(visible: Layer[]) {
  const tracks = new Map<string, Keyframe[]>()
  for (const row of visible) {
    const keys = parseMotion(row.motion)
    if (keys.length) tracks.set(row.id, keys)
  }
  return tracks
}
export function makeClip(scene: Scene, page: string, frameId: string, images: Images): Clip {
  const sheet = scene.pages.find((s) => s.id === page)!
  const rows = scene.layers.filter((l) => l.page === page)
  const frame = rows.find((l) => l.id === frameId && l.kind === 'frame' && !l.hidden && !l.parent)
  const roots = frame ? [frame] : children(rows).filter((l) => !l.hidden)
  const visible = paintOrder(frame ? rows.filter((l) => l.parent || l.id === frameId) : rows)
  const tracks = layerTracks(visible)
  // Frame exports keep the original artboard size. Page exports also include
  // space for moving top-level objects outside their resting bounds.
  const extents = roots.flatMap((l) => {
    const keys = tracks.get(l.id)
    if (!keys) return [l]
    const c = center(l)
    const rotates = keys.some((k) => k.angle !== 0) || l.angle !== 0
    const diagonal = Math.hypot(l.w, l.h)
    return [
      l,
      ...keys.map((k) => {
        const w = ((rotates ? diagonal : l.w) * k.scale) / 100
        const h = ((rotates ? diagonal : l.h) * k.scale) / 100
        return { x: c.x + k.x - w / 2, y: c.y + k.y - h / 2, w, h }
      }),
    ]
  })
  return {
    layers: scene.layers,
    roots,
    visible,
    tracks,
    images,
    background: sheet.background || '#ffffff',
    duration: sheet.motionMs ?? 2000,
    box: frame ? { x: frame.x, y: frame.y, w: frame.w, h: frame.h } : bounds(extents),
    title: frame?.name ?? sheet.name,
  }
}
export function transformLayer(
  surface: CanvasRenderingContext2D,
  l: Layer,
  keys: Keyframe[] | undefined,
  at: number,
) {
  if (!keys) return
  const key = sample(keys, at)
  const c = center(l)
  surface.globalAlpha *= key.opacity / 100
  surface.translate(c.x + key.x, c.y + key.y)
  surface.rotate((key.angle * Math.PI) / 180)
  surface.scale(key.scale / 100, key.scale / 100)
  surface.translate(-c.x, -c.y)
}
export function renderTime(ctx: CanvasRenderingContext2D, clip: Clip, at: number) {
  const { width, height } = ctx.canvas
  const { box } = clip
  ctx.save()
  ctx.fillStyle = clip.background
  ctx.fillRect(0, 0, width, height)
  ctx.scale(width / box.w, height / box.h)
  ctx.translate(-box.x, -box.y)
  paint(ctx, clip.layers, clip.roots, clip.images, undefined, (surface, l) => {
    transformLayer(surface, l, clip.tracks.get(l.id), at)
  })
  ctx.restore()
}
