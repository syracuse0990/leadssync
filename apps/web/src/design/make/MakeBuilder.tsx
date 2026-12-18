import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Monitor,
  PencilLine,
  Plus,
  Redo2,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react'
import { request } from '../../api'
import { errorMessage } from '../../workspace'
import type { Layer, Scene, Sheet } from '../types'
import { paint, type Images } from '../render'
import { branch } from '../scene'
import { MakeApp, parseSpec, template, type AppSpec, type Field } from './runtime'
import './make.css'

type Props = {
  scene: Scene
  sheet: Sheet
  images: Images
  frames: Layer[]
  selected?: string
  demo: boolean
  fileId: string
  status: string
  save: (value: string) => void
  onShare: () => void
  close: () => void
}
const kinds = ['tracker', 'form', 'calculator'] as const
type Provider = 'deepseek' | 'openai'
type Versions = { spec: AppSpec; name: string }[]
function saved(raw?: string) {
  if (raw)
    try {
      return parseSpec(JSON.parse(raw))
    } catch {
      return undefined
    }
}
function reference(scene: Scene, frame: Layer, images: Images) {
  const visible = branch(scene.layers, frame.id).filter((l) => !l.hidden)
  if (visible.some((l) => l.image && !images.has(l.image)))
    throw Error('Wait for the frame images to finish loading.')
  const c = document.createElement('canvas')
  for (const max of [1300, 960, 720, 480, 350]) {
    const ratio = Math.min(2, max / Math.max(frame.w, frame.h))
    c.width = Math.max(1, Math.round(frame.w * ratio))
    c.height = Math.max(1, Math.round(frame.h * ratio))
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.scale(ratio, ratio)
    ctx.translate(-frame.x, -frame.y)
    paint(ctx, scene.layers, [frame], images)
    const url = c.toDataURL('image/jpeg', 0.8)
    if (url.length <= 180000) return url
  }
  throw Error('Try a smaller frame.')
}

export default function MakeBuilder({
  scene,
  sheet,
  images,
  frames,
  selected,
  demo,
  fileId,
  save,
  status,
  onShare,
  close,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [base, setBase] = useState(sheet.make || '')
  const [versions, set] = useState<Versions>(() => {
    const spec = saved(sheet.make)
    return [
      { spec: spec ?? parseSpec(template('tracker')), name: spec ? 'Saved app' : 'Tracker template' },
    ]
  })
  const [at, go] = useState(0)
  const [mode, panel] = useState<'create' | 'edit'>('create')
  const [mobile, device] = useState(false)
  const [full, expand] = useState(false)
  const [reset, restart] = useState(0)
  const [prompt, type] = useState('')
  const [target, choose] = useState('')
  const [provider, select] = useState<Provider>('deepseek')
  const [ready, init] = useState<{ openai: boolean; deepseek: boolean }>()
  const [pending, wait] = useState(false)
  const [issue, fail] = useState('')
  const [refine, include] = useState(!!sheet.make)
  const [empty, remove] = useState(false)
  const [draft, change] = useState<AppSpec>()
  const spec = versions[at].spec
  const modified = !!draft && JSON.stringify(draft) !== JSON.stringify(spec)
  const dirty = modified || (base ? JSON.stringify(spec) !== base : at > 0)
  const changed = base !== (sheet.make || '')
  const selectedFrame = frames.find((f) => f.id === target)
  function exit() {
    if ((!pending && !dirty) || window.confirm('Leave Make and discard unsaved changes?')) close()
  }
  useLayoutEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    if (demo) return
    let active = true
    void request<{ openai: boolean; deepseek: boolean }>('design/ai')
      .then((options) => {
        if (!active) return
        init(options)
        if (!options.deepseek) select('openai')
      })
      .catch((e) => {
        if (active) fail(errorMessage(e))
      })
    return () => {
      active = false
    }
  }, [demo])
  useEffect(() => {
    if (!dirty && !pending) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty, pending])
  function add(next: AppSpec, name: string) {
    const list = [...versions.slice(0, at + 1), { spec: parseSpec(next), name }].slice(-20)
    change(undefined)
    set(list)
    go(list.length - 1)
    include(true)
    fail('')
    remove(false)
  }
  function commit() {
    try {
      const value = JSON.stringify(parseSpec(draft ?? spec))
      if (value.length > 96000)
        throw Error('Reduce the number or size of the sample records before saving.')
      save(value)
      if (modified && draft) add(draft, 'Custom settings')
      setBase(value)
      fail('')
      include(true)
    } catch (e) {
      fail(errorMessage(e))
    }
  }
  async function generate() {
    if (!ready?.[provider] || pending || (!prompt.trim() && !selectedFrame)) return
    wait(true)
    fail('')
    try {
      const result = await request<AppSpec>('design/files/' + fileId + '/make', 'POST', {
        provider,
        prompt: prompt.trim() || 'Create a functional tool based on the attached design.',
        ...(refine ? { current: spec } : {}),
        ...(selectedFrame ? { image: reference(scene, selectedFrame, images) } : {}),
      })
      add(result, prompt.trim() || 'From ' + selectedFrame?.name)
      type('')
      choose('')
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  const isSaved = !!base && !dirty && !changed && status === 'Saved'
  return (
    <dialog
      ref={modal}
      className="mk-build"
      aria-label="Make"
      onCancel={(e) => {
        e.preventDefault()
        exit()
      }}
    >
      <header className="mk-bar">
        <button className="icon-btn" aria-label="Close Make" onClick={exit}>
          <ArrowLeft size={18} />
        </button>
        <b>
          <Sparkles size={16} /> Make
        </b>
        <span className="mk-context">{sheet.name}</span>
        <span className="spacer" />
        <small>{dirty ? 'Draft' : base ? status : 'Example'}</small>
        <button
          className="icon-btn"
          aria-label="Undo app change"
          disabled={pending || (!modified && !at)}
          onClick={() => {
            change(undefined)
            if (!modified) go(at - 1)
          }}
        >
          <Undo2 size={15} />
        </button>
        <button
          className="icon-btn"
          aria-label="Redo app change"
          disabled={pending || modified || at === versions.length - 1}
          onClick={() => {
            change(undefined)
            go(at + 1)
          }}
        >
          <Redo2 size={15} />
        </button>
        <button
          className="secondary"
          aria-label="Preview app"
          title={isSaved ? 'Preview on another device' : 'Save this version first'}
          disabled={!isSaved || pending}
          onClick={onShare}
        >
          <ArrowUpRight size={15} />
          <span>Preview app</span>
        </button>
        <button className="primary" disabled={pending || isSaved || changed} onClick={commit}>
          {isSaved ? <Check size={15} /> : null}
          {isSaved ? 'Saved' : 'Save app'}
        </button>
      </header>
      <main className={'mk-columns' + (full ? ' mk-full' : '')}>
        <aside className="mk-panel">
          <div className="mk-tabs">
            <button
              aria-pressed={mode === 'create'}
              onClick={() => {
                try {
                  if (modified && draft) add(draft, 'Custom settings')
                  change(undefined)
                  panel('create')
                } catch (e) {
                  fail(errorMessage(e))
                }
              }}
            >
              <Sparkles size={14} /> Create
            </button>
            <button aria-pressed={mode === 'edit'} onClick={() => panel('edit')} disabled={pending}>
              <PencilLine size={14} /> Customize
            </button>
          </div>
          {changed && (
            <div role="alert" className="mk-note">
              Another editor changed this app.{' '}
              <button
                onClick={() => {
                  const latest = saved(sheet.make)
                  change(undefined)
                  setBase(sheet.make || '')
                  set([{ spec: latest ?? parseSpec(template('tracker')), name: 'Latest version' }])
                  go(0)
                }}
              >
                Load latest
              </button>
            </div>
          )}
          {issue && (
            <p className="mk-note" role="alert">
              {issue}
            </p>
          )}
          {mode === 'create' ? (
            <>
              <div className="mk-section">
                <h3>Start with a template</h3>
                <div className="mk-kinds">
                  {kinds.map((kind) => (
                    <button
                      key={kind}
                      aria-pressed={kind === spec.kind}
                      disabled={pending}
                      onClick={() => add(template(kind), kind + ' template')}
                    >
                      {kind[0].toUpperCase() + kind.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mk-section">
                <h3>Build with AI</h3>
                <label className="mk-brief">
                  <textarea
                    aria-label="App prompt"
                    value={prompt}
                    maxLength={2000}
                    disabled={pending}
                    onChange={(e) => type(e.target.value)}
                    placeholder={
                      refine
                        ? 'Describe what to change…'
                        : 'Build a bug tracker with severity, owner and a QA status board…'
                    }
                  />
                  <span>
                    <select
                      aria-label="Make AI provider"
                      disabled={pending || demo}
                      value={provider}
                      onChange={(e) => select(e.target.value as Provider)}
                    >
                      <option disabled={ready && !ready.deepseek} value="deepseek">
                        DeepSeek Flash
                      </option>
                      <option value="openai" disabled={ready && !ready.openai}>
                        OpenAI
                      </option>
                    </select>
                    <button
                      className="primary"
                      disabled={pending || !ready?.[provider] || (!prompt.trim() && !selectedFrame)}
                      onClick={() => void generate()}
                    >
                      {pending ? 'Building…' : 'Generate'}
                      <ArrowUp size={13} />
                    </button>
                  </span>
                </label>
                <label className="mk-field">
                  Reference frame
                  <select
                    aria-label="Reference frame"
                    disabled={pending}
                    value={target}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">No reference</option>
                    {frames.map((frame) => (
                      <option key={frame.id} value={frame.id}>
                        {frame.name}
                        {selected === frame.id ? ' (selected)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mk-check">
                  <input
                    type="checkbox"
                    checked={refine}
                    disabled={pending}
                    onChange={(e) => include(e.target.checked)}
                  />
                  Refine the current app
                </label>
                <p className="mk-help">
                  {demo
                    ? 'Sign in to use AI. Try a template and customize it here.'
                    : ready && !ready[provider]
                      ? 'No AI provider is configured. Templates still work.'
                      : 'Generate sends your prompt' +
                        (refine ? ', the app definition and sample data' : '') +
                        (selectedFrame ? ', and a screenshot of this frame' : '') +
                        ' to ' +
                        (provider === 'openai' ? 'OpenAI' : 'DeepSeek') +
                        '. Omit private data. Usage charges may apply.'}
                </p>
              </div>
              <div className="mk-section">
                <h3>This session</h3>
                {versions
                  .map((v, i) => (
                    <button
                      className="mk-version"
                      key={i}
                      disabled={pending}
                      aria-current={i === at}
                      onClick={() => go(i)}
                      title={v.name}
                    >
                      <span>{i + 1}</span>
                      {v.name}
                    </button>
                  ))
                  .reverse()}
              </div>
            </>
          ) : (
            <Customize
              key={at}
              draft={draft ?? spec}
              change={(v) => {
                change(v)
                fail('')
              }}
              apply={(next) => add(next, 'Custom settings')}
            />
          )}
          <div className="mk-section">
            <p className="mk-help">
              One app per design page. Save the app to keep its layout and example data. Test entries
              only last for this preview.
            </p>
            {base &&
              !changed &&
              !pending &&
              (!empty ? (
                <button className="mk-remove" onClick={() => remove(true)}>
                  Remove saved app
                </button>
              ) : (
                <div className="mk-note">
                  Remove this page’s app?{' '}
                  <button
                    onClick={() => {
                      save('')
                      close()
                    }}
                  >
                    Remove
                  </button>{' '}
                  <button onClick={() => remove(false)}>Cancel</button>
                </div>
              ))}
          </div>
        </aside>
        <div className="mk-play">
          <div className="mk-tools">
            <button
              aria-label="Reset app"
              title="Reset preview data"
              className="icon-btn"
              onClick={() => restart((n) => n + 1)}
            >
              <RotateCcw size={15} />
            </button>
            <div className="mk-device">
              <button aria-pressed={!mobile} aria-label="Desktop preview" onClick={() => device(false)}>
                <Monitor size={15} />
              </button>
              <button aria-pressed={mobile} aria-label="Phone preview" onClick={() => device(true)}>
                <Smartphone size={15} />
              </button>
            </div>
            <button onClick={() => expand((v) => !v)}>{full ? 'Show controls' : 'Expand'}</button>
          </div>
          <div className={'mk-stage' + (mobile ? ' handset' : '')}>
            <div>
              <MakeApp key={at} spec={spec} resetKey={reset} />
            </div>
          </div>
        </div>
      </main>
    </dialog>
  )
}

function Customize({
  draft,
  change,
  apply,
}: {
  draft: AppSpec
  change: (v: AppSpec) => void
  apply: (v: AppSpec) => void
}) {
  const [error, fail] = useState('')
  function set(patch: Partial<AppSpec>) {
    change({ ...draft, ...patch })
  }
  function field(i: number, patch: Partial<Field>) {
    const key = draft.fields[i].id
    let records = draft.records
    if (patch.type || patch.options)
      records = records.map((r) => ({ ...r, [key]: patch.options?.includes(r[key]) ? r[key] : '' }))
    set({ fields: draft.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)), records })
  }
  const calc = draft.kind === 'calculator'
  return (
    <div className="mk-section">
      <label className="mk-field">
        App title
        <input value={draft.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />
      </label>
      <label className="mk-field">
        Description
        <textarea
          value={draft.subtitle}
          maxLength={180}
          onChange={(e) => set({ subtitle: e.target.value })}
        />
      </label>
      <label className="mk-field">
        Button label
        <input value={draft.action} maxLength={40} onChange={(e) => set({ action: e.target.value })} />
      </label>
      <label className="mk-field">
        Accent color
        <input type="color" value={draft.accent} onChange={(e) => set({ accent: e.target.value })} />
      </label>
      <h3>Fields</h3>
      {draft.fields.map((f, i) => (
        <details key={f.id}>
          <summary>
            <ChevronDown size={13} />
            <span>{f.label || 'Untitled'}</span>
            <small>{f.type}</small>
          </summary>
          <label className="mk-field">
            Field label
            <input
              value={f.label}
              maxLength={60}
              onChange={(e) => field(i, { label: e.target.value })}
            />
          </label>
          {calc ? (
            <label className="mk-field">
              Default · {f.id}
              <input
                type="number"
                value={draft.records[0]?.[f.id] || ''}
                onChange={(e) => set({ records: [{ ...draft.records[0], [f.id]: e.target.value }] })}
              />
            </label>
          ) : (
            <>
              <label className="mk-field">
                Type
                <select
                  value={f.type}
                  onChange={(e) =>
                    field(i, {
                      type: e.target.value as Field['type'],
                      options: e.target.value === 'select' ? ['First', 'Second'] : [],
                    })
                  }
                >
                  {['text', 'number', 'select', 'date', 'checkbox'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              {f.type === 'select' && (
                <label className="mk-field">
                  Choices, separated by commas
                  <input
                    value={f.options.join(',')}
                    onChange={(e) => field(i, { options: e.target.value.split(',') })}
                  />
                </label>
              )}
              <label className="mk-check">
                <input
                  type="checkbox"
                  checked={f.required}
                  onChange={(e) => field(i, { required: e.target.checked })}
                />
                Required
              </label>
            </>
          )}
          <button
            className="mk-remove"
            disabled={draft.fields.length === 1}
            onClick={() => set({ fields: draft.fields.filter((v) => v !== f) })}
          >
            <Trash2 size={13} />
            Remove field
          </button>
        </details>
      ))}
      <button
        className="secondary"
        disabled={draft.fields.length >= 8}
        onClick={() => {
          let n = 1
          while (draft.fields.some((f) => f.id === 'field' + n)) n++
          set({
            fields: [
              ...draft.fields,
              {
                id: 'field' + n,
                label: 'New field',
                type: calc ? 'number' : 'text',
                options: [],
                required: false,
              },
            ],
          })
        }}
      >
        <Plus size={14} />
        Add field
      </button>
      {calc && (
        <>
          <label className="mk-field">
            Result label
            <input
              value={draft.resultLabel}
              maxLength={60}
              onChange={(e) => set({ resultLabel: e.target.value })}
            />
          </label>
          <label className="mk-field">
            Formula
            <textarea
              value={draft.formula}
              maxLength={240}
              onChange={(e) => set({ formula: e.target.value })}
            />
          </label>
          <p className="mk-help">
            Use {draft.fields.map((f) => f.id).join(', ')} and + − × ÷ written as + - * /.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="mk-note">
          {error}
        </p>
      )}
      <button
        className="primary"
        onClick={() => {
          try {
            apply(parseSpec(draft))
          } catch (e) {
            fail(errorMessage(e))
          }
        }}
      >
        Apply changes
      </button>
    </div>
  )
}
