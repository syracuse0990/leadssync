import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from 'react'
import {
  ArrowLeft,
  AppWindow,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Eye,
  Expand,
  Laptop,
  Maximize,
  Minimize,
  Monitor,
  MousePointerClick,
  QrCode,
  Radio,
  RotateCcw,
  RotateCw,
  Smartphone,
  Tablet,
  TabletSmartphone,
  X,
  Zap,
} from 'lucide-react'
import { devices, type Layer, type Device } from './types'
import type { Images } from './render'
import { begin, next, presets, screen, type Action, type Zoom } from './presentation/player'
import { Surface } from './presentation/Surface'
import { animate, snapshot } from './presentation/transition'
import './presentation/player.css'

export interface PresentProps {
  layers: Layer[]
  frames: Layer[]
  images: Images
  start: string
  duration?: number
  close: () => void
  device?: Device
  onFrame?: (id: string) => void
  mirror?: boolean
  share?: (frame: string, device: Device) => void
  follow?: boolean
  live?: boolean
  toggleFollow?: () => void
  make?: () => void
}

function Control({
  label,
  hint = label,
  run,
  disabled,
  pressed,
  children,
  className = '',
}: {
  label: string
  hint?: string
  run: () => void
  disabled?: boolean
  pressed?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <button
      className={'dspv-btn ' + className}
      type="button"
      aria-label={label}
      title={hint}
      onClick={run}
      disabled={disabled}
      aria-pressed={pressed}
    >
      {children}
    </button>
  )
}

const icons = { none: Monitor, phone: Smartphone, tablet: Tablet, laptop: Laptop, browser: AppWindow }

export function Present({
  layers,
  frames,
  images,
  start,
  duration = 2000,
  close,
  device = 'none',
  onFrame,
  mirror = false,
  share,
  follow,
  live,
  toggleFollow,
  make,
}: PresentProps) {
  const initial = frames.find((f) => f.id === start) ?? frames[0]
  const [nav, jump] = useState(() => begin(initial?.id ?? ''))
  const [lastFollowed, sync] = useState(follow ? start : '')
  const [shell, setShell] = useState<Device>(device)
  const [rotated, rotate] = useState(false)
  const [zoom, scale] = useState<Zoom>('fit')
  const [hints, highlight] = useState(false)
  const [hidden, hide] = useState(false)
  const [fullscreen, maximize] = useState(false)
  const [replay, restart] = useState(0)
  const [notice, tell] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cover = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLDivElement>(null)
  const modal = useRef<HTMLDivElement>(null)
  const pending = useRef<ReturnType<typeof snapshot>>(undefined)
  const owned = useRef(false)
  const frame = frames.find((f) => f.id === nav.frame) ?? initial
  const above = frames.find((f) => f.id === nav.overlay)
  const current = above ?? frame
  const idx = frames.indexOf(frame)
  const content = useMemo(() => frame && screen(frame, layers, frames), [frame, layers, frames])
  const overlay = useMemo(() => above && screen(above, layers, frames), [above, layers, frames])
  const active = overlay ?? content
  const progress = active?.timer
  const option = presets[shell]
  const Icon = icons[shell]
  const naked = shell === 'none'
  const margin = naked && !mirror && !hidden ? 24 : 0
  const ratio = rotated ? option.h / option.w : option.w / option.h
  const mobile = shell === 'phone' || shell === 'tablet'
  const mayGoBack = !!above || nav.previous.some((p) => frames.some((f) => f.id === p.frame))
  const followed = follow ? start : ''
  const waiting = follow && live === false
  if (followed !== lastFollowed) {
    sync(followed)
    if (followed && initial) jump(begin(initial.id))
  } else if (frame && nav.frame !== frame.id) jump(begin(frame.id))
  else if (nav.overlay && !above) jump({ ...nav, overlay: undefined })

  function leaveFullscreen() {
    if (owned.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    owned.current = false
  }
  function dismiss() {
    leaveFullscreen()
    close()
  }
  const notify = useEffectEvent((id?: string) => {
    if (id) onFrame?.(id)
    else close()
  })
  useEffect(() => notify(frame?.id), [frame?.id])
  useLayoutEffect(() => {
    const el = dialog.current
    if (!el) return
    el.showModal()
    const change = () => {
      maximize(!!document.fullscreenElement)
      if (!document.fullscreenElement) owned.current = false
    }
    document.addEventListener('fullscreenchange', change)
    return () => {
      document.removeEventListener('fullscreenchange', change)
      leaveFullscreen()
      el.close()
    }
  }, [])
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else {
        await document.documentElement.requestFullscreen()
        owned.current = true
      }
    } catch {
      tell('Full screen is unavailable. Try Hide controls.')
    }
  }
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => tell(''), 3200)
    return () => clearTimeout(id)
  }, [notice])
  function move(action: Action) {
    const result = next(nav, action, frames)
    if (result === nav) {
      if (action.interaction === 'back')
        tell('No earlier screen. Use Restart to return to the beginning.')
      if (action.interaction === 'close') tell('No open overlay.')
      return
    }
    if (result.paused) {
      tell('Automatic navigation paused. Choose a link or restart.')
    } else {
      pending.current = snapshot(canvas.current, action)
    }
    jump(result)
  }
  function go(id: string) {
    if (id) move({ id: 'manual', link: id })
  }
  function back() {
    move({ id: 'manual', interaction: 'back', link: '' })
  }
  function rewind() {
    jump({ ...begin(initial.id), turn: nav.turn + 1 })
    restart((v) => v + 1)
  }
  function toggleDevice(nextDevice: Device) {
    setShell(nextDevice)
    rotate(false)
    scale('fit')
  }
  const delayed = useEffectEvent(() => {
    if (progress && !nav.paused && !document.hidden && dialog.current?.matches(':modal')) move(progress)
  })
  useEffect(() => {
    if (!progress?.id || nav.paused) return
    const duration = Math.max(100, Math.min(60000, progress.delayMs ?? 1000))
    let id = setTimeout(delayed, duration)
    const visibility = () => {
      clearTimeout(id)
      if (!document.hidden) id = setTimeout(delayed, duration)
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearTimeout(id)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [progress?.id, progress?.delayMs, nav.turn, nav.paused])
  useLayoutEffect(() => {
    const change = pending.current
    pending.current = undefined
    if (change && viewport.current && base.current)
      return animate(viewport.current, base.current, modal.current, change)
  }, [nav.turn])
  function escape() {
    if (above) back()
    else if (hidden) hide(false)
    else dismiss()
  }
  if (!frame) return null
  const size = above ? Math.min(0.88, above.w / frame.w) : 1
  const dismissCover = () => {
    if (above) back()
  }
  const player = { layers, images, duration, hints, replay, activate: move }
  return (
    <dialog
      ref={dialog}
      className="ds-player"
      data-mirror={mirror}
      data-chrome={!hidden}
      aria-label="Prototype preview"
      onCancel={(e) => {
        e.preventDefault()
        escape()
      }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
        switch (e.key.toLowerCase()) {
          case 'arrowleft':
            go(frames[idx - 1]?.id)
            break
          case 'arrowright':
            go(frames[idx + 1]?.id)
            break
          case 'backspace':
            if (mayGoBack) back()
            break
          case 'r':
            rewind()
            break
          case 'h':
            highlight((v) => !v)
            break
          case 'f':
            if (document.fullscreenEnabled) void toggleFullscreen()
            break
          case 'u':
            hide(!hidden)
            break
          default:
            return
        }
        e.preventDefault()
      }}
    >
      {current && content && active && (
        <>
          <header className="dspv-bar dspv-top">
            <div className="dspv-group dspv-left">
              <Control label="Go back" hint="Go back (Backspace)" run={back} disabled={!mayGoBack}>
                <ArrowLeft />
              </Control>
              <Control label="Restart prototype" hint="Restart prototype (R)" run={rewind}>
                <RotateCcw />
              </Control>
              <span className="dspv-separator" />
              <label className="dspv-picker dspv-title">
                <strong aria-live="polite">{current.name}</strong>
                <ChevronDown />
                <select aria-label="Jump to frame" value={frame.id} onChange={(e) => go(e.target.value)}>
                  {frames.map((f, i) => (
                    <option key={f.id} value={f.id}>
                      {i + 1}. {f.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="dspv-group dspv-count">
              <Control
                label="Previous frame"
                hint="Previous frame (←)"
                run={() => go(frames[idx - 1]?.id)}
                disabled={idx <= 0}
              >
                <ChevronLeft />
              </Control>
              <span>
                {idx + 1}
                <b> / </b>
                {frames.length}
              </span>
              <Control
                label="Next frame"
                hint="Next frame (→)"
                run={() => go(frames[idx + 1]?.id)}
                disabled={idx >= frames.length - 1}
              >
                <ChevronRight />
              </Control>
            </div>
            <div className="dspv-group dspv-right">
              {make && (
                <Control
                  label="Open interactive app"
                  className="dspv-action"
                  run={() => {
                    leaveFullscreen()
                    make()
                  }}
                >
                  <Zap />
                  <span>Open app</span>
                </Control>
              )}
              {share && (
                <Control
                  label="Mirror on phone"
                  className="dspv-action dspv-accent"
                  run={() => {
                    leaveFullscreen()
                    share(frame.id, shell)
                  }}
                >
                  <QrCode />
                  <span>Mirror</span>
                </Control>
              )}
              {toggleFollow && (
                <Control
                  label="Follow editor"
                  hint={
                    waiting
                      ? 'Waiting for presenter'
                      : follow
                        ? 'Following editor · click to pause'
                        : 'Follow editor'
                  }
                  className={'dspv-action dspv-follow' + (waiting ? ' dspv-waiting' : '')}
                  run={toggleFollow}
                  pressed={!!follow}
                >
                  <Radio />
                  <span aria-live="polite">{waiting ? 'Waiting' : follow ? 'Following' : 'Follow'}</span>
                </Control>
              )}
              <Control label="Close preview" hint="Close preview (Esc)" run={dismiss}>
                <X />
              </Control>
            </div>
          </header>
          <main className="dspv-studio">
            <div
              className="dspv-shell"
              data-shell={shell}
              data-landscape={rotated}
              style={{ '--ratio': naked ? 1 : ratio } as CSSProperties}
            >
              {shell === 'browser' && (
                <div className="dspv-browser" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <span>{frame.name}</span>
                </div>
              )}
              <div className="dspv-screen" ref={viewport}>
                <div className="dspv-base" ref={base}>
                  <Surface
                    key={frame.id}
                    {...player}
                    model={content}
                    viewport={canvas}
                    zoom={zoom}
                    margin={margin}
                    obstructed={!!above}
                  />
                </div>
                {above && overlay && (
                  <div
                    className="dspv-backdrop"
                    onClick={(e) => {
                      if (e.target === e.currentTarget) dismissCover()
                    }}
                  >
                    <div
                      className="dspv-overlay"
                      ref={modal}
                      style={
                        {
                          '--ow': size,
                          '--or': above.w / above.h,
                          '--fw': frame.w,
                          '--fh': frame.h,
                          '--om': margin * 2 + 'px',
                        } as CSSProperties
                      }
                    >
                      <Surface
                        key={above.id}
                        {...player}
                        overlay
                        model={overlay}
                        viewport={cover}
                        zoom="fit"
                        margin={0}
                      />
                      <Control label="Dismiss overlay" className="dspv-dismiss" run={back}>
                        <X />
                      </Control>
                    </div>
                  </div>
                )}
              </div>
            </div>
            {notice && (
              <div className="dspv-status" role="status">
                {notice}
              </div>
            )}
          </main>
          <footer className="dspv-footer">
            <div className="dspv-dock">
              <label className="dspv-picker">
                <Icon />
                <span>{option.label}</span>
                <ChevronDown />
                <select
                  aria-label="Device frame"
                  value={shell}
                  onChange={(e) => toggleDevice(e.target.value as Device)}
                >
                  {devices.map((k) => (
                    <option key={k} value={k}>
                      {presets[k].label}
                    </option>
                  ))}
                </select>
              </label>
              {mobile && (
                <Control label="Rotate device" run={() => rotate(!rotated)} pressed={rotated}>
                  <TabletSmartphone />
                </Control>
              )}
              <span className="dspv-separator" />
              <label className="dspv-picker">
                <Expand />
                <span>{zoom === 'fit' ? 'Fit' : zoom === 'width' ? 'Width' : '100%'}</span>
                <ChevronDown />
                <select
                  aria-label="Zoom mode"
                  value={zoom}
                  onChange={(e) => scale(e.target.value as Zoom)}
                >
                  <option value="fit">Fit to screen</option>
                  <option value="width">Fit width</option>
                  <option value="actual">Actual size (100%)</option>
                </select>
              </label>
              <span className="dspv-separator" />
              <Control
                label="Show hotspots"
                hint="Show hotspots (H)"
                run={() => highlight((v) => !v)}
                pressed={hints}
              >
                <MousePointerClick />
              </Control>
              {active.tracks.size > 0 && (
                <Control label="Replay motion" run={() => restart((n) => n + 1)}>
                  <RotateCw />
                </Control>
              )}
              <Control label="Hide controls" hint="Hide controls (U)" run={() => hide(true)}>
                <EyeOff />
              </Control>
              {document.fullscreenEnabled && (
                <Control
                  label={fullscreen ? 'Exit full screen' : 'Full screen'}
                  run={() => void toggleFullscreen()}
                >
                  {fullscreen ? <Minimize /> : <Maximize />}
                </Control>
              )}
            </div>
          </footer>
          {hidden && (
            <Control
              label="Show controls"
              hint="Show controls (U)"
              className="dspv-reveal"
              run={() => hide(false)}
            >
              <Eye />
            </Control>
          )}
        </>
      )}
    </dialog>
  )
}
