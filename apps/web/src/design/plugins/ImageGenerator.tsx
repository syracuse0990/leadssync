import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ImagePlus, LoaderCircle, Plus, Sparkles } from 'lucide-react'
import { request } from '../../api'
import { errorMessage } from '../../workspace'
import type { PluginProps } from './context'
import './image-generator.css'

const ideas = [
  {
    name: 'Hero image',
    size: '1536x1024',
    transparent: false,
    prompt:
      'A quiet mountain lake at sunrise with layered indigo hills. Wide landscape, soft grain, clear sky on the left for a headline. No text.',
  },
  {
    name: 'App icon',
    size: '1024x1024',
    transparent: true,
    prompt:
      'A single stylized hummingbird in flight, cut from overlapping emerald and blue paper shapes. Clean silhouette, centered, generous padding. No text.',
  },
  {
    name: 'Product',
    size: '1024x1536',
    transparent: false,
    prompt:
      'An ivory ceramic coffee mug on a pale sage pedestal. Editorial product photo, warm morning light, soft shadow. No lettering.',
  },
]
const prefix = 'data:image/png;base64,'
type Preview = { image: string; size: string; transparent: boolean }
async function decodePreview(image: string, size: string) {
  if (!image?.startsWith(prefix) || image.length > 14 * 1024 * 1024)
    throw Error('The image response was invalid.')
  const img = new Image()
  img.src = image
  try {
    await img.decode()
  } catch {
    throw Error('The generated image could not be opened.')
  }
  if (img.naturalWidth + 'x' + img.naturalHeight !== size)
    throw Error('The generated image has an unexpected size.')
}

export default function ImageGenerator({ demo, fileId, place, onGenerating }: PluginProps) {
  const [ready, enable] = useState<boolean>()
  const [prompt, type] = useState('')
  const [size, resize] = useState('1024x1024')
  const [quality, choose] = useState('medium')
  const [transparent, cutOut] = useState(false)
  const [preview, show] = useState<Preview>()
  const [issue, report] = useState('')
  const [working, work] = useState<'generating' | 'inserting'>()
  const live = useRef(false)
  const stage = useRef<HTMLDivElement>(null)
  const generating = working === 'generating'
  useEffect(() => {
    live.current = true
    let active = true
    if (!demo)
      void request<{ openai: boolean }>('design/ai')
        .then(({ openai }) => {
          if (active) enable(openai)
        })
        .catch((e) => {
          if (active) report(errorMessage(e))
        })
    return () => {
      active = false
      live.current = false
    }
  }, [demo])
  useEffect(() => {
    if (!generating) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [generating])
  const canGenerate = !!ready && !!prompt.trim() && !working
  async function generate() {
    if (!canGenerate) return
    work('generating')
    report('')
    onGenerating?.(true)
    try {
      const { image } = await request<{ image: string }>(
        'design/files/' + fileId + '/images/generate',
        'POST',
        { prompt: prompt.trim(), size, quality, transparent },
      )
      if (!live.current) return
      await decodePreview(image, size)
      if (!live.current) return
      show({ image, size, transparent })
      if (window.innerWidth <= 700)
        requestAnimationFrame(() => stage.current?.scrollIntoView({ block: 'nearest' }))
    } catch (e) {
      if (live.current) report(errorMessage(e))
    } finally {
      if (live.current) {
        work(undefined)
        onGenerating?.(false)
      }
    }
  }
  async function insert() {
    if (!preview || working) return
    work('inserting')
    report('')
    try {
      const raw = atob(preview.image.slice(prefix.length))
      const bytes = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
      await place(new File([bytes], 'Generated image', { type: 'image/png' }))
    } catch (e) {
      report(errorMessage(e))
    } finally {
      work(undefined)
    }
  }
  return (
    <div className="dsp-pad dsp-columns ig-generator">
      <section className="dsp-stack">
        <div className="ig-provider">
          <Sparkles size={15} />
          OpenAI <span>GPT Image 2.6 Sunburst</span>
        </div>
        <label className="dsp-field">
          <span className="ig-prompt">
            Describe your image <small>{prompt.length} / 2,000</small>
          </span>
          <textarea
            aria-label="Image prompt"
            maxLength={2000}
            rows={5}
            placeholder="A product, scene or illustration. Include the style, lighting and composition…"
            value={prompt}
            disabled={!!working}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <div className="ig-ideas">
          {ideas.map((idea) => (
            <button
              key={idea.name}
              disabled={!!working}
              title={idea.prompt}
              onClick={() => {
                type(idea.prompt)
                resize(idea.size)
                cutOut(idea.transparent)
              }}
            >
              {idea.name}
            </button>
          ))}
        </div>
        <div className="ig-selects">
          <label className="dsp-field">
            Image size
            <select
              aria-label="Image size"
              value={size}
              disabled={!!working}
              onChange={(e) => resize(e.target.value)}
            >
              <option value="1024x1024">Square · 1024 × 1024</option>
              <option value="1536x1024">Wide · 1536 × 1024</option>
              <option value="1024x1536">Tall · 1024 × 1536</option>
            </select>
          </label>
          <label className="dsp-field">
            Image quality
            <select
              aria-label="Image quality"
              value={quality}
              disabled={!!working}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
        <label className="ig-background">
          <input
            type="checkbox"
            checked={transparent}
            disabled={!!working}
            onChange={(e) => cutOut(e.target.checked)}
          />
          Transparent background
        </label>
        <button className="primary" onClick={() => void generate()} disabled={!canGenerate}>
          {generating ? (
            <>
              <LoaderCircle className="ig-spinner" size={16} />
              Generating…
            </>
          ) : (
            <>
              <Sparkles size={16} />
              Generate image
            </>
          )}
        </button>
        <p className="dsp-muted">
          {demo
            ? 'Sign in and open a workspace file to generate images.'
            : ready === false
              ? 'OpenAI image generation is unavailable. Ask your administrator to configure OpenAI.'
              : 'Only the prompt and settings go to OpenAI. Leave out private data. Each generation may incur a charge.'}
        </p>
        {issue && (
          <p className="dsp-error" role="alert">
            {issue}
          </p>
        )}
      </section>
      <div className="ig-result" ref={stage}>
        <div
          className={'ig-stage' + ((preview?.transparent ?? transparent) ? ' ig-checkers' : '')}
          aria-busy={generating}
        >
          {generating ? (
            <div className="ig-state" role="status">
              <LoaderCircle className="ig-spinner" size={28} />
              <b>Creating your image</b>
              <span>Keep this window open. This can take a few minutes.</span>
            </div>
          ) : preview ? (
            <img alt="Generated preview" src={preview.image} />
          ) : (
            <div className="ig-state">
              <div className="ig-art">
                <ImagePlus size={30} strokeWidth={1.45} />
              </div>
              <b>Image preview</b>
              <span>Review the PNG before adding it to your canvas.</span>
            </div>
          )}
        </div>
        <div className="ig-footer">
          {preview ? (
            <>
              <small>{preview.size.replace('x', ' × ')} · PNG</small>
              <a
                aria-label="Download PNG"
                title="Download PNG"
                className="icon-btn"
                href={preview.image}
                download="Generated image.png"
              >
                <ArrowDownToLine size={16} />
              </a>
            </>
          ) : (
            <small>PNG · {size.replace('x', ' × ')}</small>
          )}
          <button className="primary" disabled={!preview || !!working} onClick={() => void insert()}>
            <Plus size={15} />
            {working === 'inserting' ? 'Inserting…' : 'Insert image'}
          </button>
        </div>
      </div>
    </div>
  )
}
