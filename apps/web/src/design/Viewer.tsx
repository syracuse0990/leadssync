import { useMemo, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import type { PreviewLink } from '../routes'
import type { LeaveGuard } from '../useAppRoute'
import type { ArtDocument } from './document'
import type { StudioStorage } from './storage'
import type { StudioFile } from './types'
import { useDocument } from './useDocument'
import { useFollow } from './mirror'
import { children } from './scene'
import { Present } from './Present'
import { MakeApp, parseSpec } from './make/runtime'
import './make/make.css'
import './mirror.css'

type Props = {
  initial: StudioFile
  doc: ArtDocument
  storage: StudioStorage
  guard: LeaveGuard
  preview: PreviewLink
  close: () => void
}

export default function Viewer({ initial, doc, storage, guard, preview, close }: Props) {
  const { scene, images, loaded, lost, failure } = useDocument(initial, doc, storage, guard)
  const { screen, following, available, toggle } = useFollow(initial.id, storage.demo, preview.room)
  const [app, open] = useState<string | undefined>(preview.mode === 'make' ? preview.page : undefined)
  const [reset, restart] = useState(0)
  const page =
    scene.pages.find((p) => p.id === (app ?? screen?.page ?? preview.page)) ??
    scene.pages.find((p) => p.id === preview.page)
  const frames = children(scene.layers.filter((l) => l.page === page?.id)).filter(
    (l) => l.kind === 'frame' && !l.hidden,
  )
  const spec = useMemo(() => {
    if (page?.make)
      try {
        return parseSpec(JSON.parse(page.make))
      } catch {
        return undefined
      }
  }, [page?.make])
  const visibleImages = useMemo(() => (loaded ? new Map(images) : images), [images, loaded])
  function exit() {
    if (app && preview.mode === 'mirror') open(undefined)
    else close()
  }
  if (lost || !page || (app ? !spec : !frames.length)) {
    return (
      <div className="ds-view-problem" role="alert">
        <h2>Preview unavailable</h2>
        <p>{failure || 'Check that this page still exists and the design has finished saving.'}</p>
        <button className="secondary" onClick={exit}>
          Close preview
        </button>
      </div>
    )
  }
  if (app && spec)
    return (
      <div className="mk-run">
        <header className="mk-bar">
          <button className="icon-btn" aria-label="Close preview" onClick={exit}>
            <X size={18} />
          </button>
          <span className="mk-page-label">
            {initial.name} · {page.name}
          </span>
          <span className="spacer" />
          <button className="secondary" aria-label="Reset app" onClick={() => restart((n) => n + 1)}>
            <RotateCcw size={15} /> Reset
          </button>
        </header>
        <main>
          <MakeApp spec={spec} resetKey={reset} />
        </main>
      </div>
    )
  return (
    <Present
      key={page.id}
      start={screen?.frame ?? preview.frame ?? page.startFrame ?? frames[0].id}
      device={preview.device ?? page.device}
      duration={page.motionMs}
      mirror
      layers={scene.layers}
      frames={frames}
      images={visibleImages}
      follow={following}
      live={available}
      toggleFollow={preview.room ? toggle : undefined}
      make={spec ? () => open(page.id) : undefined}
      close={close}
    />
  )
}
