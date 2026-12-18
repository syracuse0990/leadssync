import { useEffect, useState } from 'react'
import { LoaderCircle, Sparkles, X } from 'lucide-react'
import { request } from '../../api'
import { errorMessage } from '../../workspace'
import type { PluginProps } from './context'
import { Preview } from './Preview'
import { compose, templates, wireframe, type Drawing } from './layout'

const actions = ['Sign in', 'View all activity', 'View more', 'Save changes', 'Get started']
const titles = ['Welcome back', 'Overview', 'New arrivals', 'Alex Morgan', 'Make work simpler']
const samples = [
  'A mobile sign-in screen with email, password and recovery',
  'A dashboard with a sales chart, KPIs and recent orders',
  'A travel app with a search bar, destinations and prices',
]
type Providers = { openai: boolean; deepseek: boolean }
type Provider = keyof Providers
async function screenshot(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw Error('Choose a PNG, JPEG or WebP up to 10 MB.')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    for (const max of [1320, 1000, 780, 560, 420]) {
      const scale = Math.min(1, max / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.81)
      if (data.length <= 180000) return data
    }
    throw Error('Try a smaller screenshot.')
  } finally {
    image.close()
  }
}
export default function Generate({ tool, page, rows, center, insert, demo, fileId }: PluginProps) {
  const AI = tool === 'ai'
  const [mode, setMode] = useState(AI ? 'design' : 'wireframe')
  const [provider, choose] = useState<Provider>('deepseek')
  const [providers, setProviders] = useState<Providers>()
  const [prompt, type] = useState('')
  const [image, attach] = useState('')
  const [loading, read] = useState(false)
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [draft, preview] = useState<Drawing>()
  const [width, setWidth] = useState(390)
  const [index, select] = useState(0)
  const [title, rename] = useState(titles[0])
  const [action, label] = useState(actions[0])
  const [count, number] = useState(4)
  useEffect(() => {
    if (!AI || demo) return
    let live = true
    void request<Providers>('design/ai')
      .then((p) => {
        if (live) {
          setProviders(p)
          if (!p.deepseek) choose('openai')
        }
      })
      .catch((e) => {
        if (live) fail(errorMessage(e))
      })
    return () => {
      live = false
    }
  }, [demo, AI])
  const layout = AI
    ? draft
    : wireframe(
        templates[index],
        title.trim() || titles[index],
        width,
        action.trim() || actions[index],
        count,
      )
  const layers = layout ? compose(layout, width, page, center, rows) : []
  async function load(file: File) {
    if (loading || pending) return
    read(true)
    fail('')
    attach('')
    preview(undefined)
    try {
      attach(await screenshot(file))
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      read(false)
    }
  }
  async function generate() {
    if (!providers?.[provider] || pending || loading) return
    wait(true)
    fail('')
    preview(undefined)
    try {
      const result = await request<Drawing>('design/files/' + fileId + '/generate', 'POST', {
        prompt: prompt.trim() || 'Reconstruct the supplied screen as editable layers.',
        mode,
        provider,
        width,
        ...(image ? { image } : {}),
      })
      preview(result)
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div
      className="dsp-pad dsp-stack"
      onPaste={(e) => {
        if (AI && e.clipboardData.files[0]) {
          e.preventDefault()
          void load(e.clipboardData.files[0])
        }
      }}
    >
      <div className="dsp-columns">
        <div className="dsp-stack">
          {AI ? (
            <>
              <div className="dsp-line">
                <label className="dsp-field" style={{ flex: 1 }}>
                  Provider
                  <select
                    value={provider}
                    disabled={pending}
                    onChange={(e) => choose(e.target.value as Provider)}
                  >
                    <option value="deepseek" disabled={providers && !providers.deepseek}>
                      DeepSeek Flash
                    </option>
                    <option value="openai" disabled={providers && !providers.openai}>
                      OpenAI
                    </option>
                  </select>
                </label>
                <label className="dsp-field">
                  Output
                  <select
                    value={mode}
                    disabled={pending}
                    onChange={(e) => {
                      setMode(e.target.value)
                      preview(undefined)
                    }}
                  >
                    <option value="design">UI design</option>
                    <option value="wireframe">Wireframe</option>
                  </select>
                </label>
              </div>
              <label className="dsp-field">
                Describe one screen
                <textarea
                  value={prompt}
                  maxLength={2000}
                  rows={4}
                  placeholder={samples[0]}
                  disabled={pending}
                  onChange={(e) => {
                    type(e.target.value)
                    preview(undefined)
                  }}
                />
              </label>
              {!prompt && (
                <div className="dsp-line">
                  {['Sign in', 'Dashboard', 'Travel'].map((s, i) => (
                    <button
                      className="secondary"
                      key={s}
                      disabled={pending}
                      onClick={() => type(samples[i])}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {image ? (
                <div className="dsp-line">
                  <img
                    width={55}
                    style={{ maxHeight: 70, objectFit: 'contain' }}
                    alt="Reference screenshot"
                    src={image}
                  />
                  Screenshot attached
                  <button
                    disabled={pending}
                    className="icon-btn"
                    aria-label="Remove screenshot"
                    onClick={() => {
                      attach('')
                      preview(undefined)
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <label className="dsp-field">
                  Upload or paste a screenshot (optional)
                  <input
                    type="file"
                    disabled={loading || pending}
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      if (e.target.files?.[0]) void load(e.target.files[0])
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </>
          ) : (
            <>
              <label className="dsp-field">
                Screen type
                <select
                  value={index}
                  onChange={(e) => {
                    const n = +e.target.value
                    select(n)
                    rename(titles[n])
                    label(actions[n])
                  }}
                >
                  {templates.map((t, i) => (
                    <option key={t} value={i}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="dsp-field">
                Heading
                <input maxLength={38} value={title} onChange={(e) => rename(e.target.value)} />
              </label>
              <label className="dsp-field">
                Button label
                <input maxLength={18} value={action} onChange={(e) => label(e.target.value)} />
              </label>
              {index > 0 && (
                <label className="dsp-field">
                  Items · {count}
                  <input
                    type="range"
                    min={1}
                    max={8}
                    value={count}
                    onChange={(e) => number(+e.target.value)}
                  />
                </label>
              )}
            </>
          )}
          <label className="dsp-field">
            Frame size
            <select
              disabled={pending}
              value={width}
              onChange={(e) => {
                setWidth(+e.target.value)
                preview(undefined)
              }}
            >
              <option value={390}>Phone · 390 px</option>
              <option value={820}>Tablet · 820 px</option>
              <option value={1440}>Desktop · 1440 px</option>
            </select>
          </label>
          {AI && (
            <>
              {demo ? (
                <p className="dsp-muted">
                  Sign in with a verified account to generate a design. Wireframe Designer also works in
                  the demo.
                </p>
              ) : providers && !providers[provider] ? (
                <p className="dsp-muted">
                  No AI providers configured. Use Wireframe Designer to start locally.
                </p>
              ) : (
                <p className="dsp-muted">
                  Generate sends your prompt and any attached screenshot to{' '}
                  {provider === 'deepseek' ? 'DeepSeek' : 'OpenAI'}. Leave out private data. Provider
                  usage may incur charges.
                </p>
              )}
              <button
                className="primary"
                disabled={
                  demo || !providers?.[provider] || pending || loading || (!prompt.trim() && !image)
                }
                onClick={() => void generate()}
              >
                <Sparkles size={15} />{' '}
                {pending ? 'Generating…' : draft ? 'Generate again' : 'Generate preview'}
              </button>
            </>
          )}
          {!AI && (
            <small className="dsp-muted">
              Build a layout locally. For custom screens from a prompt or screenshot, use AI Designer.
            </small>
          )}
        </div>
        <div className="dsp-stack">
          {layout ? (
            <>
              <Preview layers={layers} />
              <div className="dsp-muted">
                {width} × {layout.height} · {layers.length - 1} editable layers
              </div>
            </>
          ) : (
            <div className="dsp-stage" style={{ height: '100%', textAlign: 'center' }}>
              <div>
                {pending ? <LoaderCircle /> : <Sparkles />}
                <p>{pending ? 'Creating your layout…' : 'Preview your design here'}</p>
                <small className="dsp-muted">Add it to the canvas when you’re ready.</small>
              </div>
            </div>
          )}
        </div>
      </div>
      {error && (
        <div className="dsp-error" role="alert">
          {error}
        </div>
      )}
      <div className="dsp-actions">
        <button className="primary" disabled={!layout || pending} onClick={() => insert(layers)}>
          {AI ? 'Insert design' : 'Insert wireframe'}
        </button>
      </div>
    </div>
  )
}
