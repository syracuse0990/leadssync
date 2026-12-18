import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Blend,
  Check,
  CodeXml,
  Contrast,
  Film,
  ImagePlus,
  Images,
  LayoutDashboard,
  LetterText,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  PanelTop,
  PenTool,
  ScanLine,
  Search,
  Shapes,
  Smartphone,
  Sparkles,
  Spline,
  SquareDashed,
  WandSparkles,
  X,
} from 'lucide-react'
import type { PluginProps } from './context'
import './plugins.css'

const imports = import.meta.glob<{ default: ComponentType<PluginProps> }>(
  './{Assets,Styles,Motion,Generate,ImageGenerator,Html}.tsx',
)
const plugin = (id: string) => lazy(imports['./' + id + '.tsx'])
const asset = plugin('Assets'),
  style = plugin('Styles'),
  motion = plugin('Motion'),
  generate = plugin('Generate'),
  imageGenerator = plugin('ImageGenerator'),
  html = plugin('Html')
const groups = ['Create', 'Assets', 'Effects', 'Workflow'] as const
const tools = [
  [
    'wireframe',
    'Wireframe Designer',
    'Assemble an editable screen',
    LayoutDashboard,
    generate,
    0,
    'layout',
  ],
  [
    'ai',
    'AI Designer',
    'Start from a prompt or screenshot',
    Sparkles,
    generate,
    0,
    'codia ai design deepseek',
  ],
  [
    'image',
    'Image generator',
    'Create a PNG with OpenAI Sunburst',
    ImagePlus,
    imageGenerator,
    0,
    'openai gpt-image-2.6-sunburst ai photos artwork generate images transparent',
  ],
  ['html', 'HTML to Design', 'Turn markup into layers', CodeXml, html, 0, 'web'],
  [
    'motion',
    'Motion',
    'Keyframes, preview and export',
    Film,
    motion,
    0,
    'video mp4 gif svg animate animation',
  ],
  ['icons', 'Icons', 'Search the vector library', Shapes, asset, 1, 'iconify iconnify lucide'],
  [
    'photos',
    'Photos',
    'Unsplash, Freepik and uploads',
    Images,
    asset,
    1,
    'unsplash freepik image stock',
  ],
  [
    'illustrations',
    'Illustrations',
    'Build scenes from editable shapes',
    PenTool,
    asset,
    1,
    'storyset story set',
  ],
  ['lorem', 'Lorem Ipsum', 'Generate placeholder copy', LetterText, asset, 1, 'text content'],
  ['background', 'Remove background', 'Cut out an image locally', ScanLine, asset, 2, 'transparent'],
  ['mockups', 'Mockup Studio', 'Present a design in a device', Smartphone, asset, 2, 'artboard studio'],
  ['skew', 'Skew', 'Angle artwork on either axis', PanelTop, style, 2, 'slant transform'],
  [
    'overlay',
    'Color overlay',
    'Tint artwork without replacing it',
    PaintBucket,
    style,
    2,
    'blend color',
  ],
  ['flow', 'Autoflow', 'Connect layers with arrows', Spline, style, 3, 'flowchart diagram prototype'],
  ['presets', 'Style presets', 'Apply a ready-made look', WandSparkles, style, 3, 'canned style'],
  ['styler', 'Styler', 'Reuse styles and replace colors', Paintbrush, style, 3, 'palette'],
  ['contrast', 'Contrast', 'Check readability and find a fix', Contrast, style, 3, 'accessibility wcag'],
] as const

export default function Plugins(props: Omit<PluginProps, 'tool'>) {
  const [active, open] = useState<string>()
  const [filter, set] = useState('')
  const [group, select] = useState(-1)
  const current = tools.find((t) => t[0] === active)
  const view = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const generating = useRef(false)
  function canLeave() {
    return (
      !generating.current ||
      window.confirm(
        'Leave image generation? You will lose the preview and OpenAI may still charge for this request.',
      )
    )
  }
  const [message, inform] = useState('')
  const [last, remember] = useState(() => {
    try {
      return localStorage.getItem('ls.design.plugin')
    } catch {
      return ''
    }
  })
  useLayoutEffect(() => {
    const modal = view.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0
    if (!active && window.innerWidth > 650) search.current?.focus()
    if (active) view.current?.querySelector('button')?.focus()
  }, [active])
  function choose(id?: string) {
    if (!canLeave()) return
    generating.current = false
    inform('')
    open(id)
    if (id) {
      remember(id)
      try {
        localStorage.setItem('ls.design.plugin', id)
      } catch {
        /* optional preference */
      }
    }
  }
  const shown = tools.filter(
    ([id, name, desc, , , category, tags]) =>
      (group < 0 || category === group) &&
      [id, name, desc, tags].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const Tool = current?.[4]
  const Icon = current?.[3] ?? Blend
  const previous = tools.find((t) => t[0] === last)
  return (
    <dialog
      ref={view}
      className="ds-plugins"
      aria-label={current?.[1] ?? 'Plugins'}
      onCancel={(e) => {
        e.preventDefault()
        if (current) choose()
        else props.close()
      }}
    >
      <header>
        {current ? (
          <button
            className="icon-btn"
            title="All plugins"
            aria-label="All plugins"
            onClick={() => choose()}
          >
            <ArrowLeft size={18} />
          </button>
        ) : null}
        <Icon size={18} />
        <h2>{current?.[1] ?? 'Plugins'}</h2>
        <span className="spacer" />
        {props.picked.length > 0 && (
          <small className="dsp-selected">
            <MousePointer2 size={13} />
            {props.picked.length === 1 ? props.picked[0].name : props.picked.length + ' selected'}
          </small>
        )}
        <button
          onClick={() => {
            if (canLeave()) props.close()
          }}
          aria-label="Close plugins"
          className="icon-btn"
        >
          <X size={19} />
        </button>
      </header>
      {message && (
        <button className="dsp-notice" onClick={() => inform('')}>
          <Check size={14} /> {message}
        </button>
      )}
      <div ref={content} className="dsp-content">
        {Tool ? (
          <Suspense
            fallback={
              <p className="dsp-pad" role="status">
                Opening {current[1]}…
              </p>
            }
          >
            <Tool
              key={active}
              {...props}
              tool={current[0]}
              notify={inform}
              onGenerating={(busy) => {
                generating.current = busy
              }}
            />
          </Suspense>
        ) : (
          <div className="dsp-home">
            <div className="dsp-search">
              <Search size={17} />
              <input
                ref={search}
                aria-label="Search plugins"
                placeholder="Search plugins"
                value={filter}
                onChange={(e) => {
                  set(e.target.value)
                  select(-1)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && shown.length) choose(shown[0][0])
                }}
              />
              {filter && (
                <button aria-label="Clear search" onClick={() => set('')}>
                  <X size={15} />
                </button>
              )}
            </div>
            <div className="dsp-tabs">
              {['All', ...groups].map((s, i) => (
                <button
                  key={s}
                  aria-pressed={group === i - 1}
                  onClick={() => {
                    select(i - 1)
                    set('')
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="dsp-catalog">
              {shown.map(([id, name, desc, Shape, , ,], i) => (
                <button key={id} aria-label={name} onClick={() => choose(id)}>
                  <i data-tone={shown[i][5]}>
                    <Shape size={19} />
                  </i>
                  <span>
                    <b>{name}</b>
                    <small>{desc}</small>
                  </span>
                </button>
              ))}
            </div>
            {!shown.length && <p className="dsp-empty">No matching plugins. Try “icons” or “motion”.</p>}
          </div>
        )}
      </div>
      {!current && (
        <footer>
          {previous ? (
            <button onClick={() => choose(previous[0])}>
              Reopen {previous[1]} <ArrowUpRight size={13} />
            </button>
          ) : (
            <span>{tools.length} built-in tools</span>
          )}
          <span className="spacer" />
          <SquareDashed size={14} /> Shift P
        </footer>
      )}
    </dialog>
  )
}
