import type { Layer, Scene } from './types'
import { paint, type Images } from './render'
import { branch, paintOrder } from './scene'

export function reference(scene: Scene, frame: Layer, images: Images) {
  const visible = paintOrder([frame, ...branch(scene.layers, frame.id)])
  if (visible.some((l) => l.image && !images.has(l.image)))
    throw Error('Wait for the frame images to finish loading.')
  const c = document.createElement('canvas')
  for (const max of [1300, 960, 720, 480, 350]) {
    const ratio = Math.min(2, max / Math.max(frame.w, frame.h))
    c.width = Math.max(1, Math.round(frame.w * ratio))
    c.height = Math.max(1, Math.round(frame.h * ratio))
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.scale(ratio, ratio)
    ctx.translate(-frame.x, -frame.y)
    paint(ctx, scene.layers, [frame], images)
    const url = c.toDataURL('image/jpeg', 0.8)
    if (url.length <= 180000) return url
  }
  throw Error('Try a smaller frame.')
}
