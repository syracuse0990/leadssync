import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownToLine, FileText, PanelsTopLeft, Paperclip, X } from 'lucide-react'
import {
  clipboardFiles,
  fileSize,
  getDemoFile,
  maxBytes,
  maxFiles,
  mediaType,
  putDemoFile,
} from '../attachments'
import type { Attachment } from '../types'
import { errorMessage } from '../workspace'
import { Modal } from '../ui'
import './files.css'

const AttachFrame = lazy(() => import('../design/AttachFrame'))

type Source = { demo?: boolean; token?: string }
type ListProps = Source & { files: Attachment[]; remove?: (file: Attachment) => void }

export async function demoMetadata(id: string): Promise<Attachment> {
  const file = await getDemoFile(id)
  if (!file) throw Error('File missing from this browser. Attach the file again.')
  return { id, name: file.name, mimeType: file.type, size: file.size }
}

async function upload(moduleId: string, purpose: string, file: File, demo: boolean) {
  if (demo) {
    const id = crypto.randomUUID()
    await putDemoFile(id, file)
    return demoMetadata(id)
  }
  const query = new URLSearchParams({ name: file.name, purpose })
  const response = await fetch('/api/modules/' + moduleId + '/files?' + query, {
    method: 'POST',
    headers: { 'X-LeadsSync': '1', 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
  if (!response.ok)
    throw Error((await response.json().catch(() => null))?.error || 'Upload failed. Try again.')
  return response.json() as Promise<Attachment>
}

function FileCard({
  file,
  demo,
  token,
  remove,
}: Source & { file: Attachment; remove?: ListProps['remove'] }) {
  const [preview, open] = useState(false)
  const [local, setLocal] = useState<string>()
  useEffect(() => {
    if (!demo) return
    let stale = false
    let url: string | undefined
    getDemoFile(file.id)
      .then((f) => {
        if (f && !stale) {
          url = URL.createObjectURL(f)
          setLocal(url)
        }
      })
      .catch(() => {})
    return () => {
      stale = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [demo, file.id])
  const url = demo
    ? local
    : token
      ? '/api/shared/ui/' + token + '/files/' + file.id
      : '/api/module-files/' + file.id
  const type = mediaType(file.mimeType)
  const description = (
    <span className="dx-file-text">
      <strong>{file.name}</strong>
      <small>{fileSize(file.size)}</small>
    </span>
  )
  return (
    <div className="dx-file">
      {type ? (
        <button
          type="button"
          aria-label={'Preview ' + file.name}
          disabled={!url}
          onClick={() => open(true)}
        >
          {type === 'image' ? <img src={url} alt="" loading="lazy" /> : <FileText size={22} />}
          {description}
        </button>
      ) : (
        <span>
          <FileText size={22} />
          {description}
        </span>
      )}
      {url && (
        <a
          download={file.name}
          aria-label={'Download ' + file.name}
          href={demo ? url : url + '?download=1'}
          rel="noreferrer"
        >
          <ArrowDownToLine size={16} />
        </a>
      )}
      {remove && (
        <button
          type="button"
          aria-label={'Remove ' + file.name}
          className="icon-btn"
          onClick={() => remove(file)}
        >
          <X size={16} />
        </button>
      )}
      {preview && url && (
        <Modal title={file.name} onClose={() => open(false)} wide>
          <div className="dx-preview">
            {type === 'image' ? (
              <img src={url} alt={file.name} />
            ) : type === 'video' ? (
              <video src={url} controls />
            ) : (
              <audio src={url} controls />
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

export function FileList({ files, ...props }: ListProps) {
  if (!files.length) return null
  return (
    <div className="dx-files">
      {files.map((file) => (
        <FileCard key={file.id} {...props} file={file} />
      ))}
    </div>
  )
}

type PickerProps = {
  files: Attachment[]
  onChange: (files: Attachment[]) => void
  moduleId: string
  demo: boolean
  purpose: 'design' | 'evidence'
  busy: boolean
  onUploading: (busy: boolean) => void
}

export function FilePicker({
  files,
  onChange,
  moduleId,
  demo,
  purpose,
  busy,
  onUploading,
}: PickerProps) {
  const [problem, fail] = useState('')
  const [uploading, working] = useState(false)
  const [picking, pick] = useState(false)
  const disabled = busy || uploading
  const full = files.length >= maxFiles
  async function add(batch: File[]) {
    if (disabled || !batch.length) return
    fail('')
    if (files.length + batch.length > maxFiles) return fail('Attach up to 12 files.')
    if (batch.some((f) => !f.size || f.size > maxBytes))
      return fail('Choose nonempty files up to 25 MB each.')
    working(true)
    onUploading(true)
    const next = [...files]
    try {
      for (const file of batch) {
        next.push(await upload(moduleId, purpose, file, demo))
        onChange([...next])
      }
    } catch (error) {
      fail(errorMessage(error))
    } finally {
      working(false)
      onUploading(false)
    }
  }
  return (
    <div className="dx-upload">
      <FileList
        files={files}
        demo={demo}
        remove={disabled ? undefined : (file) => onChange(files.filter((f) => f.id !== file.id))}
      />
      <label
        tabIndex={0}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void add([...e.dataTransfer.files])
        }}
        onPaste={(e) => {
          const batch = clipboardFiles(e.clipboardData)
          if (batch.length) {
            e.preventDefault()
            void add(batch)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.currentTarget.control?.click()
          }
        }}
      >
        <Paperclip size={16} />
        <input
          hidden
          type="file"
          aria-label={purpose === 'design' ? 'Design files' : 'Evidence files'}
          multiple
          disabled={disabled}
          onChange={(e) => {
            void add([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        {uploading ? 'Uploading…' : 'Attach, drop or paste files'}
        <small>25 MB each</small>
      </label>
      {purpose === 'design' && (
        <button
          className="text-link"
          type="button"
          style={{ marginTop: 8 }}
          disabled={disabled || full}
          aria-haspopup="dialog"
          title={
            full ? 'Remove a file to attach another snapshot' : 'Attach a PNG from your Design library'
          }
          onClick={() => pick(true)}
        >
          <PanelsTopLeft size={15} /> From Design
        </button>
      )}
      {picking &&
        purpose === 'design' &&
        createPortal(
          <Modal wide title="Attach from Design" onClose={() => pick(false)}>
            <Suspense fallback={<p role="status">Opening Design…</p>}>
              <AttachFrame
                demo={demo}
                disabled={disabled || full}
                close={() => pick(false)}
                attach={(file) => {
                  pick(false)
                  void add([file])
                }}
              />
            </Suspense>
          </Modal>,
          document.body,
        )}
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
    </div>
  )
}
