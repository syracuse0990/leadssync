import {
  ArrowUpRight,
  Blend,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  Ellipsis,
  Frame,
  Hand,
  Image,
  Layers,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MountainSnow,
  MousePointer2,
  NotebookPen,
  PenTool,
  Phone,
  Plus,
  Square,
  SquareCheck,
  Type,
  Users,
  Video,
} from 'lucide-react'
import './studio.css'

type Scene = { progress: number }

function ease(t: number, start: number, end: number) {
  const n = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return n * n * (3 - 2 * n)
}

function Pointer({
  x,
  y,
  color = '#23243a',
  name,
}: {
  x: number
  y: number
  color?: string
  name?: string
}) {
  return (
    <div className="st-pointer" style={{ left: x - 5, top: y - 5 }}>
      <MousePointer2 size={30} color="white" fill={color} />
      {name && <b style={{ background: color }}>{name}</b>}
    </div>
  )
}

// The same artboard is shared on screen at the design review.
function Artboard({ progress: t }: Scene) {
  const snap = ease(t, 0.17, 0.38)
  const fill = t >= 0.6
  return (
    <div className="st-artboard">
      <div className="st-site-nav">
        <MountainSnow size={25} /> Ridge
        <span>Trips</span> <span>Our story</span> <span>Contact</span>
      </div>
      <strong>Alpine escapes</strong>
      <div>Small-group adventures in the Swiss Alps.</div>
      <div
        className={'st-cta' + (fill ? ' st-white' : '')}
        style={{ left: 431 - 164 * snap, top: 250 - 24 * snap }}
      >
        Explore trips <ArrowUpRight size={16} />
        {t < 0.7 && (
          <span className="st-selection">
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      <div className="st-guide" style={{ opacity: snap - ease(t, 0.43, 0.5) }} />
    </div>
  )
}

export function DesignScene({ progress: t }: Scene) {
  const reach = ease(t, 0, 0.16)
  const snap = ease(t, 0.17, 0.38)
  const pick = ease(t, 0.41, 0.59)
  const away = ease(t, 0.64, 0.89)
  const point = ease(t, 0.34, 0.71)
  const reply = ease(t, 0.72, 0.82)
  return (
    <div className="st-studio">
      <div className="st-canvas">
        <div className="st-frame-title">
          <Frame size={15} /> Homepage · Desktop <span>47%</span>
          <ChevronDown size={14} />
        </div>
        <Artboard progress={t} />
        <div className="st-tools">
          {[MousePointer2, Hand, Frame, Square, PenTool, Type, MessageCircle].map((Icon, i) => (
            <span key={i}>
              <Icon size={20} fill={i ? 'none' : 'white'} />
            </span>
          ))}
        </div>
      </div>
      <div className="st-inspector">
        <div className="st-tabs">
          <b>Design</b>Prototype
        </div>
        <div>
          <strong>
            <Layers size={17} /> Layers
          </strong>
          <span>
            <Frame size={16} />
            Homepage
          </span>
          <span>
            <Type size={16} />
            Alpine escapes
          </span>
          <span className="st-layer">
            <Square size={16} />
            Explore trips
          </span>
          <span>
            <Image size={16} />
            Sunset
          </span>
        </div>
        <div>
          <strong>Size</strong>
          <div className="st-dimensions">
            <span>W &nbsp; 144</span>
            <span>H &nbsp; 42</span>
          </div>
        </div>
        <div>
          <strong>
            <Blend size={17} /> Fill
          </strong>
          <div className="st-colors">
            {['#25243e', '#5c51da', '#ff9478', '#fff'].map((color, i) => (
              <i
                key={color}
                className={i === (t < 0.6 ? 0 : 3) ? 'st-picked' : ''}
                style={{ background: color }}
              />
            ))}
          </div>
        </div>
      </div>
      <Pointer
        name="Mia"
        color="#6048ed"
        x={685 - 100 * reach - 164 * snap + 551 * pick - 716 * away}
        y={418 - 74 * reach - 24 * snap + 125 * pick + 34 * Math.sin(pick * Math.PI) - 110 * away}
      />
      <div
        className="st-comment"
        style={{ opacity: reply, transform: 'translateY(' + 12 * (1 - reply) + 'px)' }}
      >
        <b>
          <img src="/people/0.webp" alt="" /> Alex Morgan <CircleCheck size={17} />
        </b>
        Can we see this on mobile?
      </div>
      <Pointer
        name="Alex"
        color="#008577"
        x={136 + 36 * reach + 424 * point + 36 * reply}
        y={175 - 39 * reach + 105 * point ** 4 - 47 * Math.sin(point * Math.PI) + 135 * reply}
      />
    </div>
  )
}

function Speaker({
  person,
  name,
  talking,
  progress,
}: Scene & { person: number; name: string; talking?: boolean }) {
  const pulse = Math.abs(Math.sin(progress * 47))
  return (
    <div className={'st-tile st-person-' + person + (talking ? ' st-speaking' : '')}>
      <img
        src={'/people/' + person + '.webp'}
        alt=""
        style={{ boxShadow: talking ? '0 0 0 ' + (6 + 7 * pulse) + 'px #ac9bff70' : undefined }}
      />
      <span>
        {person === 2 ? <MicOff size={14} /> : <Mic size={14} />}
        {name}
      </span>
      {talking && (
        <div className="st-audio">
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} style={{ height: 4 + Math.abs(Math.sin(i * 1.9 + progress * 80)) * 12 }} />
          ))}
        </div>
      )}
    </div>
  )
}

export function MeetingScene({ progress: t }: Scene) {
  const title = 'Design the mobile hero'
  const move = ease(t, 0.36, 0.68)
  const done = ease(t, 0.69, 0.78)
  const alex = t < 0.24 || t > 0.77
  return (
    <div className="st-meeting">
      <div className="st-call">
        <div className="st-call-title">
          Homepage review<span>12:{10 + Math.floor(t * 5.5)}</span>
          <Users size={18} />3
        </div>
        <div className="st-grid">
          <div className="st-tile">
            <Artboard progress={1} />
            <span>
              <MonitorUp size={15} />
              Mia’s screen
            </span>
          </div>
          <Speaker person={1} name="Mia Chen" talking={!alex} progress={t} />
          <Speaker person={0} name="Alex Morgan" talking={alex} progress={t} />
          <Speaker person={2} name="Evan Brooks" progress={t} />
        </div>
        <div className="st-controls">
          {[Mic, Video, MonitorUp, MessageSquare, Ellipsis, Phone].map((Icon, i) => (
            <span key={i}>
              <Icon size={18} />
            </span>
          ))}
        </div>
      </div>
      <div className="st-notes">
        <strong>
          <NotebookPen size={21} color="#5c51da" />
          Meeting notes
        </strong>
        <b>Decisions</b>
        <div>
          <Check />
          Use the sunset illustration
        </div>
        <div>
          <Check />
          Keep one call to action
        </div>
        <b>Follow-up</b>
        <div className="st-task">
          <strong>
            {title.slice(0, Math.floor(title.length * ease(t, 0.07, 0.46)))}
            {t < 0.47 && <i />}
          </strong>
          <div>
            <img alt="" src="/people/1.webp" />
            Mia Chen <CalendarDays size={16} /> Friday
          </div>
          <div
            className={done ? 'st-success' : 'st-create'}
            style={{ transform: 'scale(' + (1 - 0.04 * Math.sin(done * Math.PI)) + ')' }}
          >
            {done ? (
              <>
                <CircleCheck size={18} />
                Task created
              </>
            ) : (
              <>
                <Plus size={18} />
                Create task
              </>
            )}
          </div>
        </div>
        <div
          className="st-linked"
          style={{ opacity: done, transform: 'translateY(' + 10 * (1 - done) + 'px)' }}
        >
          <SquareCheck size={18} />
          WEB-19 · Website Redesign
        </div>
      </div>
      <Pointer x={984 - 45 * move + 53 * done} y={269 + 110 * move + 90 * done} />
    </div>
  )
}
