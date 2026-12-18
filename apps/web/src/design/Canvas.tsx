import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type PointerEvent,
  type RefObject,
} from 'react'
import { hit, intersects, resize, snap, type Point, type Box } from './engine'
import { FlowLinks } from './FlowLinks'
import {
  ancestors,
  bounds,
  branch,
  center,
  children,
  clamp,
  frameAt,
  inside,
  layer,
  locked,
  move,
  paintOrder,
  resizeTo,
  roots,
} from './scene'
import { canvasPoint, fit, fontFamily, paint, world, zoomAt, type Images } from './render'
import type { Layer, Scene, View, Tool, Apply } from './types'
import type { Pointer } from './useDocument'

type Move = {
  mode: 'move' | 'size' | 'pan' | 'draw' | 'marquee'
  origin: Point
  view: View
  box: Box
  ids: string[]
  handle: string
  draft?: Layer
}
export interface BoardHandle {
  focus: (ids: string[]) => void
  zoom: (factor: number) => void
  center: () => Point
  rename: (l: Layer) => void
}
interface Props {
  proto: boolean
  scene: Scene
  page: string
  ids: string[]
  tool: Tool
  images: Images
  loaded: number
  peers: Pointer[]
  cursor: RefObject<Point | undefined>
  grid: boolean
  hand: boolean
  ref: Ref<BoardHandle>
  apply: Apply
  select: (ids: string[]) => void
  setTool: (tool: Tool) => void
  onZoom: (v: number) => void
  insert: (file: File, p: Point) => void
  comment: (p: Point, id?: string) => void
  menu: (p: Point) => void
}
const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
function positions(b: Box) {
  return [
    [0, 0],
    [0.5, 0],
    [1, 0],
    [1, 0.5],
    [1, 1],
    [0.5, 1],
    [0, 1],
    [0, 0.5],
  ].map(([x, y]) => ({ x: b.x + x * b.w, y: b.y + y * b.h }))
}
function dragBox(a: Point, p: Point, square = false) {
  const w = Math.abs(p.x - a.x),
    h = Math.abs(p.y - a.y)
  const width = Math.max(1, square ? Math.max(h, w) : w),
    height = Math.max(1, square ? Math.max(h, w) : h)
  return { x: a.x - (a.x > p.x ? width : 0), y: a.y - (a.y > p.y ? height : 0), w: width, h: height }
}
function single(items: Layer[]) {
  return items.length === 1 ? items[0] : undefined
}
function selectBox(items: Layer[]) {
  const one = single(items)
  return one ?? bounds(items)
}
function unrotate(p: Point, l: Layer | undefined, reverse = false) {
  if (!l?.angle) return p
  const radians = ((reverse ? 1 : -1) * l.angle * Math.PI) / 180,
    c = center(l),
    x = p.x - c.x,
    y = p.y - c.y
  return {
    x: c.x + x * Math.cos(radians) - y * Math.sin(radians),
    y: c.y + x * Math.sin(radians) + y * Math.cos(radians),
  }
}
function outline(
  ctx: CanvasRenderingContext2D,
  b: Box,
  zoom: number,
  color: string,
  angle = 0,
  active = false,
) {
  const c = center(b)
  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate((angle * Math.PI) / 180)
  ctx.translate(-c.x, -c.y)
  ctx.lineWidth = 1.4 / zoom
  ctx.strokeStyle = color
  ctx.strokeRect(b.x, b.y, b.w, b.h)
  if (active) {
    ctx.fillStyle = '#fff'
    for (const p of positions(b)) {
      const d = 7 / zoom
      ctx.fillRect(p.x - d / 2, p.y - d / 2, d, d)
      ctx.strokeRect(p.x - d / 2, p.y - d / 2, d, d)
    }
  }
  ctx.restore()
}

export default function Canvas({
  proto,
  scene,
  page,
  ids,
  apply,
  select,
  tool,
  setTool,
  onZoom,
  images,
  loaded,
  grid,
  hand,
  insert,
  comment,
  peers,
  cursor,
  menu,
  ref,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, measure] = useState({ w: 1, h: 1 })
  const [view, set] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const drag = useRef<Move | null>(null)
  const [ghost, preview] = useState<Layer[]>()
  const [marquee, mark] = useState<Box>()
  const [guides, guide] = useState<{ guideX?: number; guideY?: number }>({})
  const [hover, over] = useState('')
  const [handle, near] = useState('')
  const [typing, type] = useState<Layer>()
  const [panning, pan] = useState(false)
  const initial = useRef('')
  const rows = scene.layers.filter((l) => l.page === page)
  const visible = paintOrder(rows)
  const selected = roots(rows, ids)
  const isSelected = (l: Layer) => ids.includes(l.id)
  const point = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const screenCenter = { x: size.w / 2, y: size.h / 2 }
  const frameView = useCallback(
    (objects: Layer[]) => {
      return objects.length
        ? fit(bounds(objects), size.w, size.h, Math.min(74, size.w * 0.12, size.h * 0.14), 1.5)
        : { x: size.w / 2, y: size.h / 2, zoom: 1 }
    },
    [size.w, size.h],
  )
  useImperativeHandle(ref, () => ({
    focus(keys) {
      const objects = keys.length ? rows.filter((l) => keys.includes(l.id)) : visible
      set(frameView(objects))
    },
    center: () => world(view, screenCenter),
    zoom: (factor) => set((v) => zoomAt(v, screenCenter, factor || 1 / v.zoom)),
    rename: (l) => type(l),
  }))
  useLayoutEffect(() => {
    const c = canvas.current!
    const observe = new ResizeObserver(() => {
      const { width, height } = c.getBoundingClientRect()
      if (width && height) measure({ w: width, h: height })
    })
    observe.observe(c)
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const p = point(e)
      if (e.ctrlKey || e.metaKey || e.altKey)
        set((v) => zoomAt(v, p, Math.exp(-clamp(e.deltaY, -200, 200) * 0.005)))
      else
        set((v) => ({
          ...v,
          x: v.x - (e.shiftKey ? e.deltaY : e.deltaX),
          y: v.y - (e.shiftKey ? 0 : e.deltaY),
        }))
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observe.disconnect()
      c.removeEventListener('wheel', wheel)
    }
  }, [])
  useLayoutEffect(() => {
    const viewport = page + '-' + size.w + '-' + size.h
    if (initial.current === viewport || size.w < 2) return
    initial.current = viewport
    set(frameView(visible))
  }, [page, size.w, size.h, frameView, visible])
  useEffect(() => onZoom(view.zoom), [onZoom, view.zoom])
  useLayoutEffect(() => {
    const c = canvas.current!,
      ctx = c.getContext('2d')!
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5)
    const w = Math.round(size.w * ratio),
      h = Math.round(size.h * ratio)
    if (c.width !== w) c.width = w
    if (c.height !== h) c.height = h
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.fillStyle = scene.pages.find((p) => p.id === page)?.background || '#f1f2f5'
    ctx.fillRect(0, 0, size.w, size.h)
    const z = view.zoom,
      accent = '#5d52e9'
    if (grid && z >= 0.12) {
      let step = 8 * z
      while (step < 11) step *= 2
      ctx.fillStyle = '#65719344'
      for (let x = view.x % step; x < size.w; x += step)
        for (let y = view.y % step; y < size.h; y += step) ctx.fillRect(x, y, 1.25, 1.25)
    }
    ctx.translate(view.x, view.y)
    ctx.scale(z, z)
    const all = ghost ?? scene.layers
    const objects = all.filter((l) => l.page === page)
    const top = children(objects)
    for (const l of top) {
      if (l.kind !== 'frame' || l.hidden) continue
      ctx.font = '530 ' + 12 / z + 'px Inter Variable, sans-serif'
      ctx.fillStyle = isSelected(l) ? accent : '#697186'
      ctx.fillText(l.name, l.x, l.y - 8 / z)
    }
    paint(ctx, all, top, images, typing?.id)
    const hot = objects.find((l) => l.id === hover)
    if (hot && !drag.current && !isSelected(hot) && tool === 'select')
      outline(ctx, hot, z, accent, hot.angle)
    const picked = roots(objects, ids).filter((l) => !l.hidden)
    for (const l of picked)
      outline(
        ctx,
        l,
        z,
        l.component || l.source ? '#993cea' : accent,
        l.angle,
        picked.length === 1 && !locked(objects, l),
      )
    if (picked.length > 1)
      outline(ctx, bounds(picked), z, accent, 0, !picked.some((l) => locked(objects, l)))
    if (marquee) {
      ctx.fillStyle = '#675cf11c'
      ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h)
      outline(ctx, marquee, z, accent)
    }
    ctx.strokeStyle = '#ef4772'
    ctx.lineWidth = 1 / z
    ctx.beginPath()
    const a = world(view, { x: 0, y: 0 }),
      b = world(view, { x: size.w, y: size.h })
    if (guides.guideX !== undefined) {
      ctx.moveTo(guides.guideX, a.y)
      ctx.lineTo(guides.guideX, b.y)
    }
    if (guides.guideY !== undefined) {
      ctx.moveTo(a.x, guides.guideY)
      ctx.lineTo(b.x, guides.guideY)
    }
    ctx.stroke()
    // Image decode completion repaints missing bitmap fills.
    void loaded
  })
  function hitLayer(p: Point, deep = false) {
    for (const l of visible.toReversed()) {
      if (locked(rows, l)) continue
      const parents = ancestors(rows, l)
      if (parents.some((a) => a.clip && !inside(a, p))) continue
      const label =
        l.kind === 'frame' &&
        !l.parent &&
        p.y < l.y &&
        p.y >= l.y - 23 / view.zoom &&
        p.x >= l.x &&
        p.x < l.x + Math.max(38, l.name.length * 7) / view.zoom
      if (
        !label &&
        !hit(l, l.kind, l.angle, p, Math.max(3 / view.zoom, l.stroke ? l.weight / 2 : 0), l.flip)
      )
        continue
      if (!deep) {
        const group = parents
          .reverse()
          .find(
            (a) =>
              a.kind === 'group' &&
              !isSelected(l) &&
              !ids.some((id) => branch(rows, a.id).some((n) => n.id === id)),
          )
        if (group) return group
      }
      return l
    }
  }
  function atHandle(p: Point) {
    const l = single(selected)
    if (!selected.length || selected.some((item) => locked(rows, item) || item.hidden)) return ''
    const q = unrotate(p, l)
    let best = '',
      dist = 7 / view.zoom
    positions(selectBox(selected)).forEach((v, i) => {
      const d = Math.hypot(q.x - v.x, q.y - v.y)
      if (d < dist) {
        dist = d
        best = handles[i]
      }
    })
    return best
  }
  function begin(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button === 2 || drag.current) return
    const c = e.currentTarget
    c.focus()
    const p = world(view, point(e))
    const handle = atHandle(p)
    const start = (mode: Move['mode'], keys = ids, draft?: Layer) => {
      c.setPointerCapture(e.pointerId)
      drag.current = {
        mode,
        view,
        origin: p,
        box: selectBox(roots(rows, keys)),
        ids: keys,
        handle,
        draft,
      }
    }
    if (e.button === 1 || hand || tool === 'hand') {
      start('pan')
      pan(true)
      return
    }
    if (tool === 'comment') {
      comment(p)
      return
    }
    if (tool !== 'select') {
      const frame = frameAt(rows, p)
      const draft = layer(
        tool,
        page,
        { x: Math.round(p.x), y: Math.round(p.y), w: 1, h: 1 },
        {
          name:
            tool === 'text'
              ? 'Text'
              : (tool === 'rect' ? 'Rectangle' : tool[0].toUpperCase() + tool.slice(1)) +
                ' ' +
                (rows.filter((l) => l.kind === tool).length + 1),
          parent: tool === 'frame' && !e.altKey ? '' : (frame?.id ?? ''),
          order: scene.layers.length,
        },
      )
      start('draw', [], draft)
      select([])
      return
    }
    if (handle) {
      start('size')
      return
    }
    const target = hitLayer(p, e.ctrlKey || e.metaKey)
    if (!target) {
      start('marquee', e.shiftKey ? ids : [])
      if (!e.shiftKey) select([])
      return
    }
    const keys = e.shiftKey
      ? ids.includes(target.id)
        ? ids.filter((k) => k !== target.id)
        : [...ids, target.id]
      : ids.includes(target.id)
        ? ids
        : [target.id]
    select(keys)
    if (keys.includes(target.id)) start('move', keys)
  }
  function update(e: PointerEvent<HTMLCanvasElement>, end = false) {
    const p = world(view, point(e))
    cursor.current = p
    const d = drag.current
    if (!d) {
      if (!end) {
        near(atHandle(p))
        over(hitLayer(p)?.id ?? '')
      }
      return
    }
    const delta = { x: p.x - d.origin.x, y: p.y - d.origin.y }
    const distance = Math.hypot(delta.x, delta.y) * view.zoom
    if (d.mode === 'pan') {
      const q = world(d.view, point(e))
      set({
        ...d.view,
        x: d.view.x + (q.x - d.origin.x) * view.zoom,
        y: d.view.y + (q.y - d.origin.y) * view.zoom,
      })
      return
    }
    if (d.mode === 'marquee') {
      const box = dragBox(d.origin, p)
      if (!end) mark(box)
      if (distance > 3) {
        const frameIds = visible
          .filter(
            (l) => l.kind === 'frame' && inside(box, l) && inside(box, { x: l.x + l.w, y: l.y + l.h }),
          )
          .map((l) => l.id)
        const matches = visible.filter(
          (l) =>
            !locked(rows, l) &&
            !ancestors(rows, l).some((a) => frameIds.includes(a.id) || a.kind === 'group') &&
            (l.kind === 'frame' ? frameIds.includes(l.id) : intersects(bounds([l]), box)),
        )
        select([...new Set([...d.ids, ...matches.map((l) => l.id)])])
      }
      return
    }
    if (d.mode === 'draw' && d.draft) {
      const l = d.draft
      const b = dragBox(d.origin, p, e.shiftKey)
      if (distance < 4) {
        Object.assign(
          b,
          l.kind === 'frame'
            ? { w: 390, h: 844 }
            : l.kind === 'text'
              ? { w: 200, h: 30 }
              : ['line', 'arrow'].includes(l.kind)
                ? { w: 150, h: 1 }
                : { w: 112, h: 112 },
        )
      }
      const fresh = { ...l, ...b, flip: delta.x < 0 !== delta.y < 0 }
      if (l.kind === 'text') {
        fresh.h = Math.max(30, b.h)
        fresh.w = Math.max(54, b.w)
      }
      if (end) {
        apply((s) => s.layers.push(fresh), [fresh.id])
        setTool('select')
        if (fresh.kind === 'text') type(fresh)
      } else preview([...scene.layers, fresh])
      return
    }
    if (distance < 2) return
    const picked = roots(rows, d.ids).filter((l) => !locked(rows, l))
    if (!picked.length) return
    const next = structuredClone(scene.layers)
    if (d.mode === 'size') {
      const row = next.find((l) => l.id === picked[0].id)!
      const box = resize(d.box, d.handle, delta, picked.length === 1 ? row.angle : 0, e.shiftKey)
      if (picked.length === 1) resizeTo(next, row, box)
      else
        for (const item of picked) {
          const scaled = next.find((l) => l.id === item.id)!
          resizeTo(next, scaled, {
            x: box.x + ((item.x - d.box.x) * box.w) / d.box.w,
            y: box.y + ((item.y - d.box.y) * box.h) / d.box.h,
            w: Math.max(1, (item.w * box.w) / d.box.w),
            h: Math.max(1, (item.h * box.h) / d.box.h),
          })
        }
    } else {
      const skip = picked.flatMap((l) => [l.id, ...branch(rows, l.id).map((v) => v.id)])
      if (e.shiftKey) {
        if (Math.abs(delta.x) > Math.abs(delta.y)) delta.y = 0
        else delta.x = 0
      }
      const proposed = { ...d.box, x: d.box.x + delta.x, y: d.box.y + delta.y }
      const opts = e.altKey
        ? { dx: 0, dy: 0 }
        : snap(
            proposed,
            visible.filter((l) => !skip.includes(l.id)),
            5 / view.zoom,
          )
      guide(opts)
      for (const l of picked) {
        const item = next.find((a) => a.id === l.id)!
        move(next, item, Math.round(l.x + delta.x + opts.dx), Math.round(l.y + delta.y + opts.dy))
        if (end && item.kind !== 'frame' && !rows.find((r) => r.id === l.parent && r.kind === 'group')) {
          const parent = frameAt(rows, center(item), skip)
          if (item.parent !== (parent?.id ?? '')) {
            item.parent = parent?.id ?? ''
            item.order = next.length
          }
        }
      }
    }
    if (end)
      apply((s) => {
        s.layers = next
      })
    else preview(next)
  }
  function cancel() {
    drag.current = null
    preview(undefined)
    mark(undefined)
    guide({})
    pan(false)
    near('')
  }
  const editing = typing && rows.find((l) => l.id === typing.id)
  const selectedBox = selectBox(selected)
  const cursorName = panning
    ? 'grabbing'
    : hand || tool === 'hand'
      ? 'grab'
      : tool === 'text'
        ? 'text'
        : tool !== 'select'
          ? 'crosshair'
          : handle
            ? handle + '-resize'
            : hover
              ? 'move'
              : 'default'
  return (
    <div className="ds-surface">
      <canvas
        aria-label="Design canvas"
        tabIndex={0}
        ref={canvas}
        style={{ cursor: cursorName }}
        onPointerDown={begin}
        onPointerMove={(e) => update(e)}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            update(e, true)
            cancel()
          }
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerLeave={() => over('')}
        onDoubleClick={(e) => {
          const l = hitLayer(world(view, point(e)), true)
          if (!l) return
          select([l.id])
          if (l.kind === 'text' && !l.source) type(l)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          const l = hitLayer(world(view, point(e)))
          if (l && !isSelected(l)) select([l.id])
          menu({ x: e.clientX, y: e.clientY })
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files[0]
          if (file) insert(file, world(view, point(e)))
        }}
      />
      {proto && !ghost && !editing && tool === 'select' && (
        <FlowLinks
          {...{ rows, selected, visible, view, apply }}
          start={scene.pages.find((p) => p.id === page)?.startFrame}
        />
      )}
      {selected.length > 0 && !ghost && !editing && (
        <div
          className="ds-measure"
          style={{
            left: canvasPoint(view, center(selectedBox)).x,
            top: canvasPoint(view, selectedBox).y + selectedBox.h * view.zoom + 10,
          }}
        >
          {Math.round(selectedBox.w)} × {Math.round(selectedBox.h)}
        </div>
      )}
      {editing && (
        <textarea
          className="ds-typing"
          autoFocus
          key={editing.id}
          aria-label="Edit text"
          defaultValue={editing.text}
          maxLength={12000}
          onFocus={(e) => e.currentTarget.select()}
          style={{
            left: canvasPoint(view, editing).x,
            top: canvasPoint(view, editing).y,
            width: editing.w,
            height: editing.h,
            transform: 'scale(' + view.zoom + ') rotate(' + editing.angle + 'deg)',
            fontFamily: fontFamily(editing.font),
            fontSize: editing.size,
            fontWeight: editing.bold,
            textAlign: editing.align,
            color: editing.fill,
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              type(undefined)
            }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const text = e.currentTarget.value
            const h = Math.max(editing.h, e.currentTarget.scrollHeight)
            if (text !== editing.text)
              apply((s) => {
                const item = s.layers.find((l) => l.id === editing.id)
                if (item) {
                  item.text = text
                  item.h = h
                  if (item.name === 'Text' || item.name === editing.text.slice(0, 55))
                    item.name = text.slice(0, 55) || 'Text'
                }
              })
            type(undefined)
          }}
        />
      )}
      {scene.notes
        .filter((n) => n.page === page && !n.resolved)
        .map((note, i) => {
          const p = canvasPoint(view, note)
          return (
            <button
              className="ds-pin"
              key={note.id}
              style={{ left: p.x, top: p.y }}
              title={note.text}
              onClick={() => comment(note, note.id)}
            >
              {i + 1}
            </button>
          )
        })}
      {peers.map((peer, i) => {
        const p = canvasPoint(view, peer)
        return (
          <div
            className="ds-peer"
            key={peer.id}
            style={{ left: p.x, top: p.y, background: ['#a53986', '#2379ce', '#bd5c23'][i % 3] }}
          >
            {peer.name}
          </div>
        )
      })}
    </div>
  )
}
