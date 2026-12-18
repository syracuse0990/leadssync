import { useState, type PointerEvent } from 'react'
import { ancestors, bounds, center, inside, locked } from './scene'
import { canvasPoint, world } from './render'
import type { Apply, Layer, View } from './types'
import type { Point } from './engine'

type Props = {
  rows: Layer[]
  visible: Layer[]
  selected: Layer[]
  view: View
  apply: Apply
  start?: string
}
export function FlowLinks({ rows, visible, selected, view, apply, start }: Props) {
  const [drag, move] = useState<Point>()
  const item = selected.length === 1 ? selected[0] : undefined
  const canDrag = item && !locked(rows, item)
  const frames = visible.filter((l) => l.kind === 'frame' && !l.parent)
  const root = item && (ancestors(rows, item).at(-1) ?? item)
  const pin = (l: Layer, left = false) => {
    const b = bounds([l])
    const pos = canvasPoint(view, { x: left ? b.x : b.x + b.w, y: center(b).y })
    return { x: pos.x + (left ? -1 : 1) * 11, y: pos.y }
  }
  const current = item && pin(item)
  const point = (e: PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.parentElement!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const target = (p: Point) => frames.findLast((f) => f !== root && inside(f, world(view, p)))
  const hover = drag && target(drag)
  function path(a: Point, b: Point, dir = 1) {
    const delta = Math.max(34, Math.abs(b.x - a.x) * 0.43) * dir
    return (
      'M' +
      a.x +
      ',' +
      a.y +
      ' C' +
      (a.x + delta) +
      ',' +
      a.y +
      ' ' +
      (b.x - delta) +
      ',' +
      b.y +
      ' ' +
      b.x +
      ',' +
      b.y
    )
  }
  const first = frames.find((f) => f.id === start)
  return (
    <div className="ds-wires">
      <svg width="100%" height="100%" aria-hidden>
        <defs>
          <marker
            id="ds-link-end"
            viewBox="0 0 10 10"
            markerWidth="7"
            markerHeight="7"
            refX="9"
            refY="5"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10Z" fill="#2563eb" />
          </marker>
        </defs>
        {visible
          .filter((l) => l.link)
          .map((l) => {
            const dest = frames.find((f) => f.id === l.link)
            if (!dest || (l === item && drag)) return null
            const left = center(dest).x < center(l).x
            const from = pin(l, left),
              to = pin(dest, !left)
            return (
              <g key={l.id} opacity={item && l !== item && item.id !== dest.id ? 0.4 : 1}>
                <path
                  d={path(from, to, left ? -1 : 1)}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth={l === item ? 2.5 : 1.7}
                  markerEnd="url(#ds-link-end)"
                />
                <circle cx={from.x} cy={from.y} fill="#2563eb" r="3.5" />
              </g>
            )
          })}
        {current && drag && (
          <path
            d={path(current, drag)}
            fill="none"
            stroke="#2563eb"
            strokeWidth="2.5"
            markerEnd="url(#ds-link-end)"
          />
        )}
        {hover && (
          <rect
            x={canvasPoint(view, hover).x}
            y={canvasPoint(view, hover).y}
            width={hover.w * view.zoom}
            height={hover.h * view.zoom}
            fill="#2563eb12"
            stroke="#2563eb"
            strokeWidth="3"
          />
        )}
      </svg>
      {first && (
        <span
          className="ds-start-flag"
          style={{ left: canvasPoint(view, first).x - 21, top: canvasPoint(view, first).y - 24 }}
        >
          ▶
        </span>
      )}
      {canDrag && current && (
        <button
          className="ds-wire-handle"
          title="Drag to another frame"
          aria-label="Connect to frame"
          style={{ left: current.x, top: current.y }}
          onPointerDown={(e) => {
            if (e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId)
              move(point(e))
            }
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) move(point(e))
          }}
          onLostPointerCapture={() => move(undefined)}
          onPointerUp={(e) => {
            const dest = target(point(e))
            if (dest && drag)
              apply((s) => {
                const source = s.layers.find((l) => l.id === item.id)
                if (source) {
                  source.link = dest.id
                  source.interaction = source.interaction === 'overlay' ? 'overlay' : 'navigate'
                }
              })
            move(undefined)
          }}
        >
          +
        </button>
      )}
    </div>
  )
}
