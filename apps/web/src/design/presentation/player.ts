import type { Device, Layer } from '../types'
import { fit } from '../render'
import { branch, paintOrder } from '../scene'
import { layerTracks } from '../plugins/motion/timeline'

export const presets: Record<Device, { label: string; w: number; h: number }> = {
  none: { label: 'No frame', w: 0, h: 0 },
  phone: { label: 'Phone', w: 390, h: 844 },
  tablet: { label: 'Tablet', w: 820, h: 1180 },
  laptop: { label: 'Laptop', w: 1440, h: 900 },
  browser: { label: 'Browser', w: 1280, h: 800 },
}
export type Zoom = 'fit' | 'width' | 'actual'

export function layout(frame: Layer, width: number, height: number, mode: Zoom, margin: number) {
  const zoom =
    mode === 'actual'
      ? 1
      : mode === 'width'
        ? width / frame.w
        : fit(frame, width, height, margin, margin ? 2 : 12).zoom
  const w = Math.max(width, Math.ceil(frame.w * zoom)),
    h = Math.max(height, Math.ceil(frame.h * zoom))
  return {
    zoom,
    w,
    h,
    x: (w - frame.w * zoom) / 2 - frame.x * zoom,
    y: (h - frame.h * zoom) / 2 - frame.y * zoom,
  }
}

export type Screen = ReturnType<typeof screen>
export function screen(frame: Layer, layers: Layer[], frames: Layer[]) {
  const visible = paintOrder([frame, ...branch(layers, frame.id)])
  const tracks = layerTracks(visible)
  const actions = visible.filter(
    (l) =>
      l.interaction === 'back' ||
      l.interaction === 'close' ||
      (!!l.link && frames.some((f) => l.link === f.id && f.id !== frame.id)),
  )
  const targets = actions.filter((l) => l.trigger !== 'delay').reverse()
  const timer = actions
    .filter((l) => l.trigger === 'delay')
    .sort((a, b) => (a.delayMs ?? 1000) - (b.delayMs ?? 1000))[0]
  return { frame, tracks, targets, timer }
}

type Position = { frame: string; overlay?: string }
type Previous = { previous: Position[]; automatic: string[]; paused: boolean }
export type Navigation = Position & Previous & { turn: number }
export function begin(frame: string): Navigation {
  return { frame, previous: [], automatic: [], paused: false, turn: 0 }
}
export type Action = Pick<
  Layer,
  'link' | 'interaction' | 'trigger' | 'id' | 'transition' | 'transitionMs'
>

export function next(current: Navigation, action: Action, frames: Layer[]): Navigation {
  const delayed = action.trigger === 'delay'
  if (delayed && (current.automatic.includes(action.id) || current.automatic.length >= 16)) {
    return { ...current, paused: true }
  }
  const base: Previous = {
    previous: current.previous,
    automatic: delayed ? [...current.automatic, action.id] : [],
    paused: false,
  }
  const turn = current.turn + 1
  if (action.interaction === 'close' || (action.interaction === 'back' && current.overlay)) {
    return current.overlay ? { ...base, frame: current.frame, turn } : current
  }
  if (action.interaction === 'back') {
    const valid = base.previous.filter((p) => frames.some((f) => f.id === p.frame))
    const previous = valid.pop()
    return previous ? { ...base, ...previous, previous: valid, turn } : current
  }
  if (!frames.some((f) => f.id === action.link)) return current
  if (action.interaction === 'overlay') {
    if (action.link === current.frame) return current
    return { ...base, frame: current.frame, overlay: action.link, turn }
  }
  if (action.link === current.frame && !current.overlay) return current
  if (action.link !== current.frame) {
    base.previous = [...base.previous.slice(-99), { frame: current.frame }]
  }
  return { ...base, frame: action.link, turn }
}
