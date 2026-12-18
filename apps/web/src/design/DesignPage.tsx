import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Snapshot } from '../types'
import type { LeaveGuard } from '../useAppRoute'
import type { DesignPath } from '../routes'
import { errorMessage } from '../workspace'
import Library from './Library'
import type { Catalog, StudioFile } from './types'
import { StudioStorage } from './storage'
import { ArtDocument, startStudio } from './document'
import { starter } from './starters'
import { fetchImages, preview } from './render'

const Editor = lazy(() => import('./Editor'))
const Viewer = lazy(() => import('./Viewer'))
interface Props {
  data: Snapshot
  demo: boolean
  guard: LeaveGuard
  path?: DesignPath
  navigate: (path?: DesignPath) => void
}

export default function DesignPage({ data, demo, guard, path, navigate }: Props) {
  const [library, set] = useState<Catalog>()
  const [busy, wait] = useState(false)
  const [problem, fail] = useState('')
  const [opened, show] = useState<{ file: StudioFile; doc: ArtDocument }>()
  const [reload, retry] = useState(0)
  const storage = useMemo(() => new StudioStorage(demo, data.user.name), [demo, data.user.name])
  const fileId = path?.kind === 'files' ? path.id : undefined
  const projectId = path?.kind === 'projects' ? path.id : undefined
  const sequence = useRef(0)
  const load = useCallback(async () => {
    const ticket = ++sequence.current
    const result = await storage.catalog()
    if (ticket === sequence.current) set(result)
  }, [storage])

  useEffect(() => {
    let active = true
    fail('')
    show(undefined)
    async function open() {
      await load()
      if (!fileId || !active) return
      const [file] = await Promise.all([storage.file(fileId), startStudio(), document.fonts.ready])
      if (!file || file.archived) throw Error('Restore this file from the archive to edit it.')
      if (active) show({ file, doc: new ArtDocument(file.content) })
    }
    void open().catch((e) => {
      if (active) fail(errorMessage(e))
    })
    return () => {
      active = false
    }
  }, [load, storage, fileId, reload])
  useEffect(() => {
    if (fileId || busy) return
    const refresh = () => {
      if (!document.hidden && !document.querySelector('dialog[open]'))
        void load().catch((e) => fail(errorMessage(e)))
    }
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load, fileId, busy])
  const openProject = (id?: string) => navigate(id ? { kind: 'projects', id } : undefined)
  const openFile = (id: string) => navigate({ kind: 'files', id })
  async function change(action: () => Promise<unknown>, after?: () => void) {
    wait(true)
    try {
      await action()
      await load()
      after?.()
    } catch (e) {
      void load().catch(() => {})
      throw e
    } finally {
      wait(false)
    }
  }
  const current = library?.projects.find(
    (p) => p.id === (fileId ? opened?.file.designProjectId : projectId),
  )
  const message =
    problem ||
    (library && ((projectId && !current) || (fileId && opened && !current))
      ? 'This design is no longer available.'
      : '')
  if (message)
    return (
      <div className="section-area flow" role="alert">
        <h2>Couldn’t open Design</h2>
        <p>{message}</p>
        <button className="secondary" onClick={() => retry((n) => n + 1)}>
          Try again
        </button>
        {path && (
          <button
            className="primary"
            onClick={() => {
              fail('')
              openProject()
            }}
          >
            All designs
          </button>
        )}
      </div>
    )
  const loading = (
    <div className="section-area" role="status">
      Opening Design…
    </div>
  )
  if (!library) return loading
  if (fileId && path?.preview && opened?.file.id === fileId && current)
    return (
      <Suspense fallback={loading}>
        <Viewer
          key={fileId + JSON.stringify(path.preview)}
          storage={storage}
          guard={guard}
          initial={opened.file}
          doc={opened.doc}
          preview={path.preview}
          close={() => openFile(fileId)}
        />
      </Suspense>
    )
  if (fileId)
    return opened?.file.id === fileId && current ? (
      <Suspense fallback={loading}>
        <Editor
          key={fileId}
          project={current}
          storage={storage}
          guard={guard}
          author={data.user.name}
          initial={opened.file}
          doc={opened.doc}
          close={() => openProject(current.id)}
        />
      </Suspense>
    ) : (
      loading
    )
  return (
    <Library
      library={library}
      data={data}
      busy={busy}
      projectId={projectId}
      openProject={openProject}
      openFile={openFile}
      createProject={(name, link) => {
        let id = ''
        return change(
          async () => {
            id = (await storage.project(name, link)).id
          },
          () => openProject(id),
        )
      }}
      changeProject={(p, name, archived) =>
        change(
          () => storage.editProject(p, name, archived),
          () => {
            if (archived && p.id === projectId) openProject()
          },
        )
      }
      changeFile={(f, name, archived) => change(() => storage.editFile(f, name, archived))}
      createFile={(p, name, template) =>
        change(async () => {
          await startStudio()
          const doc = new ArtDocument(starter(template))
          const images = new Map()
          await fetchImages(doc.scene, storage, p.id, images)
          const file = await storage.create(p.id, name, doc.snapshot(), preview(doc.scene, images))
          openFile(file.id)
        })
      }
      duplicateFile={(info) =>
        change(async () => {
          const file = await storage.file(info.id)
          if (!file) throw Error('File unavailable.')
          await startStudio()
          const fresh = new ArtDocument(new ArtDocument(file.content).scene)
          await storage.create(
            file.designProjectId,
            file.name.slice(0, 95) + ' copy',
            fresh.snapshot(),
            file.thumbnail,
          )
        })
      }
    />
  )
}
