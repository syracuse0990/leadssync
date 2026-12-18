import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ChevronDown, Globe } from 'lucide-react'
import '@fontsource-variable/inter'
import '../../styles.css'
import '../home.css'
import { chapters, chapterSeconds, roadmap } from '../chapters'
import { BoardScene } from './BoardScene'
import { DesignScene, MeetingScene } from './studio'
import { AttendanceScene, AppsScene } from './work'
import { AiScene, JourneyScene } from './flow'
import './render.css'

const scenes = [BoardScene, DesignScene, MeetingScene, AttendanceScene, AppsScene, AiScene, JourneyScene]

function Scene({ index, progress }: { index: number; progress: number }) {
  const Content = scenes[index]
  if (index === 0) return <Content progress={progress} />
  const { Icon, title } = roadmap[index - 1]
  return (
    <div className="film-shell">
      <div className="hp-navshot">
        <span className="hp-shotlogo">
          <img width="29" src="/logo.svg" alt="" />
          LeadsSync
        </span>
        <span className="hp-orbit">
          <span>O</span>Orbit Studio
          <ChevronDown size={15} />
        </span>
        <span>
          <Globe size={18} color="#7761e7" />
          Website Redesign
        </span>
        <strong>Product roadmap</strong>
        {roadmap.map(({ Icon, title }, i) => (
          <span key={title} className={index === i + 1 ? 'chosen' : ''}>
            <Icon size={18} />{' '}
            {
              ['Design', 'Meetings', 'Attendance', 'Connected apps', 'AI & workflows', 'User journeys'][
                i
              ]
            }
          </span>
        ))}
      </div>
      <div>
        <header className="film-title">
          <i>
            <Icon size={26} />
          </i>
          {title}
          <span>Concept preview</span>
          <div className="spacer" />
          {[0, 1, 2, 3].map((id) => (
            <img key={id} width="37" height="37" src={'/people/' + id + '.webp'} alt="" />
          ))}
        </header>
        <div className="film-canvas">
          <Content progress={progress} />
        </div>
      </div>
    </div>
  )
}

// A short feathered wipe ends just before each chapter boundary, including the loop.
function Frame({ time }: { time: number }) {
  const index = Math.floor(time / chapterSeconds) % scenes.length
  const p = (time % chapterSeconds) / chapterSeconds
  const wipe = Math.max(0, (p - 0.92) / 0.08)
  const edge = (1 - wipe * wipe * (3 - 2 * wipe)) * 132 - 16
  return (
    <>
      <Scene index={index} progress={Math.min(1, p / 0.92)} />
      {wipe > 0 && (
        <div
          className="film-next"
          style={{
            maskImage:
              'linear-gradient(90deg, transparent ' + (edge - 16) + '%, black ' + (edge + 16) + '%)',
          }}
        >
          <Scene index={(index + 1) % scenes.length} progress={0} />
        </div>
      )}
    </>
  )
}

const root = createRoot(document.getElementById('frame')!)
function seek(time: number) {
  flushSync(() => root.render(<Frame time={time} />))
}
seek(0)
Object.assign(window, { seek, chapterSeconds, chapters })
