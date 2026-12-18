import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Circle,
  CircleHelp,
  Cloud,
  Component,
  Copy,
  Ellipsis,
  Frame,
  Grid2X2,
  Group,
  Hand,
  ImagePlus,
  Layers3,
  Link2,
  MessageSquare,
  Minus,
  MousePointer2,
  Play,
  Plus,
  Puzzle,
  Redo2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import type { LeaveGuard } from '../useAppRoute'
import { Modal, Popover } from '../ui'
import { errorMessage } from '../workspace'
import type { Apply, Layer, Scene, StudioFile, StudioProject, Tool } from './types'
import type { Point } from './engine'
import type { StudioStorage } from './storage'
import type { ArtDocument } from './document'
import {
  ancestors,
  bounds,
  branch,
  center,
  children,
  duplicate,
  frameAt,
  layer,
  locked,
  move,
  roots,
  uid,
  wrap,
} from './scene'
import { exportPng, fetchImages } from './render'
import { useDocument, usePresence } from './useDocument'
import Canvas, { type BoardHandle } from './Canvas'
import Layers from './Layers'
import Inspector from './Inspector'
import { Present } from './Present'
import './editor.css'
import './mirror.css'
import { useBroadcast } from './mirror'
import type { PreviewLink } from '../routes'
import { devices } from './types'

const Plugins = lazy(() => import('./plugins/Plugins'))
const SharePreview = lazy(() => import('./SharePreview'))
const MakeBuilder = lazy(() => import('./make/MakeBuilder'))
const FrameBuilder = lazy(() => import('./ai-frame/FrameBuilder'))

interface Props {
  project: StudioProject
  initial: StudioFile
  storage: StudioStorage
  doc: ArtDocument
  author: string
  guard: LeaveGuard
  close: () => void
}
const tools = [
  ['select', 'Move', 'V', MousePointer2],
  ['hand', 'Hand', 'H', Hand],
  ['frame', 'Frame', 'F', Frame],
  ['rect', 'Rectangle', 'R', Square],
  ['ellipse', 'Ellipse', 'O', Circle],
  ['line', 'Line', 'L', Minus],
  ['arrow', 'Arrow', 'Shift L', ArrowUpRight],
  ['text', 'Text', 'T', Type],
  ['comment', 'Comment', 'C', MessageSquare],
] as const
const actions = [
  ['duplicate', 'Duplicate', 'Ctrl D'],
  ['group', 'Group', 'Ctrl G'],
  ['ungroup', 'Ungroup', 'Ctrl Shift G'],
  ['layout', 'Auto layout', 'Shift A'],
  ['component', 'Create component', 'Ctrl Alt K'],
  ['front', 'Bring to front', ']'],
  ['back', 'Send to back', '['],
  ['remove', 'Delete', 'Del'],
]
const editingTarget = (element: EventTarget | null) =>
  element instanceof HTMLElement && !!element.closest('input,textarea,select,[contenteditable],dialog')

export default function Editor({ project, initial, storage, doc, author, guard, close }: Props) {
  const { scene, edit, undo, info, images, loaded, status, failure, lost, sync } = useDocument(
    initial,
    doc,
    storage,
    guard,
  )
  const [sheet, setPage] = useState(scene.pages[0].id)
  const page = scene.pages.find((p) => p.id === sheet)?.id ?? scene.pages[0].id
  const { peers, cursor } = usePresence(info.id, page, storage.demo || lost)
  const [selection, select] = useState<string[]>([])
  const [grid, toggle] = useState(false)
  const [tool, setTool] = useState<Tool>('select')
  const [hand, hold] = useState(false)
  const [zoom, scale] = useState(1)
  const [panel, openPanel] = useState<'layers' | 'properties'>()
  const [dialog, show] = useState<'help' | 'prototype' | 'comments' | 'plugins' | 'make' | 'frame'>()
  const [proto, tab] = useState(false)
  const [playing, markPlaying] = useState('')
  const [preview, share] = useState<PreviewLink>()
  const [room, broadcast] = useState<string>()
  const [pin, comment] = useState<Point & { id?: string }>()
  const [context, menu] = useState<Point>()
  const [msg, notify] = useState('')
  const [uploading, upload] = useState(false)
  const clipboard = useRef<{ rows: Layer[]; ids: string[] } | undefined>(undefined)
  const stage = useRef<BoardHandle>(null)
  const input = useRef<HTMLInputElement>(null)
  const rows = scene.layers.filter((l) => l.page === page)
  const ids = selection.filter((id) => rows.some((l) => l.id === id))
  const picked = roots(rows, ids)
  const frames = children(rows).filter((l) => l.kind === 'frame' && !l.hidden)
  const sheetInfo = scene.pages.find((p) => p.id === page)!
  const pickedFrame = picked[0] ? (ancestors(rows, picked[0]).at(-1)?.id ?? picked[0].id) : ''
  const chosen = frames.find((f) => f.id === pickedFrame)
  const first = frames.find((f) => f.id === sheetInfo.startFrame) ?? chosen ?? frames[0]
  const activeFrame = (dialog === 'prototype' && playing) || chosen?.id || first?.id || ''
  const mirrorProblem = useBroadcast(info.id, storage.demo, page, activeFrame, lost ? undefined : room)
  function mirror(frame = activeFrame, device: string = sheetInfo.device ?? 'none') {
    if (!frame && !room) {
      notify('Add a frame to mirror this page.')
      return
    }
    const id = room ?? uid()
    broadcast(id)
    share({ mode: 'mirror', page, frame, room: id, device: devices.find((d) => d === device) ?? 'none' })
  }
  const fixed = picked.some((l) => locked(rows, l))
  const loc = () => stage.current?.center() ?? { x: 0, y: 0 }
  const focus = (keys: string[]) => stage.current?.focus(keys)
  const apply: Apply = (action, keys) => {
    try {
      edit(action)
      if (keys) select(keys)
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  function goPage(id: string) {
    select([])
    setPage(id)
    setTool('select')
    openPanel(undefined)
  }
  function chooseTool(next: Tool) {
    openPanel(undefined)
    menu(undefined)
    setTool(next)
    if (next === 'frame') select([])
  }
  function aiFrame() {
    chooseTool('select')
    show('frame')
  }
  function preset(name: string, w: number, h: number) {
    const p = loc()
    const x = frames.length ? Math.max(...frames.map((l) => l.x + l.w)) + 90 : Math.round(p.x - w / 2)
    const y = frames[0]?.y ?? Math.round(p.y - h / 2)
    const item = layer(
      'frame',
      page,
      { x, y, w, h },
      { name: name + ' ' + (frames.length + 1), order: scene.layers.length },
    )
    apply((s) => s.layers.push(item), [item.id])
    chooseTool('select')
    requestAnimationFrame(() => focus([item.id]))
  }
  function instance(main: Layer) {
    const p = loc()
    const parent = frameAt(rows, p, [main.id, ...branch(rows, main.id).map((l) => l.id)])
    const copy = layer(
      main.kind,
      page,
      { x: Math.round(p.x - main.w / 2), y: Math.round(p.y - main.h / 2), w: main.w, h: main.h },
      {
        name: main.name + ' instance',
        source: main.id,
        order: scene.layers.length,
        parent: parent?.id ?? '',
      },
    )
    if (parent && ancestors(rows, parent).some((l) => l.component)) copy.parent = ''
    apply((s) => s.layers.push(copy), [copy.id])
    chooseTool('select')
  }
  function command(cmd: string) {
    menu(undefined)
    const mutable = picked.length && !fixed
    if (!mutable && cmd !== 'paste') return
    const row = picked[0]
    if (cmd === 'instance') {
      instance(row)
      return
    }
    if (cmd === 'copy') {
      clipboard.current = { rows: structuredClone(rows), ids }
      notify('Layers copied')
      return
    }
    apply((s: Scene) => {
      const list = roots(s.layers, ids)
      const current = list[0]
      switch (cmd) {
        case 'duplicate': {
          const whole = list.every((l) => l.kind === 'frame' && !l.parent)
          const copies = duplicate(s, list, whole ? 0 : 20)
          if (whole) {
            const dx = Math.max(...frames.map((l) => l.x + l.w)) + 90 - bounds(list).x
            for (const l of s.layers.filter((v) => copies.includes(v.id)))
              move(s.layers, l, l.x + dx, l.y)
            requestAnimationFrame(() => focus([]))
          }
          select(copies)
          break
        }
        case 'paste': {
          const clip = clipboard.current
          if (!clip) return
          const draft = { ...s, layers: clip.rows.slice() }
          const cloned = duplicate(draft, roots(clip.rows, clip.ids), 24, page)
          const pasted = draft.layers.slice(clip.rows.length)
          const middle = center(bounds(pasted)),
            p = loc()
          for (const l of pasted) {
            l.order = s.layers.length
            if (cloned.includes(l.id)) l.parent = ''
            l.x += Math.round(p.x - middle.x)
            l.y += Math.round(p.y - middle.y)
            s.layers.push(l)
          }
          select(cloned)
          break
        }
        case 'remove': {
          const gone = new Set(list.flatMap((l) => [l.id, ...branch(s.layers, l.id).map((n) => n.id)]))
          if (s.layers.some((l) => gone.has(l.source) && !gone.has(l.id)))
            throw Error('Detach instances before deleting their main component.')
          s.layers = s.layers.filter((l) => !gone.has(l.id))
          select([])
          break
        }
        case 'front':
        case 'back':
          list.forEach((l, i) => {
            l.order = (cmd === 'front' ? 1 : -1) * s.layers.length + i
          })
          break
        case 'group':
          select([wrap(s, list, 'group').id])
          break
        case 'ungroup': {
          if (current.kind !== 'group' || current.source || current.component)
            throw Error('Select a regular group to ungroup it.')
          const contents = children(s.layers, current.id)
          contents.forEach((l) => (l.parent = current.parent))
          s.layers = s.layers.filter((l) => l.id !== current.id)
          select(contents.map((l) => l.id))
          break
        }
        case 'layout': {
          if (list.length === 1 && current.kind === 'frame' && !current.source) {
            current.flow = current.flow === 'free' ? 'row' : 'free'
            break
          }
          const b = bounds(list)
          select([wrap(s, list, 'frame', b.w > b.h ? 'row' : 'column').id])
          break
        }
        case 'component': {
          if (
            list.some((l) =>
              [l, ...ancestors(s.layers, l), ...branch(s.layers, l.id)].some(
                (item) => item.component || item.source,
              ),
            )
          )
            throw Error('Choose layers outside an existing component or instance.')
          const main = list.length === 1 ? current : wrap(s, list, 'group')
          main.component = true
          select([main.id])
          notify('Component added to Assets')
          break
        }
        case 'detach': {
          const main = s.layers.find((l) => l.id === current.source)
          if (!main) break
          const [id] = duplicate(s, [main], 0, page)
          const copy = s.layers.find((l) => l.id === id)!
          copy.parent = current.parent
          copy.component = false
          move(s.layers, copy, current.x, current.y)
          for (const child of branch(s.layers, copy.id)) {
            child.x = copy.x + ((child.x - copy.x) * current.w) / copy.w
            child.y = copy.y + ((child.y - copy.y) * current.h) / copy.h
            child.w = Math.max(1, (child.w * current.w) / copy.w)
            child.h = Math.max(1, (child.h * current.h) / copy.h)
          }
          copy.w = current.w
          copy.h = current.h
          copy.order = current.order
          s.layers = s.layers.filter((l) => l.id !== current.id)
          select([id])
          break
        }
      }
    })
  }
  async function place(file: File, p = loc(), plugin = false) {
    if (uploading) return
    upload(true)
    try {
      const image = await storage.upload(project.id, file)
      const bitmap = await storage.image(project.id, image)
      images.set(image, bitmap)
      const parent = frameAt(rows, p)
      const ratio = Math.min(
        1,
        (parent?.w ?? 720) / bitmap.naturalWidth,
        (parent?.h ?? 620) / bitmap.naturalHeight,
      )
      const w = Math.max(1, Math.round(bitmap.naturalWidth * ratio)),
        h = Math.max(1, Math.round(bitmap.naturalHeight * ratio))
      const item = layer(
        'image',
        page,
        { x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2), w, h },
        {
          image,
          fill: '',
          name: file.name.slice(0, 100) || 'Image',
          parent: parent?.id ?? '',
          order: scene.layers.length,
        },
      )
      apply((s) => s.layers.push(item), [item.id])
      chooseTool('select')
      if (plugin) show(undefined)
    } catch (e) {
      if (plugin) throw e
      notify(errorMessage(e))
    } finally {
      upload(false)
    }
  }
  async function download(multiplier: number) {
    try {
      await fetchImages(scene, storage, project.id, images)
      const blob = await exportPng(scene, page, ids, images, multiplier)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = (picked.length === 1 ? picked[0].name : info.name) + '.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2500)
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  const present = () => {
    if (!frames.length) {
      if (sheetInfo.make) share({ mode: 'make', page })
      else notify('Add a frame to preview this page.')
    } else {
      markPlaying(first.id)
      show('prototype')
    }
  }
  const addComment = (p: Point, id?: string) => {
    comment({ ...p, id })
    setTool('select')
  }
  useEffect(() => {
    if (!msg) return
    const timer = setTimeout(() => notify(''), 3400)
    return () => clearTimeout(timer)
  }, [msg])
  useEffect(() => {
    function copy(e: ClipboardEvent) {
      if (editingTarget(e.target) || document.querySelector('dialog[open]') || !ids.length || fixed)
        return
      e.preventDefault()
      command('copy')
      e.clipboardData?.setData('text/plain', picked.map((l) => l.text || l.name).join('\n'))
      e.clipboardData?.setData('application/x-leadssync-selection', info.id)
      if (e.type === 'cut') command('remove')
    }
    function paste(e: ClipboardEvent) {
      if (editingTarget(e.target) || document.querySelector('dialog[open]')) return
      const file = e.clipboardData?.files[0]
      if (file) {
        e.preventDefault()
        void place(file)
      } else if (
        clipboard.current &&
        e.clipboardData?.getData('application/x-leadssync-selection') === info.id
      ) {
        e.preventDefault()
        command('paste')
      } else {
        const text = e.clipboardData?.getData('text/plain')?.slice(0, 12000)
        if (text) {
          e.preventDefault()
          const p = loc()
          const item = layer(
            'text',
            page,
            { x: p.x - 125, y: p.y - 28, w: 250, h: Math.max(35, Math.ceil(text.length / 20) * 26) },
            {
              text,
              name: text.slice(0, 55),
              parent: frameAt(rows, p)?.id ?? '',
              order: scene.layers.length,
            },
          )
          apply((s) => s.layers.push(item), [item.id])
        }
      }
    }
    function key(e: KeyboardEvent) {
      if (editingTarget(e.target) || document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey
      if (ctrl && k === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
        return
      }
      if (ctrl && k === 'y') {
        e.preventDefault()
        undo(true)
        return
      }
      if (ctrl && k === 's') {
        e.preventDefault()
        void sync(true)
        return
      }
      if (ctrl && k === 'a') {
        e.preventDefault()
        select(
          children(rows)
            .filter((l) => !l.hidden && !l.locked)
            .map((l) => l.id),
        )
        return
      }
      if (ctrl && k === 'd') {
        e.preventDefault()
        command('duplicate')
        return
      }
      if (ctrl && k === 'g') {
        e.preventDefault()
        command(e.shiftKey ? 'ungroup' : 'group')
        return
      }
      if (ctrl && k === 'k' && e.altKey) {
        e.preventDefault()
        command('component')
        return
      }
      if (k === '+' || k === '=' || k === '-') {
        e.preventDefault()
        stage.current?.zoom(k === '-' ? 0.8 : 1.25)
        return
      }
      if (ctrl || e.altKey) return
      if (k === 'escape') {
        menu(undefined)
        setTool('select')
        select([])
        openPanel(undefined)
        return
      }
      if (k === ' ') {
        e.preventDefault()
        hold(true)
        return
      }
      if (k === '?') {
        show('help')
        return
      }
      if (k === 'p' && e.shiftKey) {
        e.preventDefault()
        show('plugins')
        return
      }
      if (k === 'i' && e.shiftKey) {
        e.preventDefault()
        aiFrame()
        return
      }
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault()
        command('remove')
        return
      }
      if (k === '[' || k === ']') {
        command(k === '[' ? 'back' : 'front')
        return
      }
      if (e.shiftKey && (k === '1' || k === '!' || k === '2' || k === '@')) {
        focus(k === '2' || k === '@' ? ids : [])
        return
      }
      if (e.shiftKey && k === 'a') {
        command('layout')
        return
      }
      if (k.startsWith('arrow') && !fixed && ids.length) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = k === 'arrowright' ? step : k === 'arrowleft' ? -step : 0,
          dy = k === 'arrowdown' ? step : k === 'arrowup' ? -step : 0
        apply((s) => roots(s.layers, ids).forEach((l) => move(s.layers, l, l.x + dx, l.y + dy)))
        return
      }
      const tool = tools.find((t) => t[2].toLowerCase() === (e.shiftKey ? 'shift ' : '') + k)
      if (tool) {
        e.preventDefault()
        chooseTool(tool[0])
      }
    }
    function release() {
      hold(false)
    }
    function up(e: KeyboardEvent) {
      if (e.code === 'Space') release()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    window.addEventListener('paste', paste)
    window.addEventListener('copy', copy)
    window.addEventListener('cut', copy)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      window.removeEventListener('paste', paste)
      window.removeEventListener('copy', copy)
      window.removeEventListener('cut', copy)
      window.removeEventListener('blur', release)
    }
  })
  const note = scene.notes.find((n) => n.id === pin?.id)
  const notes = scene.notes.filter((n) => n.page === page)
  if (lost)
    return (
      <div className="section-area flow">
        <h2>Design unavailable</h2>
        <p>Access has changed or the design was archived.</p>
        <button className="secondary" onClick={close}>
          Back to Design
        </button>
      </div>
    )
  return (
    <div className="ds-editor">
      <header className="ds-bar">
        <button
          className="icon-btn"
          onClick={close}
          title="Back to project"
          aria-label="Back to project"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="ds-path">
          <button onClick={close}>{project.name}</button>
          <ChevronRight size={14} />
          <strong title={info.name}>{info.name}</strong>
        </div>
        <button
          className={'ds-save' + (failure ? ' issue' : '')}
          onClick={() => void sync()}
          title={failure || 'Sync changes'}
        >
          <Cloud size={15} />
          <span role="status">{status}</span>
        </button>
        <span className="spacer" />
        {peers.length > 0 && (
          <span className="ds-online" title={peers.map((p) => p.name).join(', ')}>
            {peers.length + 1} here
          </span>
        )}
        <button
          className="icon-btn"
          aria-label="Undo"
          disabled={!doc.canUndo}
          title="Undo (Ctrl Z)"
          onClick={() => undo()}
        >
          <Undo2 size={17} />
        </button>
        <button
          className="icon-btn"
          aria-label="Redo"
          disabled={!doc.canRedo}
          title="Redo (Ctrl Shift Z)"
          onClick={() => undo(true)}
        >
          <Redo2 size={17} />
        </button>
        <button
          className="icon-btn ds-bar-extra"
          title="Comments"
          aria-label="Comments"
          onClick={() => show('comments')}
        >
          <MessageSquare size={17} />
        </button>
        <button
          className="icon-btn ds-bar-extra"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
          onClick={() => show('help')}
        >
          <CircleHelp size={17} />
        </button>
        {!storage.demo && (
          <button
            aria-label="Copy team link"
            className="icon-btn ds-team-link"
            title="Copy link for teammates with access"
            onClick={() =>
              void navigator.clipboard
                .writeText(location.origin + location.pathname)
                .then(() => notify('Link copied for teammates with access.'))
                .catch(() => notify('Copy the link from the address bar.'))
            }
          >
            <Link2 size={17} />
          </button>
        )}
        <button
          className={'ds-plug-button' + (room ? ' ds-mirror-active' : '')}
          title={room ? 'Manage live mirror' : 'Mirror on phone'}
          aria-label="Mirror on phone"
          onClick={() => mirror()}
        >
          <Smartphone size={16} />
          <span>{room ? 'Mirroring' : 'Mirror'}</span>
        </button>
        <button
          className="ds-plug-button"
          title="Plugins (Shift P)"
          aria-label="Plugins"
          onClick={() => {
            openPanel(undefined)
            menu(undefined)
            show('plugins')
          }}
        >
          <Puzzle size={16} />
          <span>Plugins</span>
        </button>
        <button
          className="ds-plug-button ds-make-button"
          aria-label="Make"
          title="Make an interactive app"
          onClick={() => {
            openPanel(undefined)
            show('make')
          }}
        >
          <Sparkles size={15} />
          <span>Make</span>
          {sheetInfo.make && <b />}
        </button>
        <button
          className="primary ds-play"
          aria-label="Present design"
          title="Present design"
          onClick={present}
        >
          <Play size={15} />
          <span>Present</span>
        </button>
      </header>
      {failure && (
        <button className="ds-issue" onClick={() => void sync()}>
          {failure} · Retry sync
        </button>
      )}
      <div className="ds-work">
        <div className={'ds-left' + (panel === 'layers' ? ' showing' : '')}>
          <Layers
            scene={scene}
            page={page}
            ids={ids}
            apply={apply}
            select={select}
            goPage={goPage}
            instance={instance}
            focus={focus}
          />
        </div>
        <div className="ds-space">
          <Canvas
            proto={proto}
            ref={stage}
            scene={scene}
            page={page}
            ids={ids}
            tool={tool}
            setTool={setTool}
            apply={apply}
            select={select}
            images={images}
            loaded={loaded}
            hand={hand}
            grid={grid}
            onZoom={scale}
            menu={menu}
            insert={place}
            comment={addComment}
            peers={peers}
            cursor={cursor}
          />
          <div className="ds-zoom">
            <button className="icon-btn" aria-label="Zoom out" onClick={() => stage.current?.zoom(0.8)}>
              <Minus size={14} />
            </button>
            <Popover
              label="Zoom options"
              className="ds-percent"
              trigger={Math.round(zoom * 100) + '%'}
              width={174}
            >
              {(hide) => (
                <>
                  <button
                    onClick={() => {
                      focus([])
                      hide()
                    }}
                  >
                    Fit all
                  </button>
                  <button
                    disabled={!ids.length}
                    onClick={() => {
                      focus(ids)
                      hide()
                    }}
                  >
                    Fit selection
                  </button>
                  <button
                    onClick={() => {
                      stage.current?.zoom(0)
                      hide()
                    }}
                  >
                    Actual size
                  </button>
                  <button
                    onClick={() => {
                      toggle(!grid)
                      hide()
                    }}
                  >
                    <Grid2X2 />
                    {grid ? 'Hide' : 'Show'} dot grid
                  </button>
                </>
              )}
            </Popover>
            <button className="icon-btn" aria-label="Zoom in" onClick={() => stage.current?.zoom(1.25)}>
              <Plus size={14} />
            </button>
          </div>
          <div className="ds-mobile-controls">
            <button
              className="icon-btn"
              title="Pages and layers"
              aria-label="Toggle layers"
              onClick={() => openPanel(panel === 'layers' ? undefined : 'layers')}
            >
              <Layers3 size={18} />
            </button>
            <button
              className="icon-btn"
              title="Properties"
              aria-label="Toggle properties"
              onClick={() => openPanel(panel === 'properties' ? undefined : 'properties')}
            >
              <SlidersHorizontal size={17} />
            </button>
          </div>
          {!rows.length && tool === 'select' && (
            <div className="ds-empty">
              <Frame size={28} />
              <strong>Start with a frame</strong>
              <span>Press F and drag, or choose a size.</span>
              <div>
                <button onClick={() => preset('Phone', 390, 844)}>Phone</button>
                <button onClick={() => preset('Desktop', 1440, 1024)}>Desktop</button>
              </div>
            </div>
          )}
          {tool !== 'select' && (
            <div className="ds-hint">
              {tool === 'comment'
                ? 'Click to leave a comment'
                : tool === 'hand'
                  ? 'Drag to pan'
                  : tool === 'text'
                    ? 'Click to type or drag a text box'
                    : 'Drag to draw · Shift to constrain'}
            </div>
          )}
          <div className="ds-toolbar" role="toolbar" aria-label="Design tools">
            {tools.map(([value, name, shortcut, Icon]) => (
              <button
                key={value}
                className="icon-btn"
                title={name + ' (' + shortcut + ')'}
                aria-label={name}
                aria-pressed={tool === value}
                onClick={() => chooseTool(value)}
              >
                <Icon />
              </button>
            ))}
            <input
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              ref={input}
              aria-label="Upload design image"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void place(file)
              }}
            />
            <button
              className="icon-btn"
              disabled={uploading}
              onClick={() => input.current?.click()}
              title="Insert image"
              aria-label="Insert image"
            >
              <ImagePlus />
            </button>
            <button
              className="icon-btn ds-ai-frame"
              onClick={aiFrame}
              aria-label="AI frame"
              title="Create a frame with AI (Shift I)"
              aria-keyshortcuts="Shift+I"
            >
              <Sparkles />
            </button>
            <Popover label="More design actions" trigger={<Ellipsis />} width={222}>
              {(hide) => (
                <>
                  <button
                    disabled={!ids.length || fixed}
                    onClick={() => {
                      command('duplicate')
                      hide()
                    }}
                  >
                    <Copy />
                    Duplicate
                  </button>
                  <button
                    disabled={!ids.length || fixed}
                    onClick={() => {
                      command('group')
                      hide()
                    }}
                  >
                    <Group />
                    Group layers
                  </button>
                  <button
                    disabled={!ids.length || fixed}
                    onClick={() => {
                      command('component')
                      hide()
                    }}
                  >
                    <Component />
                    Create component
                  </button>
                  <button
                    disabled={!ids.length || fixed}
                    onClick={() => {
                      command('remove')
                      hide()
                    }}
                  >
                    <Trash2 />
                    Delete
                  </button>
                  <hr />
                  <button
                    onClick={() => {
                      show('comments')
                      hide()
                    }}
                  >
                    <MessageSquare />
                    Comments
                  </button>
                  <button
                    onClick={() => {
                      show('help')
                      hide()
                    }}
                  >
                    <CircleHelp />
                    Keyboard shortcuts
                  </button>
                </>
              )}
            </Popover>
          </div>
        </div>
        {panel && (
          <button className="ds-veil" aria-label="Close panel" onClick={() => openPanel(undefined)} />
        )}
        <div className={'ds-right' + (panel === 'properties' ? ' showing' : '')}>
          <Inspector
            proto={proto}
            tab={(value) => {
              tab(value)
              if (value) chooseTool('select')
            }}
            mirror={() => mirror()}
            scene={scene}
            page={page}
            ids={ids}
            tool={tool}
            apply={apply}
            preset={preset}
            command={command}
            download={download}
            present={present}
          />
        </div>
      </div>
      {context && (
        <div
          className="ds-menu-bg"
          onPointerDown={() => menu(undefined)}
          onContextMenu={(e) => {
            e.preventDefault()
            menu(undefined)
          }}
        >
          <div
            className="popover"
            style={{
              width: 235,
              top: Math.max(5, Math.min(innerHeight - 356, context.y)),
              left: Math.max(5, Math.min(innerWidth - 243, context.x)),
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {actions.map(([key, label, hotkey]) => (
              <button key={key} disabled={!picked.length || fixed} onClick={() => command(key)}>
                {label}
                <span className="spacer" />
                <small>{hotkey}</small>
              </button>
            ))}
            <button
              onClick={() => {
                addComment(loc())
                menu(undefined)
              }}
            >
              Add comment
            </button>
          </div>
        </div>
      )}
      {(msg || uploading) && (
        <div className="toast" role="status">
          {uploading ? 'Adding image…' : msg}
        </div>
      )}
      {pin && (
        <Modal title={note ? 'Comment' : 'Add comment'} onClose={() => comment(undefined)}>
          {note ? (
            <div className="stack">
              <strong>{note.author}</strong>
              <p>{note.text}</p>
              <button
                className="secondary"
                onClick={() => {
                  apply((s) => {
                    s.notes.find((n) => n.id === note.id)!.resolved = !note.resolved
                  })
                  comment(undefined)
                }}
              >
                <Check />
                {note.resolved ? 'Reopen' : 'Resolve'}
              </button>
            </div>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                const text = String(new FormData(e.currentTarget).get('text') ?? '').trim()
                if (!text) return
                apply((s) =>
                  s.notes.push({
                    id: uid(),
                    x: pin.x,
                    y: pin.y,
                    author,
                    text,
                    at: new Date().toISOString(),
                    resolved: false,
                    page,
                  }),
                )
                comment(undefined)
              }}
            >
              <textarea
                required
                data-focus
                rows={4}
                name="text"
                placeholder="Leave feedback for your team"
                aria-label="Comment text"
                maxLength={2000}
              />
              <footer>
                <button className="primary">Post comment</button>
              </footer>
            </form>
          )}
        </Modal>
      )}
      {dialog === 'comments' && (
        <Modal title="Page comments" onClose={() => show(undefined)}>
          <div className="stack">
            {!notes.length && <p>Use the comment tool to pin feedback to this page.</p>}
            {notes.map((n) => (
              <button
                key={n.id}
                className="ds-note"
                onClick={() => {
                  show(undefined)
                  addComment(n, n.id)
                }}
              >
                <strong>{n.author}</strong> · {n.resolved ? 'Resolved' : 'Open'}
                <p>{n.text}</p>
              </button>
            ))}
            <button
              className="secondary"
              onClick={() => {
                show(undefined)
                chooseTool('comment')
              }}
            >
              Add comment
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title="Keyboard shortcuts" onClose={() => show(undefined)}>
          <div className="ds-help">
            {[
              ...tools.map(([, name, k]) => [name, k]),
              ...actions.map(([, name, k]) => [name, k]),
              ['Fit all', 'Shift 1'],
              ['Plugins', 'Shift P'],
              ['AI frame', 'Shift I'],
              ['Fit selection', 'Shift 2'],
              ['Pan', 'Space + drag'],
              ['Zoom', 'Ctrl + scroll'],
              ['Undo / redo', 'Ctrl Z / Ctrl Shift Z'],
            ].map(([name, k]) => (
              <div key={name}>
                {name}
                <kbd>{k}</kbd>
              </div>
            ))}
          </div>
          <p>
            Shift-click to select multiple layers. Hold Alt while moving to bypass snapping. On Mac use ⌘
            for Ctrl.
          </p>
        </Modal>
      )}
      {dialog === 'plugins' && (
        <Suspense fallback={<span className="ds-hint">Opening plugins…</span>}>
          <Plugins
            {...{ scene, page, picked, rows, images, apply, notify }}
            demo={storage.demo}
            fileId={info.id}
            center={loc()}
            close={() => show(undefined)}
            place={(file) => place(file, loc(), true)}
            insert={(layers, selected) => {
              if (!layers.length) return
              const top =
                selected ?? layers.filter((l) => !layers.some((v) => v.id === l.parent)).map((l) => l.id)
              apply((s) => {
                for (const item of layers) {
                  item.order = s.layers.length
                  s.layers.push(item)
                }
              }, top)
              show(undefined)
              chooseTool('select')
              if (layers.some((l) => l.kind === 'frame') || bounds(layers).w > 540)
                requestAnimationFrame(() => focus(top))
            }}
          />
        </Suspense>
      )}
      {dialog === 'frame' && (
        <Suspense fallback={<span className="ds-hint">Opening AI frame…</span>}>
          <FrameBuilder
            key={page}
            {...{ scene, page, images, frames, rows }}
            selected={picked.length === 1 ? chosen : undefined}
            demo={storage.demo}
            fileId={info.id}
            center={loc()}
            close={() => show(undefined)}
            commit={(change, id, connected) => {
              edit(change)
              select([id])
              show(undefined)
              chooseTool('select')
              notify(
                connected
                  ? 'Frame ready. Use Present to try the links.'
                  : 'Frame ready. Select a layer to edit it.',
              )
              requestAnimationFrame(() => focus([id]))
            }}
          />
        </Suspense>
      )}
      {dialog === 'make' && (
        <Suspense fallback={<span className="ds-hint">Opening Make…</span>}>
          <MakeBuilder
            key={page}
            scene={scene}
            sheet={sheetInfo}
            images={images}
            frames={frames}
            selected={chosen?.id}
            demo={storage.demo}
            fileId={info.id}
            close={() => show(undefined)}
            onShare={() => share({ mode: 'make', page })}
            status={status}
            save={(value) =>
              edit((s) => {
                const target = s.pages.find((p) => p.id === page)
                if (target) target.make = value
              })
            }
          />
        </Suspense>
      )}
      {dialog === 'prototype' && (
        <Present
          duration={scene.pages.find((p) => p.id === page)?.motionMs}
          layers={scene.layers}
          frames={frames}
          start={first?.id ?? ''}
          device={sheetInfo.device}
          onFrame={markPlaying}
          share={mirror}
          make={sheetInfo.make ? () => share({ mode: 'make', page }) : undefined}
          images={images}
          close={() => show(undefined)}
        />
      )}
      {preview && (
        <Suspense>
          <SharePreview
            file={info.id}
            demo={storage.demo}
            preview={preview}
            problem={preview.mode === 'mirror' ? mirrorProblem : undefined}
            close={() => share(undefined)}
            stop={
              preview.mode === 'mirror'
                ? () => {
                    broadcast(undefined)
                    share(undefined)
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </div>
  )
}
