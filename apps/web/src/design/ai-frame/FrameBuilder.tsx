import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, Check, Frame, Link2, LoaderCircle, Play, Sparkles, X } from 'lucide-react'
import type { Layer, Scene, Edit } from '../types'
import type { Images } from '../render'
import type { Point } from '../engine'
import { children, clamp } from '../scene'
import { reference } from '../reference'
import { Present } from '../Present'
import { Preview } from '../plugins/Preview'
import { useDeepSeek } from '../plugins/useDeepSeek'
import { errorMessage } from '../../workspace'
import { analyze, candidates, canFill, describe, label, suggestedFrame } from './context'
import { prepare, insert, stale, type FrameDraft, type Connections, type Proposal } from './draft'
import '../plugins/plugins.css'
import './frame.css'

type Props = {
  scene: Scene
  page: string
  selected?: Layer
  frames: Layer[]
  rows: Layer[]
  images: Images
  fileId: string
  demo: boolean
  center: Point
  close: () => void
  commit: (change: Edit, id: string, connected: boolean) => void
}
const presets = [
  ['Desktop', 1200, 800],
  ['Laptop', 1280, 800],
  ['Phone', 390, 844],
  ['Tablet', 820, 1180],
] as const
function pickSize(frame: Layer | undefined) {
  return [clamp(Math.round(frame?.w ?? 1200), 240, 3840), clamp(Math.round(frame?.h ?? 800), 240, 4096)]
}
function Control({
  title,
  list,
  value,
  change,
}: {
  title: string
  list: Layer[]
  value: string
  change: (next: string) => void
}) {
  return (
    <label className="af-field">
      {title}
      <select aria-label={title} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">No link</option>
        {list.map((l) => (
          <option key={l.id} value={l.id}>
            {label(l).slice(0, 56)}
          </option>
        ))}
      </select>
    </label>
  )
}

export default function FrameBuilder({
  page,
  scene,
  selected,
  frames,
  rows,
  images,
  fileId,
  demo,
  center,
  close,
  commit,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const visual = useRef<HTMLElement>(null)
  const ai = useDeepSeek(fileId, !demo)
  const [prompt, type] = useState('')
  const [ref, pick] = useState('auto')
  const [size, resize] = useState('match')
  const [slot, place] = useState(() => (selected && canFill(selected, rows) ? selected.id : ''))
  const [draft, review] = useState<Proposal>()
  const [links, connect] = useState<Connections>({ forward: '', back: '' })
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [test, play] = useState<{ layers: Layer[]; start: string }>()
  const sheet = scene.pages.find((p) => p.id === page)!
  const blanks = useMemo(() => frames.filter((frame) => canFill(frame, rows)), [frames, rows])
  const choices = useMemo(() => candidates(frames, rows), [frames, rows])
  const target = blanks.find((f) => f.id === slot)
  const auto = suggestedFrame(choices, prompt, selected?.id)
  const source = ref === 'auto' ? auto : choices.find((f) => f.id === ref)
  const preset = presets.find((t) => t[0] === size)
  const [w, h] = target || !preset ? pickSize(target ?? source ?? selected) : [preset[1], preset[2]]
  const context = useMemo(() => (source ? analyze(source, rows, w, h) : undefined), [source, rows, w, h])
  const invalid = (!!slot && !target) || (ref !== 'none' && ref !== 'auto' && !source)
  const outdated = draft && stale(rows, draft)
  const canGenerate = ai.ready && !invalid && !pending && !!prompt.trim()
  const canInsert = draft && !outdated && !invalid && !pending
  function reset() {
    review(undefined)
    fail('')
  }
  function exit() {
    if (
      !pending ||
      window.confirm(
        'Leave while generating? The draft will be lost and DeepSeek may still charge for this request.',
      )
    )
      close()
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    input.current?.focus()
    return () => el.close()
  }, [])
  useEffect(() => {
    if (!pending) return
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [pending])
  async function generate() {
    if (!canGenerate) return
    wait(true)
    fail('')
    try {
      const result = await ai.draft<FrameDraft>('frame', {
        prompt: prompt.trim(),
        width: w,
        height: h,
        ...(context ? { reference: describe(context, reference(scene, context.frame, images)) } : {}),
      })
      const next = prepare({ draft: result, rows, page, width: w, height: h, center, context, target })
      if (next.items.length + scene.layers.length - (target ? 1 : 0) > 2500)
        throw Error('This draft exceeds the 2,500 layer file limit. Free up space or use another file.')
      connect(next.initial)
      review(next)
      if (window.innerWidth <= 730)
        requestAnimationFrame(() => visual.current?.scrollIntoView({ block: 'start' }))
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  function apply(proposal: Proposal, preview: boolean) {
    try {
      if (preview) {
        const copy = structuredClone(scene)
        insert(copy, proposal, links)
        play({
          layers: copy.layers,
          start: links.forward && proposal.source ? proposal.source.id : proposal.root.id,
        })
      } else commit((s) => insert(s, proposal, links), proposal.root.id, !!links.forward || !!links.back)
    } catch (e) {
      fail(errorMessage(e))
    }
  }
  const display = draft?.root ?? source
  const listing = draft?.items ?? scene.layers
  const message = invalid
    ? 'A selected frame is unavailable. Choose another frame.'
    : outdated
      ? 'The reference or empty frame changed. Generate again to use the latest version.'
      : error
  return (
    <>
      <dialog
        ref={dialog}
        className="af-dialog"
        aria-label="AI frame"
        onCancel={(e) => {
          e.preventDefault()
          exit()
        }}
      >
        <header className="af-top">
          <span className="af-mark">
            <Sparkles size={18} />
          </span>
          <h2>AI frame</h2>
          <span className="af-crumb">{sheet.name}</span>
          <span className="spacer" />
          <button className="icon-btn" aria-label="Close AI frame" onClick={exit}>
            <X size={18} />
          </button>
        </header>
        <main className="af-body">
          <div className="af-edit">
            <label className="af-field">
              What should this screen do?
              <textarea
                ref={input}
                aria-label="Frame prompt"
                maxLength={2000}
                rows={5}
                disabled={pending}
                value={prompt}
                onChange={(e) => {
                  type(e.target.value)
                  reset()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    void generate()
                  }
                }}
                placeholder="Create a Customers page like Analytics Desktop. Add a searchable table with names, plans and status."
              />
            </label>
            <label className="af-field">
              Reference frame
              <select
                aria-label="Reference frame"
                value={ref}
                disabled={pending}
                onChange={(e) => {
                  pick(e.target.value)
                  reset()
                }}
              >
                <option value="auto">Auto · {auto?.name ?? 'No reference'}</option>
                <option value="none">Start fresh · no reference</option>
                {choices.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="af-pair">
              <label className="af-field">
                Destination
                <select
                  aria-label="Destination"
                  value={slot}
                  disabled={pending}
                  onChange={(e) => {
                    place(e.target.value)
                    reset()
                  }}
                >
                  <option value="">New frame</option>
                  {blanks.map((f) => (
                    <option key={f.id} value={f.id}>
                      Fill {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="af-field">
                Size
                <select
                  aria-label="Frame size"
                  disabled={pending || !!target}
                  value={target ? 'match' : size}
                  onChange={(e) => {
                    resize(e.target.value)
                    reset()
                  }}
                >
                  <option value="match">
                    {target ? '' : source ? 'Match · ' : ''}
                    {pickSize(target ?? source ?? selected).join(' × ')}
                  </option>
                  {presets.map(([n, width, height]) => (
                    <option key={n} value={n}>
                      {n} · {width} × {height}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              className="primary af-generate"
              disabled={!canGenerate}
              onClick={() => void generate()}
            >
              {pending ? (
                <>
                  <LoaderCircle size={16} className="af-spinning" />
                  Generating…
                </>
              ) : (
                <>
                  {draft ? 'Regenerate' : 'Generate frame'}
                  <ArrowUp size={15} />
                </>
              )}
            </button>
            <p className="af-help">
              {demo
                ? 'Sign in and open a workspace file to generate a frame.'
                : ai.notice ||
                  (source
                    ? 'DeepSeek Flash receives your prompt and frame size plus the reference name, screenshot, colors and navigation labels.'
                    : 'DeepSeek Flash receives your prompt and frame size only.')}
              {!demo && ai.ready && ' Leave out private data. Charges may apply.'}
            </p>
            {message && (
              <p className="af-error" role="alert">
                {message}
              </p>
            )}
          </div>
          <section className="af-visual" ref={visual}>
            <div className="af-caption">
              <span>{draft ? 'Draft' : source ? 'Reference' : 'New design'}</span>
              <b>{display?.name ?? w + ' × ' + h}</b>
              {draft && (
                <button
                  type="button"
                  className="af-try"
                  disabled={!canInsert}
                  onClick={() => apply(draft, true)}
                >
                  <Play size={13} />
                  Test prototype
                </button>
              )}
            </div>
            <div className="af-stage">
              {display ? (
                <Preview layers={[display]} all={listing} images={images} />
              ) : (
                <div className="af-placeholder">
                  <Frame size={30} strokeWidth={1.4} />
                  <b>Start with a new style</b>
                  <span>Describe the layout, colors and content.</span>
                </div>
              )}
              {pending && (
                <div className="af-progress" role="status">
                  <Sparkles size={23} />
                  Designing your frame…
                </div>
              )}
            </div>
            {draft?.source ? (
              <section className="af-links">
                <div className="af-caption">
                  <Link2 size={15} />
                  <b>Prototype</b>
                  <span className="spacer" />
                  <small>
                    {links.forward && links.back
                      ? 'Round trip'
                      : links.forward || links.back
                        ? 'One way'
                        : 'No links'}
                  </small>
                </div>
                <div className="af-pair">
                  <Control
                    title="Open from"
                    list={draft.from}
                    value={links.forward}
                    change={(forward) => connect({ ...links, forward })}
                  />
                  <Control
                    title="Return from"
                    list={draft.to}
                    value={links.back}
                    change={(back) => connect({ ...links, back })}
                  />
                </div>
                <p className="af-help">
                  {draft.source.name} <ArrowRight size={12} /> {draft.root.name} · Existing links stay in
                  place.
                </p>
              </section>
            ) : context ? (
              <div className="af-info">
                <div className="af-colors">
                  {context.colors.slice(0, 6).map((color) => (
                    <i key={color} title={color} style={{ background: color }} />
                  ))}
                </div>
                <p>
                  {context.sidebar
                    ? 'Reuse the sidebar and match this frame’s theme.'
                    : 'Match colors, typography and spacing.'}{' '}
                  Review suggested links before inserting.
                </p>
              </div>
            ) : (
              <div className="af-info">
                <p>
                  {draft
                    ? 'Test this frame before adding it to the canvas.'
                    : 'Name a frame in your prompt to match it automatically, or choose a reference above.'}
                </p>
              </div>
            )}
          </section>
        </main>
        <footer className="af-footer">
          <small>
            {draft ? (
              <>
                <Check size={14} />
                {draft.items.length - 1} editable layers
              </>
            ) : target ? (
              'Keep the position and size of ' + target.name
            ) : (
              'Creates a new editable frame'
            )}
          </small>
          <span className="spacer" />
          <button className="secondary" onClick={exit}>
            Cancel
          </button>
          <button className="primary" disabled={!canInsert} onClick={() => draft && apply(draft, false)}>
            {target ? 'Fill frame' : 'Insert frame'}
            <ArrowRight size={15} />
          </button>
        </footer>
      </dialog>
      {test && (
        <Present
          start={test.start}
          images={images}
          frames={children(test.layers.filter((l) => l.page === page)).filter(
            (l) => l.kind === 'frame' && !l.hidden,
          )}
          layers={test.layers}
          device={sheet.device}
          duration={sheet.motionMs}
          close={() => play(undefined)}
        />
      )}
    </>
  )
}
