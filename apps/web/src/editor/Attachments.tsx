import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { Download, FileText, Image, Music, Paperclip, Play, RotateCcw, X } from 'lucide-react'
import { fileSize, getDemoFile, maxBytes, maxFiles, mediaType } from '../attachments'
import type { Attachment } from '../types'
import { errorMessage, type WorkspaceStore } from '../workspace'
import './attachments.css'

export type FileActions = Pick<WorkspaceStore, 'addAttachment' | 'deleteAttachment' | 'refresh' | 'demo'>
type Item = Attachment & { file?: File }

export function useAttachments(files: Attachment[], actions: FileActions, verified: boolean) {
  const [items, setItems] = useState<Item[]>(files)
  const [removed, setRemoved] = useState<Attachment[]>([])
  const [hint, setHint] = useState('')
  const [over, setOver] = useState(false)
  const [progress, setProgress] = useState('')
  const changed = removed.length > 0 || items.some((i) => i.file)

  function add(input: FileList | File[]) {
    if (!verified) {
      setHint('Verify your email before uploading files.')
      return
    }
    const next = items.slice()
    const errors = new Set<string>()
    for (const file of input) {
      if (next.length >= maxFiles) {
        errors.add('Attach up to 12 files per task.')
        break
      }
      if (file.size === 0) {
        errors.add('Empty files cannot be uploaded.')
        continue
      }
      if (file.size > maxBytes) {
        errors.add('Each file must be 25 MB or smaller.')
        continue
      }
      if (new TextEncoder().encode(file.name).length > 255 || /[\\/]/.test(file.name)) {
        errors.add('Choose a shorter filename without slashes.')
        continue
      }
      next.push({ id: crypto.randomUUID(), name: file.name, size: file.size, mimeType: file.type, file })
    }
    setHint([...errors].join(' '))
    setItems(next)
  }
  function remove(item: Item) {
    if (!item.file) setRemoved([...removed, item])
    setItems(items.filter((i) => i.id !== item.id))
    setHint('')
  }
  function undo(item: Attachment) {
    setItems([...items, item])
    setRemoved(removed.filter((i) => i.id !== item.id))
    setHint('')
  }
  const handlers = {
    onPaste(event: ClipboardEvent) {
      const { files, items } = event.clipboardData
      const pasted = files.length
        ? [...files]
        : Array.from(items).flatMap((i) => (i.kind === 'file' ? (i.getAsFile() ?? []) : []))
      if (pasted.length) {
        event.preventDefault()
        add(pasted)
      }
    },
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setOver(true)
    },
    onDragLeave(event: DragEvent) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
    },
    onDrop(event: DragEvent) {
      setOver(false)
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      add(event.dataTransfer.files)
    },
  }

  // Keep successful operations out of the retry queue, even after a partial upload.
  async function commit(taskId: string) {
    if (!changed) return
    const queued = items.filter((i) => i.file)
    let name = ''
    try {
      for (const item of removed) {
        name = item.name
        setProgress('Removing files…')
        await actions.deleteAttachment(taskId, item.id)
        setRemoved((list) => list.filter((i) => i.id !== item.id))
      }
      for (const [index, item] of queued.entries()) {
        name = item.name
        setProgress('Uploading ' + (index + 1) + ' of ' + queued.length + '…')
        const uploaded = await actions.addAttachment(taskId, item.file!)
        setItems((list) => list.map((i) => (i.id === item.id ? uploaded : i)))
      }
    } catch (reason) {
      throw Error(
        'Task saved. ' +
          name +
          ' — ' +
          errorMessage(reason) +
          ' Save again to retry the remaining changes.',
        { cause: reason },
      )
    } finally {
      setProgress('')
      await actions.refresh()
    }
  }
  return {
    handlers,
    changed,
    commit,
    progress,
    props: { items, removed, hint, over, add, remove, undo, demo: actions.demo },
  }
}

function useFileUrl(item: Item, demo: boolean) {
  const [local, setLocal] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!item.file && !demo) return
    let active = true
    let url = ''
    async function load() {
      const blob = item.file ?? (await getDemoFile(item.id))
      if (!active || !blob) return
      url = URL.createObjectURL(blob)
      setLocal({ id: item.id, url })
    }
    void load().catch(() => {})
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [item, demo])
  if (!item.file && !demo) return '/api/attachments/' + item.id
  return local?.id === item.id ? local.url : undefined
}

function FileItem({ item, demo, remove }: { item: Item; demo: boolean; remove: () => void }) {
  const url = useFileUrl(item, demo)
  const media = mediaType(item.mimeType)
  const modal = useRef<HTMLDialogElement>(null)
  const Icon =
    media === 'video' ? Play : media === 'audio' ? Music : media === 'image' ? Image : FileText
  const download = url && !item.file && !demo ? url + '?download=true' : url
  const [show, setShow] = useState(false)
  const [failed, setFailed] = useState(false)
  const label = (
    <>
      <span className="te-file-icon">
        {media === 'image' && url && !failed ? (
          <img alt="" loading="lazy" src={url} onError={() => setFailed(true)} />
        ) : (
          <Icon size={18} />
        )}
      </span>
      <span>
        <strong>{item.name}</strong>
        <small>
          {fileSize(item.size)}
          {item.file ? ' · Ready to upload' : ''}
        </small>
      </span>
    </>
  )
  return (
    <li className="te-file">
      {media ? (
        <button
          type="button"
          className="te-file-name"
          aria-label={'Preview ' + item.name}
          disabled={!url}
          onClick={() => {
            setShow(true)
            modal.current?.showModal()
          }}
        >
          {label}
        </button>
      ) : (
        <a className="te-file-name" href={download} download={item.name}>
          {label}
        </a>
      )}
      {download && (
        <a
          href={download}
          download={item.name}
          className="te-file-download"
          aria-label={'Download ' + item.name}
          title="Download"
        >
          <Download size={16} />
        </a>
      )}
      <button
        className="te-icon te-danger"
        type="button"
        title="Remove file"
        aria-label={'Remove ' + item.name}
        onClick={remove}
      >
        <X size={16} />
      </button>
      {media && (
        <dialog
          ref={modal}
          className="te-file-view"
          aria-label={'Preview ' + item.name}
          onCancel={(e) => e.stopPropagation()}
          onClose={() => setShow(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) modal.current?.close()
          }}
        >
          <header>
            <strong>{item.name}</strong>
            <button
              className="te-icon"
              type="button"
              aria-label="Close preview"
              onClick={() => modal.current?.close()}
            >
              <X size={17} />
            </button>
          </header>
          {show &&
            (failed ? (
              <p>Preview unavailable. Download the file to open it.</p>
            ) : media === 'image' ? (
              <img src={url} alt={item.name} onError={() => setFailed(true)} />
            ) : media === 'video' ? (
              <video controls playsInline src={url} onError={() => setFailed(true)} />
            ) : (
              <audio controls src={url} onError={() => setFailed(true)} />
            ))}
        </dialog>
      )}
    </li>
  )
}

export function Attachments({
  items,
  removed,
  hint,
  over,
  add,
  remove,
  undo,
  demo,
}: ReturnType<typeof useAttachments>['props']) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <section className="te-files" aria-label="Attachments">
      <input
        type="file"
        multiple
        hidden
        ref={picker}
        aria-label="Choose files"
        onChange={(e) => {
          if (e.target.files) add(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        className="te-file-drop"
        type="button"
        aria-label="Attach files"
        onClick={() => picker.current?.click()}
      >
        <Paperclip size={16} />
        <strong>Attach files</strong>
        <span>· Paste or drop files here</span>
        <small>25 MB each</small>
      </button>
      {over && (
        <div className="te-drop-overlay">
          <Paperclip size={22} /> Drop files to attach
        </div>
      )}
      {hint && (
        <p role="alert" className="te-error">
          {hint}
        </p>
      )}
      {!!items.length && (
        <ul>
          {items.map((item) => (
            <FileItem key={item.id} item={item} demo={demo} remove={() => remove(item)} />
          ))}
        </ul>
      )}
      {removed.map((item) => (
        <div key={item.id} className="te-file-undo">
          <span>Remove {item.name} on save</span>
          <button type="button" disabled={items.length >= maxFiles} onClick={() => undo(item)}>
            <RotateCcw size={14} /> Undo
          </button>
        </div>
      ))}
    </section>
  )
}
