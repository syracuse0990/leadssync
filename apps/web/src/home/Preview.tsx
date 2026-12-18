import { useState, useRef, useLayoutEffect, type ReactNode } from 'react'
import {
  ArrowDownUp,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesGantt,
  ChevronDown,
  Columns3,
  Ellipsis,
  Filter,
  Globe,
  LayoutDashboard,
  LayoutGridPlus,
  List,
  Megaphone,
  Palette,
  Plus,
  Smartphone,
  Star,
} from 'lucide-react'
import { Board } from '../Board'
import { Avatar } from '../shared'
import { sampleWorkspace } from '../demo'
import { CalendarView, ListView, TimelineView } from '../views'
import '../sidebar-navigation.css'

const views = { Board: Columns3, List, Timeline: ChartNoAxesGantt, Calendar: CalendarDays }
type View = keyof typeof views
const alt = { List: ListView, Timeline: TimelineView, Calendar: CalendarView }
const projectIcons = [Globe, Smartphone, Palette, Megaphone]

export function PreviewSidebar({ children }: { children: ReactNode }) {
  return (
    <div className="hp-navshot" aria-hidden="true">
      <span className="hp-shotlogo">
        <img width="29" src="/logo.svg" alt="" />
        LeadsSync
      </span>
      <span>
        <LayoutDashboard size={18} />
        Dashboard
      </span>
      <div className="workspace-toggle">
        <span className="workspace-tile">
          <LayoutGridPlus size={18} />
        </span>
        <span className="workspace-caption">
          Workspace
          <small>Tools, reports &amp; settings</small>
        </span>
        <ChevronDown size={16} className="workspace-chevron" />
      </div>
      {children}
    </div>
  )
}

export function Preview({
  open,
  snapshot,
}: {
  open: () => void
  snapshot?: ReturnType<typeof sampleWorkspace>
}) {
  const [example] = useState(sampleWorkspace)
  const data = snapshot ?? example
  const [view, select] = useState<View>('Board')
  const frame = useRef<HTMLDivElement>(null)
  const [scale, resize] = useState(1)
  useLayoutEffect(() => {
    const el = frame.current!
    const obs = new ResizeObserver(([entry]) => {
      resize(entry.contentRect.width / (entry.contentRect.width < 625 ? 790 : 1260))
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  const project = data.projects[0]
  const tasks = data.tasks.filter((t) => t.projectId === project.id)
  const comments = new Map(
    tasks.map((t) => [t.id, data.comments.filter((c) => c.taskId === t.id).length]),
  )
  const common = {
    members: data.members,
    tasks,
    project,
    onOpen: open,
    onCreate: open,
    onUpdate: async () => open(),
  }
  const Other = view !== 'Board' ? alt[view] : null
  return (
    <div ref={frame}>
      <div className="hp-browser" style={{ zoom: scale }}>
        <PreviewSidebar>
          <strong>
            Projects
            <Plus size={16} />
          </strong>
          {data.projects.map((p, i) => {
            const Icon = projectIcons[i]
            return (
              <span key={p.id} className={i === 0 ? 'chosen' : ''}>
                <Icon size={18} color={p.color} />
                {p.name}
              </span>
            )
          })}
        </PreviewSidebar>
        <div className="hp-shotmain">
          <div className="hp-headshot" aria-hidden="true">
            <strong>{project.name}</strong>
            <Star size={20} color="#f5b542" fill="#f5b542" />
            <Ellipsis size={21} color="#737889" />
            <span className="spacer" />
            <span className="avatars">
              {data.members.slice(0, 4).map((m) => (
                <Avatar key={m.id} size={32} member={m} />
              ))}
              <span>+3</span>
            </span>
            <span className="primary">
              <Plus size={17} />
              Add task
            </span>
          </div>
          <div className="hp-shotnav">
            {(Object.keys(views) as View[]).map((key) => {
              const Icon = views[key]
              return (
                <button
                  key={key}
                  aria-label={'Preview ' + key}
                  aria-pressed={view === key}
                  onClick={() => select(key)}
                >
                  <Icon size={17} />
                  {key}
                </button>
              )
            })}
            <span className="spacer" />
            <span>
              <Filter size={16} /> Filter
            </span>
            <span>
              <ArrowDownUp size={16} /> Sort
            </span>
          </div>
          <div className="hp-shotbody" inert>
            {Other ? (
              <Other {...common} />
            ) : (
              <Board
                {...common}
                comments={comments}
                options={{ covers: true, descriptions: true, keys: false, priorities: true }}
                manual
                createIn={open}
                projectKey={project.key}
              />
            )}
          </div>
        </div>
        <button className="hp-open" onClick={open} aria-label="Open interactive workspace demo">
          <span>
            Open demo <ArrowUpRight size={17} />
          </span>
        </button>
      </div>
    </div>
  )
}
