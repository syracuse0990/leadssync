import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { ChevronDown, Columns3, Maximize, Minimize, MousePointerClick, Pause, Play } from 'lucide-react'
import { chapters, chapterSeconds, roadmap } from './chapters'
import { Preview } from './Preview'
import './tour.css'

const labels = ['Board', 'Design', 'Meetings', 'Attendance', 'Apps', 'AI workflows', 'Journeys']
const icons = [Columns3, ...roadmap.map((item) => item.Icon)]
const motionQuery = '(prefers-reduced-motion: reduce)'

export type TourPlayer = { jump: (index: number) => void }

export function Tour({ open, ref }: { open: () => void; ref: Ref<TourPlayer> }) {
  // Pick once to avoid restarting playback when the phone rotates.
  const [src] = useState(() =>
    matchMedia('(max-width: 690px)').matches ? '/leadssync-tour-mobile.mp4' : '/leadssync-tour.mp4',
  )
  const panel = useRef<HTMLDivElement>(null)
  const movie = useRef<HTMLVideoElement>(null)
  const playButton = useRef<HTMLButtonElement>(null)
  const [interactive, setInteractive] = useState(false)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [enabled, setEnabled] = useState(() => !matchMedia(motionQuery).matches)
  const [position, setPosition] = useState(0)
  const chapter = Math.min(chapters.length - 1, Math.floor(position / chapterSeconds))
  const watch = !failed && !interactive
  const autoplay = watch && visible && enabled

  useEffect(() => {
    const motion = matchMedia(motionQuery)
    let inView = false
    const onVisibility = () => setVisible(inView && !document.hidden)
    const onMotion = () => setEnabled(!motion.matches)
    const onFullscreen = () => setFullscreen(document.fullscreenElement === panel.current)
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      onVisibility()
    })
    observer.observe(panel.current!)
    motion.addEventListener('change', onMotion)
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      observer.disconnect()
      motion.removeEventListener('change', onMotion)
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [])

  useEffect(() => {
    const video = movie.current!
    if (!autoplay) {
      video.pause()
      return
    }
    video.play().catch((error) => {
      // A browser may require a user gesture. Keep the manual play button available.
      if (error.name !== 'AbortError') setEnabled(false)
    })
  }, [autoplay])

  function seek(index: number, still = false) {
    // A paused preview should show the result of the action, especially on reduced motion.
    const seconds = (index + (still && index > 0 ? 0.82 : 0)) * chapterSeconds
    movie.current!.currentTime = seconds
    setPosition(seconds)
  }

  useImperativeHandle(
    ref,
    () => ({
      jump(index) {
        setInteractive(false)
        if (failed) {
          setFailed(false)
          movie.current!.load()
        }
        seek(index)
        setEnabled(true)
        playButton.current?.focus({ preventScroll: true })
      },
    }),
    [failed],
  )

  function expand() {
    if (fullscreen) void document.exitFullscreen()
    else if (document.fullscreenEnabled) void panel.current?.requestFullscreen()
    else {
      const video = movie.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void }
      if (video.webkitEnterFullscreen) video.webkitEnterFullscreen()
      else window.open(src, '_blank', 'noopener')
    }
  }

  return (
    <div className="hp-frame" id="product" role="region" aria-label="LeadsSync product tour">
      <div className="hp-player" ref={panel}>
        <video
          hidden={!watch}
          ref={movie}
          autoPlay={autoplay}
          muted
          playsInline
          loop
          preload="metadata"
          poster="/leadssync-tour.webp"
          src={src}
          aria-label="Website Redesign project board and six planned features"
          aria-describedby="tour-description"
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
          onError={() => setFailed(true)}
        />
        <p id="tour-description" hidden>
          Mia moves a homepage design into progress. The roadmap preview shows teammates editing a
          design, turning meeting notes into a task, scheduling a review when everyone is available,
          approving a VS Code update, reviewing an AI-generated plan and linking a task to the sign-up
          step of a customer journey.
        </p>
        {!watch && <Preview open={open} />}
        {watch ? (
          <>
            <div className="hp-meter" aria-hidden="true">
              {chapters.map((title, i) => (
                <i key={title}>
                  <span
                    style={{
                      transform:
                        'scaleX(' + Math.max(0, Math.min(1, position / chapterSeconds - i)) + ')',
                    }}
                  />
                </i>
              ))}
            </div>
            <div className="hp-controls">
              <button
                className="hp-play"
                ref={playButton}
                aria-label={enabled ? 'Pause tour' : 'Play tour'}
                onClick={() => setEnabled(!enabled)}
              >
                {enabled ? (
                  <Pause size={16} fill="currentColor" />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
              </button>
              <div className="hp-chapters" role="group" aria-label="Tour chapters">
                {chapters.map((title, i) => {
                  const Icon = icons[i]
                  return (
                    <button
                      key={title}
                      title={title}
                      aria-label={'Jump to ' + title}
                      aria-pressed={chapter === i}
                      onClick={() => seek(i, !enabled)}
                    >
                      <Icon size={16} />
                      {labels[i]}
                    </button>
                  )
                })}
              </div>
              <label className="hp-jump">
                <select
                  aria-label="Tour chapter"
                  value={chapter}
                  onChange={(e) => seek(Number(e.target.value), !enabled)}
                >
                  {chapters.map((title, i) => (
                    <option key={title} value={i}>
                      {title}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </label>
              {!fullscreen && (
                <button
                  className="hp-try"
                  onClick={() => setInteractive(true)}
                  aria-label="Try project views"
                  title="Try project views"
                >
                  <MousePointerClick size={17} />
                  <span>Try views</span>
                </button>
              )}
              <button aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={expand}>
                {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
              </button>
            </div>
          </>
        ) : (
          <div className="hp-controls hp-alternate">
            {failed ? (
              <span>Video unavailable · Interactive preview</span>
            ) : (
              <button onClick={() => setInteractive(false)}>
                <Play size={15} fill="currentColor" /> Back to tour
              </button>
            )}
            <button onClick={open}>
              Open demo <MousePointerClick size={17} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
