import geometryUrl from './generated/geometry.wasm?url'

export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
type Snap = { dx: number; dy: number; guideX?: number; guideY?: number }

// The editor can paint and accept input before the WebAssembly request finishes.
// Keep the fallback in sync with crates/design-engine/src/lib.rs.
function rotate(x: number, y: number, angle: number): Point {
  switch (((angle % 360) + 360) % 360) {
    case 0:
      return { x, y }
    case 90:
      return { x: -y, y: x }
    case 180:
      return { x: -x, y: -y }
    case 270:
      return { x: y, y: -x }
  }
  const radians = (angle * Math.PI) / 180
  const sin = Math.sin(radians)
  const cos = Math.cos(radians)
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

function overlap(a: number, w: number, b: number, size: number) {
  return Math.min(a, a + w) <= Math.max(b, b + size) && Math.min(b, b + size) <= Math.max(a, a + w)
}

const fallback = {
  ls_hit(
    x: number,
    y: number,
    w: number,
    h: number,
    kind: number,
    angle: number,
    px: number,
    py: number,
    tolerance: number,
  ) {
    const rx = w / 2,
      ry = h / 2
    const p = rotate(px - x - rx, py - y - ry, -angle)
    const t = Math.max(0, tolerance) + 1e-9
    if (kind === 1) return Number((p.x / (rx + t)) ** 2 + (p.y / (ry + t)) ** 2 <= 1)
    if (kind === 2 || kind === 3) {
      const endY = kind === 3 ? -ry : ry
      const length = rx * rx + ry * ry
      const u = length ? Math.max(-1, Math.min(1, (p.x * rx + p.y * endY) / length)) : 0
      return Number((p.x - rx * u) ** 2 + (p.y - endY * u) ** 2 <= t * t)
    }
    return Number(Math.abs(p.x) <= rx + t && Math.abs(p.y) <= ry + t)
  },
  ls_intersects(
    x: number,
    y: number,
    w: number,
    h: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ) {
    return Number(overlap(x, w, bx, bw) && overlap(y, h, by, bh))
  },
  ls_resize(
    x: number,
    y: number,
    w: number,
    h: number,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
    angle: number,
    ratio: number,
    component: number,
  ) {
    const d = rotate(dx, dy, -angle)
    let width = w + sx * d.x,
      height = h + sy * d.y
    if (ratio && w > 0 && h > 0) {
      const scale = !sx ? height / h : !sy ? width / w : (width * w + height * h) / (w * w + h * h)
      const k = Math.max(scale, 1 / Math.min(w, h))
      width = w * k
      height = h * k
    } else {
      if (sx) width = Math.max(1, width)
      if (sy) height = Math.max(1, height)
    }
    const dw = (width - w) / 2,
      dh = (height - h) / 2
    const shift = rotate(sx * dw, sy * dh, angle)
    return [x + shift.x - dw, y + shift.y - dh, width, height][component]
  },
  ls_snap(start: number, size: number, target: number, span: number, tolerance: number, guide: number) {
    let distance = Infinity,
      result = NaN
    for (const position of [target + span / 2, target, target + span]) {
      for (const edge of [start + size / 2, start, start + size]) {
        const delta = position - edge
        if (Math.abs(delta) <= tolerance && Math.abs(delta) < distance) {
          result = guide ? position : delta
          distance = Math.abs(delta)
        }
      }
    }
    return result
  },
  ls_align(start: number, size: number, child: number, padding: number, align: number) {
    if (align === 1) return start + (size - child) / 2
    if (align === 2) return start + size - padding - child
    return start + padding
  },
}

let engine = fallback
let loading: Promise<void> | undefined

async function load() {
  if (typeof WebAssembly === 'undefined') return
  const response = await fetch(geometryUrl)
  if (!response.ok) return
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  if (Object.keys(fallback).every((key) => typeof instance.exports[key] === 'function')) {
    engine = instance.exports as typeof fallback
  }
}

export function initEngine(): Promise<void> {
  // Some WebViews and restrictive content policies disable WebAssembly.
  return (loading ??= load().catch(() => undefined))
}

export function hit(
  box: Box & { skewX?: number; skewY?: number },
  kind: string,
  angle: number,
  point: Point,
  tolerance: number,
  flip = false,
) {
  const shape = kind === 'ellipse' ? 1 : kind === 'line' || kind === 'arrow' ? (flip ? 3 : 2) : 0
  if (box.skewX || box.skewY) {
    const cx = box.x + box.w / 2,
      cy = box.y + box.h / 2
    const { x, y } = rotate(point.x - cx, point.y - cy, -angle)
    const kx = Math.tan(((box.skewX || 0) * Math.PI) / 180),
      ky = Math.tan(((box.skewY || 0) * Math.PI) / 180),
      det = 1 - kx * ky
    if (Math.abs(det) < 0.001) return false
    point = { x: cx + (x - kx * y) / det, y: cy + (y - ky * x) / det }
    angle = 0
  }
  return !!engine.ls_hit(box.x, box.y, box.w, box.h, shape, angle, point.x, point.y, tolerance)
}

export function intersects(a: Box, b: Box) {
  return !!engine.ls_intersects(a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h)
}

export function resize(box: Box, handle: string, delta: Point, angle: number, keepRatio: boolean): Box {
  const sx = handle.endsWith('e') ? 1 : handle.endsWith('w') ? -1 : 0
  const sy = handle.startsWith('s') ? 1 : handle.startsWith('n') ? -1 : 0
  const { x, y, w, h } = box
  if (!sx && !sy) return { x, y, w, h }
  const value = (component: number) =>
    engine.ls_resize(x, y, w, h, sx, sy, delta.x, delta.y, angle, Number(keepRatio), component)
  return { x: value(0), y: value(1), w: value(2), h: value(3) }
}

export function snap(box: Box, others: Box[], tolerance: number): Snap {
  const result: Snap = { dx: 0, dy: 0 }
  let horizontal: Box | undefined, vertical: Box | undefined
  for (const other of others) {
    const dx = engine.ls_snap(box.x, box.w, other.x, other.w, tolerance, 0)
    const dy = engine.ls_snap(box.y, box.h, other.y, other.h, tolerance, 0)
    if (Number.isFinite(dx) && (!horizontal || Math.abs(dx) < Math.abs(result.dx))) {
      result.dx = dx
      horizontal = other
    }
    if (Number.isFinite(dy) && (!vertical || Math.abs(dy) < Math.abs(result.dy))) {
      result.dy = dy
      vertical = other
    }
  }
  if (horizontal) result.guideX = engine.ls_snap(box.x, box.w, horizontal.x, horizontal.w, tolerance, 1)
  if (vertical) result.guideY = engine.ls_snap(box.y, box.h, vertical.y, vertical.h, tolerance, 1)
  return result
}

export function layout(
  container: Box,
  children: Box[],
  axis: 'row' | 'column',
  padding: number,
  gap: number,
  align: 'start' | 'center' | 'end',
): Point[] {
  const alignment = { start: 0, center: 1, end: 2 }[align]
  const { x, y, w, h } = container
  let cursor = (axis === 'row' ? x : y) + padding
  return children.map((child) => {
    const position = cursor
    if (axis === 'row') {
      cursor += child.w + gap
      return { x: position, y: engine.ls_align(y, h, child.h, padding, alignment) }
    }
    cursor += child.h + gap
    return { x: engine.ls_align(x, w, child.w, padding, alignment), y: position }
  })
}
