import { useLayoutEffect, useRef } from 'react'
import type { Layer } from '../types'
import { bounds, roots } from '../scene'
import { paint, type Images } from '../render'

export function Preview({
  layers,
  ids,
  images = new Map(),
  all = layers,
}: {
  layers: Layer[]
  ids?: string[]
  images?: Images
  all?: Layer[]
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const output = canvas.current!
    const nodes = ids ? roots(layers, ids) : layers.filter((l) => !l.parent)
    if (!nodes.length) return
    const box = bounds(nodes)
    const scale = Math.min(900 / box.w, 850 / box.h, 5)
    output.width = Math.ceil(box.w * scale)
    output.height = Math.ceil(box.h * scale)
    output.style.width = Math.min(output.width, Math.max(168, box.w)) + 'px'
    const ctx = output.getContext('2d')!
    ctx.scale(scale, scale)
    ctx.translate(-box.x, -box.y)
    paint(ctx, all, nodes, images)
  }, [layers, images, ids, all])
  return (
    <div className="dsp-stage">
      <canvas aria-label="Plugin preview" ref={canvas} />
    </div>
  )
}
