import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { branch, inside, paintOrder } from './scene'
import { hit } from './engine'
import { fit, paint, world, type Images } from './render'
import type { Layer } from './types'

export function Present({
  layers,
  frames,
  images,
  start,
  close,
}: {
  layers: Layer[]
  frames: Layer[]
  images: Images
  start: string
  close: () => void
}) {
  const [at, jump] = useState(
    Math.max(
      0,
      frames.findIndex((f) => f.id === start),
    ),
  )
  const frame = frames[at] ?? frames[0]
  const canvas = useRef<HTMLCanvasElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    if (!frame) {
      close()
      return
    }
    const c = canvas.current!
    const items = paintOrder([frame, ...branch(layers, frame.id)])
      .reverse()
      .filter((l) => l.link)
    function transform() {
      return fit(frame, c.clientWidth, c.clientHeight, 24, 2)
    }
    function draw() {
      const d = Math.min(devicePixelRatio, 2)
      c.width = c.clientWidth * d
      c.height = c.clientHeight * d
      const ctx = c.getContext('2d')!
      const v = transform()
      ctx.setTransform(v.zoom * d, 0, 0, v.zoom * d, v.x * d, v.y * d)
      ctx.beginPath()
      ctx.rect(frame.x, frame.y, frame.w, frame.h)
      ctx.clip()
      paint(ctx, layers, [frame], images)
    }
    const target = (e: MouseEvent) => {
      const p = world(transform(), { x: e.offsetX, y: e.offsetY })
      if (!inside(frame, p)) return -1
      const link = items.find((l) => hit(l, l.kind, l.angle, p, 3, l.flip))?.link
      return frames.findIndex((f) => f.id === link)
    }
    c.onmousemove = (e) => {
      c.style.cursor = target(e) >= 0 ? 'pointer' : 'default'
    }
    c.onclick = (e) => {
      const i = target(e)
      if (i >= 0) jump(i)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(c)
    draw()
    return () => observer.disconnect()
  }, [frame, layers, frames, images, close])
  return (
    <dialog
      className="ds-present"
      ref={dialog}
      aria-label="Prototype preview"
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') jump(Math.max(0, at - 1))
        if (e.key === 'ArrowRight') jump(Math.min(at + 1, frames.length - 1))
      }}
    >
      <div>
        <strong>{frame?.name}</strong>
        <button
          className="icon-btn"
          aria-label="Previous frame"
          disabled={at === 0}
          onClick={() => jump(at - 1)}
        >
          <ChevronLeft />
        </button>
        {at + 1} / {frames.length}
        <button
          className="icon-btn"
          aria-label="Next frame"
          disabled={at >= frames.length - 1}
          onClick={() => jump(at + 1)}
        >
          <ChevronRight />
        </button>
        <button className="icon-btn" aria-label="Close preview" onClick={close}>
          <X />
        </button>
      </div>
      <canvas ref={canvas} aria-label="Interactive frame" />
    </dialog>
  )
}
