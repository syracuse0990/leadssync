import {
  ArrowDown,
  Check,
  CircleCheck,
  Globe,
  Link2,
  ListChecks,
  Megaphone,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Route,
  Sparkles,
  SquareCheck,
} from 'lucide-react'
import './flow.css'

type Frame = { progress: number }

function ease(time: number, start: number, duration: number) {
  const t = Math.min(1, Math.max(0, (time - start) / duration))
  return t * t * (3 - 2 * t)
}

function Pointer({ x, y, click }: { x: number; y: number; click: number }) {
  return (
    <div className="fl-pointer" style={{ left: x, top: y }}>
      <i style={{ scale: 0.25 + click, opacity: click === 0 ? 0 : 1 - click }} />
      <MousePointer2 size={34} fill="#292843" color="white" />
    </div>
  )
}

const tasks = [
  { Icon: PenLine, task: 'Finalize homepage copy', owner: 'Mia', id: 1, tone: '#7751d7' },
  { Icon: ListChecks, task: 'Test the sign-up form', owner: 'Evan', id: 2, tone: '#267bd6' },
  { Icon: Megaphone, task: 'Schedule the launch email', owner: 'Zoe', id: 5, tone: '#cf6a12' },
]

const prompt = 'Plan our website launch.'

export function AiScene({ progress: t }: Frame) {
  const typing = ease(t, 0, 0.26)
  const move = ease(t, 0.54, 0.23)
  const click = ease(t, 0.77, 0.13)
  const release = ease(t, 0.87, 0.11)
  const approved = t >= 0.8
  return (
    <div className="fl-ai">
      <div className="fl-brief">
        <strong>
          <span>
            <Sparkles size={24} />
          </span>{' '}
          AI assistant
        </strong>
        <div className="fl-prompt">
          <span>
            <Globe size={16} /> Website Redesign
          </span>
          <div>
            {prompt.slice(0, Math.ceil(typing * prompt.length))}
            {typing < 1 && <i />}
          </div>
        </div>
        <div className="fl-response" style={{ opacity: ease(t, 0.23, 0.07) }}>
          {approved ? (
            <CircleCheck />
          ) : (
            <Sparkles style={{ rotate: ease(t, 0.25, 0.37) * 180 + 'deg' }} />
          )}
          {approved
            ? 'Added 3 tasks to your board.'
            : t < 0.62
              ? 'Planning your launch…'
              : 'Ready for your review.'}
        </div>
      </div>
      <div className="fl-workflow">
        <strong>
          Launch workflow
          <span className={approved ? 'fl-done' : ''}>{approved ? 'Active' : 'Draft'}</span>
        </strong>
        {tasks.map(({ Icon, task, owner, id, tone }, index) => {
          const reveal = ease(t, 0.24 + index * 0.12, 0.14)
          return (
            <div className="fl-step" key={task}>
              {index > 0 && <ArrowDown size={20} style={{ opacity: reveal }} />}
              <div style={{ opacity: reveal, translate: '0 ' + (1 - reveal) * 16 + 'px' }}>
                <span style={{ color: tone, background: tone + '18' }}>
                  <Icon size={21} />
                </span>
                {task}
                <img src={'/people/' + id + '.webp'} alt="" />
                {owner}
              </div>
            </div>
          )
        })}
        <div className="fl-approval" style={{ opacity: ease(t, 0.57, 0.1) }}>
          3 linked tasks
          <span
            className={approved ? 'fl-done' : ''}
            style={{ scale: 1 - Math.sin(click * Math.PI) * 0.06 }}
          >
            <Check size={20} /> {approved ? 'Workflow started' : 'Approve & run'}
          </span>
        </div>
      </div>
      <Pointer x={407 + move * 450 + 57 * release} y={296 + move * 151 + 32 * release} click={click} />
    </div>
  )
}

const pages = [
  { title: 'Homepage', owner: 'Mia Chen', id: 1, top: 143 },
  { title: 'Pricing', owner: 'Alex Morgan', id: 0, top: 93 },
  { title: 'Sign up', owner: 'Evan Brooks', id: 2, top: 144 },
  { title: 'Welcome', owner: 'Zoe Bennett', id: 5, top: 93 },
]

export function JourneyScene({ progress: t }: Frame) {
  const move = ease(t, 0.38, 0.26)
  const click = ease(t, 0.65, 0.13)
  const link = ease(t, 0.68, 0.16)
  const release = ease(t, 0.77, 0.16)
  return (
    <div className="fl-map">
      <strong>
        <Route size={23} color="#5c51da" /> New visitor journey
        <span>
          <Minus size={16} />
          100%
          <Plus size={16} />
        </span>
      </strong>
      <svg width="1040" height="540" className="fl-paths" fill="none" stroke="#7666eb" strokeWidth="3">
        {pages.slice(1).map(({ top, title }, i) => {
          const x = 230 + 260 * i
          const y = pages[i].top + 100
          const end = top + 100
          const draw = ease(t, 0.03 + 0.14 * i, 0.15)
          return (
            <g key={title}>
              <path
                d={`M${x} ${y} C${x + 38} ${y} ${x + 16} ${end} ${x + 51} ${end}`}
                pathLength="1"
                strokeDasharray="1"
                strokeDashoffset={1 - draw}
              />
              <path d={`M${x + 45} ${end - 7}l8 7 -8 7`} opacity={draw} />
            </g>
          )
        })}
        <path d="M650 340v58" strokeDasharray="4 4" opacity={click} />
      </svg>
      {pages.map(({ title, owner, id, top }, i) => {
        const reveal = i === 0 ? 1 : ease(t, i * 0.14, 0.12)
        return (
          <div
            key={title}
            className={'fl-page' + (i === 2 && t > 0.6 ? ' fl-selected' : '')}
            style={{
              top,
              left: 30 + i * 260,
              opacity: 0.23 + reveal * 0.77,
              scale: 0.93 + 0.07 * reveal,
            }}
          >
            <strong>{title}</strong>
            {i < 2 ? (
              <img className="fl-thumb" alt="" src={i ? '/pricing.svg' : '/landscape.svg'} />
            ) : i === 2 ? (
              <div className="fl-thumb fl-form">
                <div>
                  <i />
                  <i />
                  <b>Join now</b>
                </div>
              </div>
            ) : (
              <div className="fl-thumb fl-welcome">
                <CircleCheck size={36} />
                Welcome!
              </div>
            )}
            <span>
              <img src={'/people/' + id + '.webp'} alt="" />
              {owner}
            </span>
          </div>
        )
      })}
      <div className="fl-linked" style={{ opacity: link, translate: '0 ' + (1 - link) * -22 + 'px' }}>
        <SquareCheck size={23} color="#5c51da" /> Simplify the sign-up form
        <span className="fl-done">
          <Link2 size={18} />
          Linked
        </span>
      </div>
      <Pointer x={186 + 499 * move + 87 * release} y={329 - 69 * move + 57 * release} click={click} />
    </div>
  )
}
