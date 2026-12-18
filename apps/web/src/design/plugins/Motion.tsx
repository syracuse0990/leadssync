import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Download,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { ancestors, clamp, locked } from '../scene'
import type { PluginProps } from './context'
import {
  END,
  MAX_KEYS,
  easeNames,
  limits,
  makeClip,
  presets,
  renderTime,
  sample,
  updateKey,
  type Keyframe,
} from './motion/timeline'
import { encodeMotion, outputSize, type Format } from './motion/encode'
import { MotionAssistant } from './motion/Assistant'
import './motion.css'

const fixed = (n: number) => Number(n.toFixed(2))
function Field({
  name,
  value,
  min,
  max,
  step = 1,
  onValue,
}: {
  name: string
  value: number
  min: number
  max: number
  step?: number
  onValue: (n: number) => void
}) {
  const [draft, write] = useState<string>()
  return (
    <label className="ds-motion-field">
      {name}
      <input
        type="number"
        aria-label={name}
        value={draft ?? fixed(value)}
        min={min}
        max={max}
        step={step}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onBlur={() => {
          const n = Number(draft)
          if (draft && Number.isFinite(n) && n !== fixed(value)) onValue(clamp(n, min, max))
          write(undefined)
        }}
      />
    </label>
  )
}
const fields = {
  x: 'Offset X',
  y: 'Offset Y',
  angle: 'Rotate °',
  scale: 'Scale %',
  opacity: 'Opacity %',
} as const

export default function Motion({ scene, page, rows, picked, images, apply, demo, fileId }: PluginProps) {
  const frames = rows.filter((l) => !l.parent && !l.hidden && l.kind === 'frame')
  const initial = picked[0] ?? rows.find((l) => l.motion && !l.hidden) ?? frames[0] ?? rows[0]
  const parent = initial && (ancestors(rows, initial).at(-1) ?? initial)
  const [scope, chooseScope] = useState(parent?.kind === 'frame' ? parent.id : '')
  const [selection, choose] = useState(initial?.id ?? '')
  const [time, seek] = useState(0)
  const [playing, run] = useState(false)
  const [assist, showAI] = useState(false)
  const [format, setFormat] = useState<Format>('mp4')
  const [progress, setProgress] = useState<number>()
  const [feedback, tell] = useState('')
  const [drag, setDrag] = useState<{ from: number; to: number }>()
  const pending = useRef<AbortController | null>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const clip = useMemo(() => makeClip(scene, page, scope, images), [scene, page, scope, images])
  const { duration, tracks, visible, box } = clip
  const { width, height } = outputSize(box, format)
  const busy = progress !== undefined
  const layer = visible.find((l) => l.id === selection) ?? visible[0]
  const readonly = !!layer && locked(rows, layer)
  const keys = tracks.get(layer?.id) ?? []
  const key = sample(keys, time)
  const active = keys.find((k) => k.at === time)
  const first = keys.find((k) => k.at > time)
  const last = keys.findLast((k) => k.at < time)
  const seconds = (t: number) => (t * duration) / (1000 * END)
  const scale = Math.min(900 / box.w, 560 / box.h, 3)
  useEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (!playing) return
    let id = 0,
      previous = performance.now()
    let fraction = 0
    const tick = (now: number) => {
      const advance = ((now - previous) * END) / duration + fraction
      previous = now
      fraction = advance % 1
      seek((t) => (t + Math.floor(advance)) % END)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, duration])
  useEffect(() => {
    const ctx = preview.current?.getContext('2d')
    if (ctx) renderTime(ctx, clip, time)
  })
  if (!layer)
    return (
      <div className="ds-motion-empty">Draw a layer or add a frame on this page to start animating.</div>
    )
  function go(at: number) {
    run(false)
    seek(Math.round(clamp(at, 0, END)))
  }
  function save(next: Keyframe[]) {
    if (readonly || busy) return
    if (next.length > MAX_KEYS) {
      tell('Use up to ' + MAX_KEYS + ' keys on a layer.')
      return
    }
    tell('')
    apply((draft) => {
      const target = draft.layers.find((l) => l.id === layer.id)
      if (target && !locked(draft.layers, target))
        target.motion = next.length ? JSON.stringify(next) : ''
    })
  }
  function edit(patch: Partial<Keyframe>) {
    run(false)
    save(updateKey(keys, time, patch))
  }
  function moveKey(from: number, to: number) {
    if (from !== to && keys.some((k) => k.at === to)) {
      go(from)
      tell('There is already a keyframe here. Choose another time.')
      return
    }
    if (to !== from)
      save(keys.map((k) => (k.at === from ? { ...k, at: to } : k)).sort((a, b) => a.at - b.at))
    go(to)
  }
  function timelineAt(x: number) {
    const rect = timeline.current!.getBoundingClientRect()
    return clamp(Math.round(((x - rect.x) * END) / rect.width), 0, END)
  }
  function setDuration(n: number) {
    run(false)
    apply((draft) => {
      const sheet = draft.pages.find((s) => s.id === page)
      if (sheet) sheet.motionMs = Math.round(n * 1000)
    })
  }
  async function download() {
    if (pending.current) return
    run(false)
    tell('')
    setProgress(0)
    const job = new AbortController()
    pending.current = job
    try {
      const blob = await encodeMotion(clip, format, job.signal, setProgress)
      if (job.signal.aborted) return
      const link = document.createElement('a')
      link.download =
        (clip.title
          .replace(/[^\p{L}\p{N}\-_ ]/gu, '')
          .slice(0, 80)
          .trim() || 'Motion') +
        '.' +
        format
      link.href = URL.createObjectURL(blob)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch (err) {
      if (!job.signal.aborted)
        tell(err instanceof Error ? err.message : 'Export failed. Try a smaller frame.')
    } finally {
      pending.current = null
      setProgress(undefined)
    }
  }
  return (
    <div className="ds-motion">
      <div className="ds-motion-top">
        <label className="ds-motion-field">
          Preview & export
          <select
            value={frames.some((l) => l.id === scope) ? scope : ''}
            disabled={busy}
            onChange={(e) => {
              chooseScope(e.target.value)
              choose(e.target.value)
              go(0)
              tell('')
            }}
          >
            <option value="">Entire page</option>
            {frames.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ds-motion-field">
          Animate layer
          <select
            value={layer.id}
            disabled={busy}
            onChange={(e) => {
              choose(e.target.value)
              run(false)
              tell('')
            }}
          >
            {visible.map((l) => (
              <option value={l.id} key={l.id}>
                {tracks.has(l.id) ? '◆ ' : ''}
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset disabled={busy}>
          <Field
            name="Duration (s)"
            min={0.5}
            max={12}
            step={0.1}
            value={duration / 1000}
            onValue={setDuration}
          />
        </fieldset>
      </div>
      <div className="ds-motion-grid">
        <div className="ds-motion-stage">
          <canvas
            ref={preview}
            aria-label="Motion preview"
            width={Math.max(1, Math.round(box.w * scale))}
            height={Math.max(1, Math.round(box.h * scale))}
          />
        </div>
        <div className="ds-motion-inspector">
          <div className="ds-motion-line">
            <strong>
              {readonly
                ? 'Locked layer'
                : !keys.length
                  ? 'Start with a preset'
                  : active
                    ? 'Keyframe'
                    : 'Current values'}
            </strong>
            {!!keys.length && (
              <button
                className="ds-motion-clear"
                type="button"
                onClick={() => {
                  save([])
                  go(0)
                }}
                title="Clear this layer’s keyframes"
                disabled={readonly || busy}
              >
                <RotateCcw size={12} /> Clear
              </button>
            )}
          </div>
          {readonly ? (
            <p>Unlock this layer in Layers to edit its motion.</p>
          ) : (
            <fieldset disabled={busy} className="ds-motion-presets">
              {Object.entries(presets).map(([label, values]) => (
                <button
                  type="button"
                  key={label}
                  title={keys.length ? 'Replace the current track with ' + label : label}
                  onClick={() => {
                    save(values)
                    seek(0)
                    run(true)
                  }}
                >
                  {label}
                </button>
              ))}
            </fieldset>
          )}
          {!demo && !readonly && (
            <button
              className="ds-motion-toggle"
              type="button"
              aria-expanded={assist}
              onClick={() => {
                run(false)
                showAI(!assist)
              }}
            >
              <Sparkles size={14} /> Generate with AI <ChevronDown size={14} />
            </button>
          )}
          {!demo && !readonly && assist ? (
            <MotionAssistant
              key={fileId + layer.id}
              fileId={fileId}
              layer={layer}
              clip={clip}
              disabled={busy}
              accept={(values) => {
                save(values)
                showAI(false)
                seek(0)
                run(true)
              }}
            />
          ) : (
            <>
              <fieldset
                className="ds-motion-fields"
                disabled={readonly || busy || playing}
                key={layer.id}
              >
                {(Object.keys(fields) as (keyof typeof fields)[]).map((name) => (
                  <Field
                    key={name}
                    name={fields[name]}
                    value={key[name]}
                    min={limits[name][0]}
                    max={limits[name][1]}
                    onValue={(n) => edit({ [name]: n })}
                  />
                ))}
                <label className="ds-motion-field">
                  Easing
                  <select
                    value={key.ease}
                    onChange={(e) => edit({ ease: e.target.value as Keyframe['ease'] })}
                  >
                    {Object.entries(easeNames).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <p>
                {playing
                  ? 'Pause or scrub to edit keyframes.'
                  : keys.length > 0
                    ? 'Drag a diamond to retime it. Presets replace this track.'
                    : 'Scrub and change any value to set a keyframe. Changes autosave.'}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="ds-motion-line ds-motion-transport">
        <button
          type="button"
          className="icon-btn"
          disabled={!last || busy}
          title="Previous keyframe"
          aria-label="Previous keyframe"
          onClick={() => go(last!.at)}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          className="ds-motion-play"
          aria-label={playing ? 'Pause motion' : 'Play motion'}
          disabled={busy}
          onClick={() => {
            if (time === END) seek(0)
            run(!playing)
          }}
        >
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!first || busy}
          title="Next keyframe"
          aria-label="Next keyframe"
          onClick={() => go(first!.at)}
        >
          <ChevronRight size={16} />
        </button>
        <span>
          {seconds(time).toFixed(2)}s / {fixed(duration / 1000)}s
        </span>
        <div className="ds-motion-actions">
          {active ? (
            <button
              type="button"
              className="secondary"
              disabled={readonly || busy || playing}
              onClick={() => {
                run(false)
                save(keys.filter((k) => k.at !== time))
              }}
            >
              <Trash2 size={13} /> Remove key
            </button>
          ) : (
            <button
              type="button"
              className="secondary"
              disabled={readonly || busy || playing}
              onClick={() => edit({})}
            >
              <Diamond size={13} /> Add keyframe
            </button>
          )}
        </div>
      </div>
      <div className="ds-motion-track" ref={timeline}>
        <input
          type="range"
          aria-label="Motion timeline"
          min={0}
          max={END}
          value={time}
          disabled={busy}
          aria-valuetext={seconds(time).toFixed(2) + ' seconds'}
          onChange={(e) => go(e.target.valueAsNumber)}
        />
        {keys.map((k) => {
          const selected = drag?.from === k.at
          return (
            <button
              type="button"
              className="ds-motion-key"
              disabled={busy}
              key={k.at}
              style={{ left: ((selected ? drag.to : k.at) * 100) / END + '%' }}
              aria-pressed={selected || (!drag && time === k.at)}
              aria-label={'Keyframe at ' + seconds(k.at).toFixed(2) + ' seconds'}
              onKeyDown={(e) => {
                if (!readonly && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                  e.preventDefault()
                  moveKey(k.at, clamp(k.at + (e.key === 'ArrowRight' ? 10 : -10), 0, END))
                }
              }}
              onClick={(e) => {
                if (e.detail === 0) go(k.at)
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                go(k.at)
                if (!readonly) {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setDrag({ from: k.at, to: k.at })
                }
              }}
              onPointerMove={(e) => {
                if (selected) {
                  const to = timelineAt(e.clientX)
                  setDrag({ from: k.at, to })
                  go(to)
                }
              }}
              onPointerUp={() => {
                if (selected) {
                  setDrag(undefined)
                  moveKey(k.at, drag.to)
                }
              }}
              onPointerCancel={() => {
                setDrag(undefined)
                go(k.at)
              }}
            >
              <Diamond size={15} fill="currentColor" />
            </button>
          )
        })}
      </div>
      <div className="ds-motion-ticks" aria-hidden>
        {[0, 1, 2, 3, 4].map((t) => (
          <span key={t}>{fixed((t * duration) / 4000)}s</span>
        ))}
      </div>
      {feedback && <div role="alert">{feedback}</div>}
      <div className="ds-motion-line ds-motion-export">
        <span>
          {width} × {height} ·{' '}
          {format === 'svg' ? 'Animated SVG' : format === 'gif' ? '12 fps' : '24 fps'}
        </span>
        <select
          aria-label="Motion format"
          value={format}
          disabled={busy}
          onChange={(e) => {
            setFormat(e.target.value as Format)
            tell('')
          }}
        >
          <option value="mp4">MP4</option>
          <option value="gif">GIF</option>
          <option value="svg">SVG</option>
        </select>
        {busy ? (
          <button className="secondary" type="button" onClick={() => pending.current?.abort()}>
            <X size={14} />
            Cancel {progress}%
          </button>
        ) : (
          <button type="button" className="primary" onClick={download} disabled={!tracks.size}>
            <Download size={15} /> Export {format.toUpperCase()}
          </button>
        )}
      </div>
    </div>
  )
}
