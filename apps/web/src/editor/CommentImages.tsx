import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, ImageOff, X } from 'lucide-react'
import { fileSize, getDemoFile } from '../attachments'
import type { Attachment } from '../types'

function Preview({ src, name, close }: { src: string; name: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="te-file-view"
      aria-label={'Preview comment image ' + name}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <header>
        <strong>{name}</strong>
        <button type="button" className="te-icon" aria-label="Close preview" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <img src={src} alt={name} />
    </dialog>
  )
}

type Props = {
  file: File | Attachment
  demo: boolean
  onRemove?: () => void
  disabled?: boolean
}

export function CommentImage({ file, demo, onRemove, disabled }: Props) {
  const source = file instanceof File ? file : file.id
  const remote = typeof source === 'string' && !demo
  const [local, setLocal] = useState<{ source: File | string; url: string }>()
  const [failed, setFailed] = useState<string>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (remote) return
    let active = true
    let url = ''
    async function load() {
      const blob = typeof source === 'string' ? await getDemoFile(source).catch(() => undefined) : source
      if (!active) return
      if (blob) url = URL.createObjectURL(blob)
      setLocal({ source, url })
    }
    void load()
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [source, remote])
  const url = remote
    ? '/api/attachments/' + encodeURIComponent(source)
    : local?.source === source
      ? local.url
      : undefined
  const unavailable = url === '' || (!!url && url === failed)

  return (
    <div className="te-comment-tile">
      <button
        type="button"
        className="te-comment-thumb"
        aria-label={'Preview comment image ' + file.name}
        title={unavailable ? 'Image unavailable' : file.name + ' · ' + fileSize(file.size)}
        disabled={!url || unavailable || disabled}
        onClick={() => setOpen(true)}
      >
        {unavailable ? (
          <ImageOff size={18} />
        ) : (
          url && <img loading="lazy" src={url} alt={file.name} onError={() => setFailed(url)} />
        )}
      </button>
      {onRemove ? (
        <button
          type="button"
          className="te-comment-action"
          disabled={disabled}
          aria-label={'Remove comment image ' + file.name}
          title="Remove image"
          onClick={onRemove}
        >
          <X size={15} />
        </button>
      ) : (
        url && (
          <a
            className="te-comment-action"
            href={remote ? url + '?download=true' : url}
            download={file.name}
            title="Download image"
            aria-label={'Download comment image ' + file.name}
          >
            <Download size={15} />
          </a>
        )
      )}
      {open && url && <Preview src={url} name={file.name} close={() => setOpen(false)} />}
    </div>
  )
}
