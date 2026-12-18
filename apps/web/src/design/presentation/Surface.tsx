import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { hit } from '../engine'
import { paint, world, type Images } from '../render'
import { center, inside } from '../scene'
import { END, transformLayer } from '../plugins/motion/timeline'
import type { Layer } from '../types'
import { layout, type Screen, type Zoom } from './player'

type Props = {
  model: Screen
  viewport: RefObject<HTMLCanvasElement | null>
  layers: Layer[]
  duration: number
  images: Images
  zoom: Zoom
  margin: number
  replay: number
  hints: boolean
  overlay?: boolean
  obstructed?: boolean
  activate: (layer: Layer) => void
}
type Region = { layer: Layer; matrix: DOMMatrix }
function highlight(ctx: CanvasRenderingContext2D, { layer: l, matrix }: Region, density: number) {
  ctx.save()
  ctx.setTransform(matrix)
  const origin = center(l)
  ctx.translate(origin.x, origin.y)
  ctx.rotate((l.angle * Math.PI) / 180)
  ctx.transform(
    1,
    Math.tan(((l.skewY ?? 0) * Math.PI) / 180),
    Math.tan(((l.skewX ?? 0) * Math.PI) / 180),
    1,
    0,
    0,
  )
  ctx.translate(-origin.x, -origin.y)
  ctx.beginPath()
  ctx.roundRect(l.x, l.y, l.w, l.h, Math.min(l.radius || 4, l.w / 2, l.h / 2))
  ctx.fillStyle = 'rgba(57,152,255,.23)'
  ctx.strokeStyle = '#59a8ff'
  ctx.lineWidth = (2 * density) / Math.max(0.005, Math.hypot(matrix.a, matrix.b))
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function Surface({
  model,
  viewport,
  layers,
  images,
  duration,
  zoom,
  margin,
  replay,
  hints,
  overlay,
  obstructed,
  activate,
}: Props) {
  const { frame, tracks, targets } = model
  const clock = useRef({ id: '', replay: 0, began: 0 })
  const pan = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLDivElement>(null)
  const [focused, focus] = useState('')
  const [flash, signal] = useState(false)
  const count = images.size
  const trigger = useEffectEvent((layer?: Layer) => {
    if (layer) activate(layer)
    else signal(true)
  })
  useLayoutEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => signal(false), 700)
    return () => clearTimeout(timer)
  }, [flash])
  useLayoutEffect(() => {
    const c = viewport.current!,
      parent = pan.current!,
      box = spacer.current!
    if (clock.current.id !== frame.id || clock.current.replay !== replay) {
      const reduce =
        matchMedia('(prefers-reduced-motion: reduce)').matches && clock.current.replay === replay
      clock.current = { id: frame.id, replay, began: reduce ? -Infinity : performance.now() }
      parent.scrollTop = parent.scrollLeft = 0
    }
    const regions = new Map<string, Region>()
    const active = new Set(targets.map((l) => l.id))
    const byId = new Map(layers.map((l) => [l.id, l]))
    let anim = 0
    const ctx = c.getContext('2d')!
    let d = 1
    let v = { x: 0, y: 0, zoom: 1 }
    let available = layout(frame, parent.clientWidth, parent.clientHeight, zoom, margin)
    function draw() {
      cancelAnimationFrame(anim)
      if (!c.width || !c.height) return
      const progress = tracks.size
        ? Math.min(END, ((performance.now() - clock.current.began) / duration) * END)
        : END
      v = { zoom: available.zoom, x: available.x - parent.scrollLeft, y: available.y - parent.scrollTop }
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.save()
      ctx.setTransform(v.zoom * d, 0, 0, v.zoom * d, v.x * d, v.y * d)
      ctx.beginPath()
      ctx.rect(frame.x, frame.y, frame.w, frame.h)
      ctx.clip()
      regions.clear()
      paint(ctx, layers, [frame], images, undefined, (surface, l) => {
        transformLayer(surface, l, tracks.get(l.id), progress)
        if ((active.has(l.id) || l.clip) && surface.globalAlpha > 0 && l.opacity > 0)
          regions.set(l.id, { layer: l, matrix: surface.getTransform() })
      })
      if (!obstructed && (hints || flash || focused)) {
        for (const [id, region] of regions) {
          if (active.has(id) && (!focused || id === focused)) highlight(ctx, region, d)
        }
      }
      ctx.restore()
      if (progress < END) anim = requestAnimationFrame(draw)
    }
    // Keep a viewport-sized backing store even for very tall designs. Native
    // scrolling translates the drawing and its pointer coordinates together.
    function resize() {
      const w = parent.clientWidth,
        h = parent.clientHeight
      if (!w || !h) return
      d = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(w, h))
      available = layout(frame, w, h, zoom, margin)
      box.style.width = available.w + 'px'
      box.style.height = available.h + 'px'
      c.style.width = w + 'px'
      c.style.height = h + 'px'
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d)
        c.height = Math.round(h * d)
      }
      draw()
    }
    const matches = (l: Layer, e: MouseEvent, tolerance: number) => {
      const p = regions
        .get(l.id)
        ?.matrix.inverse()
        .transformPoint({ x: e.offsetX * d, y: e.offsetY * d })
      return p && hit(l, l.kind, l.angle, p, tolerance, l.flip)
    }
    const target = (e: MouseEvent) => {
      const point = world(v, { x: e.offsetX, y: e.offsetY })
      if (!inside(frame, point)) return
      return targets.find((l) => {
        if (!matches(l, e, 3)) return false
        let parent = byId.get(l.parent)
        while (parent) {
          if (parent.clip && !matches(parent, e, 0)) return false
          parent = byId.get(parent.parent)
        }
        return true
      })
    }
    let hover = ''
    c.onpointermove = (e) => {
      if (obstructed || e.pointerType === 'touch') return
      const action = target(e)
      c.style.cursor = action ? 'pointer' : 'default'
      if (action && action.trigger === 'hover' && hover !== action.id) trigger(action)
      hover = action?.id ?? ''
    }
    c.onpointerleave = () => {
      hover = ''
    }
    // A tap also activates hover-only targets on touchscreens.
    c.onclick = (e) => {
      if (!obstructed) trigger(target(e))
    }
    parent.addEventListener('scroll', draw, { passive: true })
    const observer = new ResizeObserver(resize)
    observer.observe(parent)
    resize()
    return () => {
      observer.disconnect()
      parent.removeEventListener('scroll', draw)
      cancelAnimationFrame(anim)
      c.onpointermove = null
      c.onpointerleave = null
      c.onclick = null
    }
  }, [
    frame,
    tracks,
    targets,
    layers,
    viewport,
    images,
    count,
    replay,
    duration,
    zoom,
    margin,
    hints,
    flash,
    focused,
    obstructed,
  ])

  return (
    <div
      className="dspv-pan"
      ref={pan}
      inert={!!obstructed}
      tabIndex={0}
      aria-label={overlay ? 'Overlay content' : 'Frame content'}
    >
      <div ref={spacer}>
        <canvas ref={viewport} aria-label={overlay ? 'Interactive overlay' : 'Interactive frame'} />
      </div>
      {targets.map((l) => (
        <button
          type="button"
          className="dspv-target"
          key={l.id}
          onFocus={() => focus(l.id)}
          onBlur={() => focus('')}
          onClick={() => activate(l)}
          aria-label={'Activate ' + l.name}
        />
      ))}
    </div>
  )
}
