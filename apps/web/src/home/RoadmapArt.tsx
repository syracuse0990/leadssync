import {
  ArrowRight,
  Check,
  Code2,
  FileSpreadsheet,
  MessagesSquare,
  MicOff,
  MousePointer2,
  Phone,
  Play,
  ScanEye,
  Sparkles,
  SquareCheck,
  Video,
} from 'lucide-react'
import './art.css'

export function RoadmapArt({ index }: { index: number }) {
  return (
    <div className={'hp-art scene-' + index} aria-hidden="true">
      {index === 0 && (
        <>
          <div className="hp-mock">
            <div>
              <img src="/landscape.svg" alt="" />
              <i />
              <i />
              <i />
              <i />
            </div>
            <strong>Alpine escapes</strong>
            <span />
          </div>
          <div className="hp-cursor">
            <MousePointer2 size={29} fill="#6152db" color="white" />
            Mia
          </div>
        </>
      )}
      {index === 1 && (
        <div className="hp-call">
          <div>
            {[1, 2, 5].map((i) => (
              <img key={i} src={'/people/' + i + '.webp'} alt="" />
            ))}
          </div>
          <span>
            <MicOff />
            <Video />
            <Phone />
          </span>
        </div>
      )}
      {index === 2 && (
        <div className="hp-attend">
          <div>
            <b />
            {['M', 'T', 'W', 'T', 'F'].map((d, i) => (
              <b key={i}>{d}</b>
            ))}
          </div>
          {[1, 5, 2].map((num, index) => (
            <div key={num}>
              <img src={'/people/' + num + '.webp'} alt="" />
              {Array.from({ length: 5 }, (_, i) => (
                <i key={i} className={(i + index) % 4 === 0 ? 'leave' : ''} />
              ))}
            </div>
          ))}
        </div>
      )}
      {index === 3 && (
        <div className="hp-links">
          <div>
            <span>
              <Code2 />
              VS Code
            </span>
            <span>
              <MousePointer2 />
              Cursor
            </span>
            <span>
              <FileSpreadsheet />
              Excel
            </span>
          </div>
          <ArrowRight />
          <strong>
            <img src="/logo.svg" alt="" width="23" />
            Task update
          </strong>
        </div>
      )}
      {index === 4 && (
        <div className="hp-ai">
          <strong>
            <Sparkles size={19} />
            Plan the launch
          </strong>
          {['Finalize messaging', 'Review website copy', 'Schedule announcement'].map((task, i) => (
            <span key={task}>
              <SquareCheck size={14} />
              {task}
              <img alt="" src={'/people/' + i + '.webp'} />
            </span>
          ))}
        </div>
      )}
      {index === 5 && (
        <div className="hp-journey">
          {[ScanEye, Play, MessagesSquare, Check].map((Icon, i) => (
            <div key={i}>
              <Icon />
              {['Discover', 'Try', 'Ask', 'Join'][i]}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
