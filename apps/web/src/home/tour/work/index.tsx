import { Fragment } from 'react'
import {
  Box,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CodeXml,
  Ellipsis,
  GripVertical,
  House,
  LockKeyhole,
  MousePointer2,
  Sun,
  Table2,
  Video,
} from 'lucide-react'
import './work.css'

type Frame = { progress: number }

function ease(t: number, a: number, b: number) {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

function Pointer({ x, y, press }: { x: number; y: number; press: number }) {
  return (
    <MousePointer2
      size={32}
      fill="#171a32"
      color="white"
      className="wk-pointer"
      style={{ transform: `translate(${x}px,${y}px) scale(${1 - 0.18 * press})` }}
    />
  )
}

const team = ['Alex Morgan', 'Mia Chen', 'Evan Brooks', 'Olivia Parker', 'Leo Kim']
const days = ['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17', 'Fri 18']
const statuses = [
  [CircleCheck, 'Available', 'here'],
  [House, 'Remote', 'remote'],
  [Sun, 'Time off', 'away'],
] as const
const week = [
  [1, 0, 0, 0, 1],
  [0, 2, 2, 0, 0],
  [0, 1, 0, 0, 1],
  [0, 0, 1, 0, 2],
  [1, 2, 0, 0, 0],
]

export function AttendanceScene({ progress: t }: Frame) {
  const pickup = ease(t, 0.29, 0.35) - ease(t, 0.65, 0.71)
  const drag = ease(t, 0.36, 0.64)
  const drop = ease(t, 0.67, 0.78)
  const arc = Math.sin(drag * Math.PI)
  const done = t >= 0.68
  return (
    <div className="wk-calendar">
      <div className="wk-line wk-month">
        December 2026 <ChevronLeft size={20} />
        <ChevronRight size={20} />
        <span className="wk-line">
          Week <ChevronDown size={17} />
        </span>
      </div>
      <div className="wk-grid">
        <div className="wk-line">Team member</div>
        {days.map((day, col) => (
          <div key={day} className={'wk-line' + (col === 3 && drag > 0.8 ? ' wk-selected' : '')}>
            {day}
          </div>
        ))}
        {team.map((person, i) => (
          <Fragment key={person}>
            <div className="wk-line">
              <img src={`/people/${i}.webp`} alt="" />
              {person}
            </div>
            {week[i].map((s, j) => {
              const [Icon, text, state] = statuses[s]
              const enter = ease(t - (i + j) * 0.016, 0, 0.12)
              return (
                <div key={j}>
                  <span
                    className={'wk-line wk-status wk-' + state}
                    style={{ opacity: enter, transform: `translateY(${(1 - enter) * 9}px)` }}
                  >
                    <Icon size={17} />
                    {text}
                  </span>
                </div>
              )
            })}
          </Fragment>
        ))}
        <div className="wk-line">
          <Video size={21} />
          Project reviews
        </div>
        {days.map((d) => (
          <div key={d} />
        ))}
        <div className="wk-target" style={{ opacity: ease(t, 0.49, 0.62) }} />
        <div
          className="wk-line wk-review"
          style={{
            transform: `translate(${312 * drag}px,${-32 * arc - 6 * pickup}px) scale(${1 + 0.06 * pickup}) rotate(${-2 * arc}deg)`,
            boxShadow: `0 10px 23px rgba(42,28,117,${0.25 * pickup})`,
          }}
        >
          <GripVertical size={18} /> Design review
        </div>
      </div>
      <div className="wk-line wk-summary">
        <CalendarCheck size={21} /> Design review
        <span>{done ? 'Thu, Dec 17' : 'Tue, Dec 15'} · 2:00 PM</span>
        <span
          className={done ? 'wk-line wk-here' : 'wk-line wk-away'}
          style={{ transform: `scale(${1 + 0.06 * Math.sin(drop * Math.PI)})` }}
        >
          {done ? (
            <>
              <CircleCheck size={19} />
              Everyone available
            </>
          ) : (
            <>
              <CircleAlert size={19} />2 people away
            </>
          )}
        </span>
      </div>
      <Pointer
        x={480 + 312 * drag + 371 * (1 - ease(t, 0.06, 0.28)) + 98 * ease(t, 0.74, 0.94)}
        y={427 - 32 * arc - 6 * pickup - 199 * (1 - ease(t, 0.04, 0.28)) + 30 * ease(t, 0.75, 0.98)}
        press={pickup}
      />
    </div>
  )
}

const sources = [
  [CodeXml, '#1375dd', 'VS Code', 'Navigation.tsx'],
  [Box, '#1d2232', 'Cursor', 'Homepage.tsx'],
  [Table2, '#087b52', 'Excel', 'Launch plan.xlsx'],
] as const

export function AppsScene({ progress: t }: Frame) {
  const signal = ease(t, 0.1, 0.33)
  // Keep the event on the same cubic Bézier curve as the VS Code connector.
  const x = 276 * signal - 372 * signal ** 2 + 248 * signal ** 3
  const y = 16 + 106 * signal ** 2 * (3 - 2 * signal)
  const arrival = ease(t, 0.29, 0.4)
  const approach = ease(t, 0.43, 0.65)
  const click = ease(t, 0.65, 0.69) - ease(t, 0.69, 0.74)
  const saved = t >= 0.7
  const update = ease(t, 0.7, 0.88)
  return (
    <div className="wk-apps">
      <div className="wk-sources">
        {sources.map(([Icon, color, app, file]) => (
          <div key={app} className="wk-line wk-source">
            <span style={{ background: color }}>
              <Icon size={27} />
            </span>
            <div>
              {app}
              <small>{file}</small>
            </div>
            <CircleCheck size={21} color="#13956f" />
          </div>
        ))}
      </div>
      <svg className="wk-links" width="152" height="244" fill="none">
        <path
          d="M0 228 C92 228 60 122 152 122 M0 122 H152"
          stroke="#b3bad2"
          strokeDasharray="5 6"
          strokeWidth="2"
        />
        <path d="M0 16 C92 16 60 122 152 122" stroke="#7b68ee" strokeWidth="3" />
        <g transform={`translate(${x}, ${y})`}>
          <circle r="13" fill="#d6ceff" />
          <circle r="8" fill="#6954e4" stroke="white" strokeWidth="3" />
        </g>
      </svg>
      <div className="wk-task">
        <div className="wk-line wk-meta">
          <span>WEB-14</span>Website Redesign
          <Ellipsis size={21} />
        </div>
        <div className="wk-line wk-title">
          Build navigation menu
          <img src="/people/2.webp" alt="" />
        </div>
        <div className="wk-line wk-progress">
          <div>
            <div style={{ width: `${60 + 20 * update}%` }} />
          </div>
          {update > 0.5 ? 4 : 3} of 5 complete
        </div>
        <div className="wk-pending">Waiting for updates…</div>
        <div
          className={'wk-suggestion' + (saved ? ' wk-posted' : '')}
          style={{ opacity: arrival, transform: `translateX(${-28 * (1 - arrival)}px)` }}
        >
          <div className="wk-line">
            <CodeXml size={19} />
            VS Code · Navigation.tsx
          </div>
          Implemented the mobile drawer
          <div className="wk-line wk-decision">
            {saved ? (
              <>
                <CircleCheck size={21} />
                Posted to task activity
              </>
            ) : (
              <>
                <span className="wk-line" style={{ transform: `scale(${1 - 0.06 * click})` }}>
                  <Check size={18} /> Approve update
                </span>{' '}
                Dismiss
              </>
            )}
          </div>
        </div>
      </div>
      <div className="wk-line wk-private">
        <LockKeyhole size={18} />
        Only updates you approve are shared with the project.
      </div>
      <Pointer
        x={345 + 294 * approach + 181 * update}
        y={332 + 35 * approach - 37 * Math.sin(approach * Math.PI) + 20 * update}
        press={click}
      />
    </div>
  )
}
