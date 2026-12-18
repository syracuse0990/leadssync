import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react'
import { branch, inside, paintOrder } from './scene'
import { hit } from './engine'
import { fit, paint, world, type Images } from './render'
import type { Layer } from './types'
import { END, layerTracks, transformLayer } from './plugins/motion/timeline'

export function Present({
  layers,
  frames,
  images,
  start,
  duration = 2000,
  close,
}: {
  layers: Layer[]
  frames: Layer[]
  images: Images
  start: string
  duration?: number
  close: () => void
}) {
  const [at, jump] = useState(
    Math.max(
      0,
      frames.findIndex((f) => f.id === start),
    ),
  )
  const frame = frames[at] ?? frames[0]
  const [replay, restart] = useState(0)
  const playback = useRef({ frame: '', replay: 0, start: 0 })
  const visible = useMemo(
    () => (frame ? paintOrder([frame, ...branch(layers, frame.id)]) : []),
    [frame, layers],
  )
  const tracks = useMemo(() => layerTracks(visible), [visible])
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
    const items = visible.filter((l) => l.link).reverse()
    const inverse = new Map<string, DOMMatrix>()
    const previous = playback.current
    // A remote save or a cursor update can re-render the editor. Only a frame
    // change or an explicit replay should restart the clock.
    if (previous.frame !== frame.id || previous.replay !== replay) {
      const reduced =
        matchMedia('(prefers-reduced-motion: reduce)').matches && previous.replay === replay
      playback.current = { frame: frame.id, replay, start: reduced ? -Infinity : performance.now() }
    }
    let request = 0
    function transform() {
      return fit(frame, c.clientWidth, c.clientHeight, 24, 2)
    }
    function draw() {
      cancelAnimationFrame(request)
      const t = tracks.size
        ? Math.min(END, ((performance.now() - playback.current.start) / duration) * END)
        : END
      const d = Math.min(devicePixelRatio, 2)
      const w = Math.round(c.clientWidth * d),
        h = Math.round(c.clientHeight * d)
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      const ctx = c.getContext('2d')!
      const v = transform()
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.save()
      ctx.setTransform(v.zoom * d, 0, 0, v.zoom * d, v.x * d, v.y * d)
      ctx.beginPath()
      ctx.rect(frame.x, frame.y, frame.w, frame.h)
      ctx.clip()
      inverse.clear()
      paint(ctx, layers, [frame], images, undefined, (surface, l) => {
        transformLayer(surface, l, tracks.get(l.id), t)
        // Pointer targets move with the object, including animated ancestors.
        if (l.link && surface.globalAlpha > 0 && l.opacity > 0)
          inverse.set(l.id, surface.getTransform().inverse())
      })
      ctx.restore()
      if (t < END) request = requestAnimationFrame(draw)
    }
    const target = (e: MouseEvent) => {
      const p = world(transform(), { x: e.offsetX, y: e.offsetY })
      if (!inside(frame, p)) return -1
      const d = Math.min(devicePixelRatio, 2)
      const link = items.find((l) => {
        const mapped = inverse.get(l.id)?.transformPoint({ x: e.offsetX * d, y: e.offsetY * d })
        return mapped && hit(l, l.kind, l.angle, mapped, 3, l.flip)
      })?.link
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
    return () => {
      observer.disconnect()
      cancelAnimationFrame(request)
      c.onclick = null
      c.onmousemove = null
    }
  }, [frame, layers, frames, images, close, visible, tracks, replay, duration])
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
        {tracks.size > 0 && (
          <button
            type="button"
            className="icon-btn"
            title="Replay motion"
            aria-label="Replay motion"
            onClick={() => restart((n) => n + 1)}
          >
            <RotateCcw size={16} />
          </button>
        )}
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
