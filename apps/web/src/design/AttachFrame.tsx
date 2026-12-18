import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, Info } from 'lucide-react'
import { fileSize, maxBytes } from '../attachments'
import { errorMessage } from '../workspace'
import { ArtDocument, startStudio } from './document'
import { exportPng, fetchImages, type Images } from './render'
import { paintOrder } from './scene'
import { StudioStorage } from './storage'
import type { Catalog, Scene } from './types'
import './attach-frame.css'

type Props = { demo: boolean; disabled: boolean; close: () => void; attach: (file: File) => void }
type Target = { id: string; page: string; name: string; frame?: string }
type Loaded = { scene: Scene; images: Images; choices: Target[] }
type Preview = { file: File; url: string }

function targets(scene: Scene) {
  return scene.pages.flatMap((page) => {
    const visible = paintOrder(scene.layers.filter((l) => l.page === page.id))
    if (!visible.length) return []
    const frames = visible
      .filter((l) => l.kind === 'frame')
      .map((l) => ({
        id: 'frame-' + l.id,
        page: page.id,
        name: l.name,
        frame: l.id,
      }))
    return [...frames, { id: 'page-' + page.id, page: page.id, name: page.name }]
  })
}

// Only the chosen screen title becomes public. Keep project and file names private.
function snapshotName(name: string) {
  const stem = Array.from(name.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, ' ').trim())
    .slice(0, 60)
    .join('')
  return (stem || 'Design') + '.png'
}

export default function AttachFrame({ demo, disabled, close, attach }: Props) {
  const storage = useMemo(() => new StudioStorage(demo, ''), [demo])
  const [catalog, setCatalog] = useState<Catalog>()
  const [fileId, chooseFile] = useState('')
  const [design, load] = useState<Loaded>()
  const [id, chooseTarget] = useState('')
  const [scale, resize] = useState(1)
  const [preview, show] = useState<Preview>()
  const [problem, fail] = useState('')
  const selected = design?.choices.find((t) => t.id === id)

  useEffect(() => {
    let cancelled = false
    storage
      .catalog()
      .then((data) => {
        if (cancelled) return
        const projects = data.projects.filter((p) => !p.archived)
        const files = data.files.filter(
          (f) => !f.archived && projects.some((p) => p.id === f.designProjectId),
        )
        setCatalog({ projects, files })
      })
      .catch((e) => {
        if (!cancelled) fail(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [storage])

  useEffect(() => {
    if (!fileId) return
    let cancelled = false
    async function read() {
      const [file] = await Promise.all([storage.file(fileId), startStudio(), document.fonts.ready])
      if (cancelled) return
      if (!file || file.archived) throw Error('Choose an active design file.')
      const scene = new ArtDocument(file.content).scene
      const choices = targets(scene)
      if (!choices.length) throw Error('This file has no visible layers. Choose another file.')
      const images: Images = new Map()
      await fetchImages(scene, storage, file.designProjectId, images)
      if (cancelled) return
      load({ scene, images, choices })
      chooseTarget(choices[0].id)
    }
    void read().catch((e) => {
      if (!cancelled) fail(errorMessage(e))
    })
    return () => {
      cancelled = true
    }
  }, [fileId, storage])

  // Attach the exact bytes shown in the preview, even if someone edits the source.
  useEffect(() => {
    if (!design || !selected) return
    let cancelled = false
    let url = ''
    const ids = selected.frame ? [selected.frame] : []
    void exportPng(design.scene, selected.page, ids, design.images, scale)
      .then((blob) => {
        if (cancelled) return
        if (!blob.size || blob.size > maxBytes)
          throw Error('Choose one frame or lower the PNG scale to stay within 25 MB.')
        url = URL.createObjectURL(blob)
        show({ url, file: new File([blob], snapshotName(selected.name), { type: 'image/png' }) })
      })
      .catch((e) => {
        if (!cancelled) fail(errorMessage(e))
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [design, selected, scale])

  function resetPreview() {
    show(undefined)
    fail('')
  }

  const empty = catalog && !catalog.files.length
  return (
    <div className="ds-attach stack">
      {catalog && !empty && (
        <label>
          Design file
          <select
            aria-label="Design file"
            value={fileId}
            onChange={(e) => {
              resetPreview()
              load(undefined)
              chooseTarget('')
              resize(1)
              chooseFile(e.target.value)
            }}
          >
            <option value="" disabled>
              Choose a file
            </option>
            {catalog.projects.map((p) => {
              const files = catalog.files.filter((f) => f.designProjectId === p.id)
              return (
                files.length > 0 && (
                  <optgroup key={p.id} label={p.name}>
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </optgroup>
                )
              )
            })}
          </select>
        </label>
      )}
      {design && (
        <div className="ds-attach-controls">
          <label>
            Frame or page
            <select
              aria-label="Frame or page"
              value={id}
              onChange={(e) => {
                resetPreview()
                chooseTarget(e.target.value)
              }}
            >
              {design.scene.pages.map((p) => {
                const choices = design.choices.filter((c) => c.page === p.id)
                return (
                  choices.length > 0 && (
                    <optgroup key={p.id} label={p.name}>
                      {choices.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.frame ? c.name : 'Entire page'}
                        </option>
                      ))}
                    </optgroup>
                  )
                )
              })}
            </select>
          </label>
          <label>
            PNG scale
            <select
              aria-label="PNG scale"
              value={scale}
              onChange={(e) => {
                resetPreview()
                resize(Number(e.target.value))
              }}
            >
              <option value="0.5">0.5×</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
            </select>
          </label>
        </div>
      )}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : empty ? (
        <p>No active design files yet. Create one in Workspace → Design, then return here.</p>
      ) : preview ? (
        <figure>
          <img src={preview.url} alt="Snapshot preview" />
          <figcaption>
            {preview.file.name} · {fileSize(preview.file.size)}
          </figcaption>
        </figure>
      ) : (
        (!catalog || fileId) && <p role="status">{fileId ? 'Preparing preview…' : 'Loading files…'}</p>
      )}
      {!empty && (
        <p className="ds-attach-hint">
          <Info size={16} />
          Anyone with the review link can see this PNG once shared. The link grants no editor access or
          live updates.
        </p>
      )}
      <footer>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!preview || disabled}
          onClick={() => preview && attach(preview.file)}
        >
          <ImagePlus /> Attach snapshot
        </button>
      </footer>
    </div>
  )
}
