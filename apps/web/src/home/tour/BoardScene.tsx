import { CheckCircle2, MousePointer2 } from 'lucide-react'
import { sampleWorkspace } from '../../demo'
import { Preview } from '../Preview'
import type { CSSProperties } from 'react'

const initial = sampleWorkspace()
const updated = structuredClone(initial)
updated.tasks.find((t) => t.id === 'web-18')!.status = 'progress'

function ramp(time: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (time - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

export function BoardScene({ progress: p }: { progress: number }) {
  const approach = ramp(p, 0.06, 0.29)
  const lift = ramp(p, 0.3, 0.37) - ramp(p, 0.58, 0.66)
  const slide = ramp(p, 0.34, 0.64)
  const landed = p >= 0.66
  const leave = ramp(p, 0.7, 0.9)
  const confirm = ramp(p, 0.65, 0.74) - ramp(p, 0.91, 0.98)
  const zoom = ramp(p, 0.09, 0.47) - ramp(p, 0.69, 0.97)
  return (
    <div
      className="film-board"
      style={
        {
          '--lift': lift,
          '--slide': landed ? 0 : slide,
          '--shift': landed ? 0 : ramp(p, 0.43, 0.6),
          '--arc': Math.sin(slide * Math.PI),
          transform: 'scale(' + (1 + zoom * 0.024) + ')',
        } as CSSProperties
      }
    >
      <Preview open={() => {}} snapshot={landed ? updated : initial} />
      <div
        className="film-pointer"
        style={{
          opacity: ramp(p, 0.04, 0.13) - leave,
          left: 389 + 450 * (1 - approach) + 252 * slide + 106 * leave,
          top: 334 + 182 * (1 - approach) - 43 * Math.sin(slide * Math.PI) - lift * 7 + 126 * leave,
          transform: 'scale(' + (1 - 0.14 * lift) + ')',
        }}
      >
        <MousePointer2 size={32} stroke="white" fill="#6351df" />
        <b>Mia</b>
      </div>
      <div
        className="film-confirm"
        style={{ opacity: confirm, transform: 'translateY(' + (1 - confirm) * 16 + 'px)' }}
      >
        <CheckCircle2 size={21} color="#65e1b6" /> Homepage hero concepts moved to In progress
      </div>
    </div>
  )
}
