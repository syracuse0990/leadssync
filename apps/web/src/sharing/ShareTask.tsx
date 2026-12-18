import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Clock3,
  Copy,
  ExternalLink,
  Globe2,
  Link2Off,
  MessageCircle,
  Paperclip,
} from 'lucide-react'
import { request } from '../api'
import { Modal } from '../ui'
import type { Task } from '../types'
import './share.css'

interface Share {
  expiresAt: string
  includeAttachments: boolean
  includeComments: boolean
  views: number
}
type Created = Share & { token: string }
interface Props {
  task: Task
  verified: boolean
  busy: boolean
  dirty: boolean
}

const expiry = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function ShareTask({ task, verified, busy, dirty }: Props) {
  const [open, setOpen] = useState(false)
  // The server only stores a digest. Never write the public token to workspace
  // data or browser storage. Keep it available while this task stays open.
  const [created, remember] = useState<Created>()
  return (
    <>
      <button
        type="button"
        className="te-share"
        disabled={busy}
        title="Share task publicly"
        onClick={() => setOpen(true)}
      >
        <Globe2 size={15} /> Share
      </button>
      {open &&
        createPortal(
          <ShareDialog
            task={task}
            dirty={dirty}
            verified={verified}
            created={created}
            remember={remember}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  )
}

interface DialogProps extends Omit<Props, 'busy'> {
  created?: Created
  remember: (share?: Created) => void
  close: () => void
}

function ShareDialog({ task, dirty, verified, created, remember, close }: DialogProps) {
  const path = 'tasks/' + task.id + '/share'
  const [share, setShare] = useState<Share | null>()
  const [mode, setMode] = useState<'status' | 'replace' | 'revoke'>('status')
  const [duration, setDuration] = useState('168')
  const [days, setDays] = useState('14')
  const [files, setFiles] = useState(false)
  const [comments, setComments] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const url =
    share && created?.expiresAt === share.expiresAt
      ? new URL('/s/' + created.token, location.origin).href
      : ''

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const res = await fetch('/api/' + path, { cache: 'no-store', signal: controller.signal })
      if (!res.ok) throw Error('Could not load the sharing settings. Close and try again.')
      const active: Share | null = await res.json()
      if (controller.signal.aborted) return
      setShare(active)
      setFiles(active?.includeAttachments ?? false)
      setComments(active?.includeComments ?? false)
    }
    if (verified)
      void load().catch(() => {
        if (!controller.signal.aborted) setError('Could not load sharing settings. Close and try again.')
      })
    return () => controller.abort()
  }, [path, verified])

  useEffect(() => {
    if (!share) return
    const timer = setInterval(() => {
      if (Date.parse(share.expiresAt) <= Date.now()) {
        setShare(null)
        setMode('status')
        setError('This link expired. Create a new one to continue sharing.')
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [share])

  async function submit() {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (mode === 'revoke') {
        await request(path, 'DELETE')
        setShare(null)
        remember()
        setFiles(false)
        setComments(false)
      } else {
        const next = await request<Created>(path, 'POST', {
          durationHours: duration === 'custom' ? Number(days) * 24 : Number(duration),
          includeAttachments: files,
          includeComments: comments,
        })
        remember(next)
        setShare(next)
      }
      setMode('status')
      setCopied(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update sharing.')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setError('')
    } catch {
      setError('Select and copy the public link above.')
    }
  }

  return (
    <Modal
      title="Share task publicly"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="share-settings">
        <div className="share-target">
          <Globe2 size={17} />
          <strong>{task.title}</strong>
        </div>
        {!verified ? (
          <p>Verify your email before creating a public link.</p>
        ) : share === undefined ? (
          !error && <p role="status">Loading sharing settings…</p>
        ) : mode === 'revoke' ? (
          <>
            <p>
              Anyone with this link will lose access. To share again, you’ll need to create a new link.
            </p>
            <footer>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setMode('status')}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary danger"
                disabled={busy}
                onClick={() => void submit()}
              >
                Revoke access
              </button>
            </footer>
          </>
        ) : share && mode === 'status' ? (
          <>
            <div className="share-current">
              <strong>
                <Check size={16} /> Public link active
              </strong>
              <p>
                Expires {expiry.format(new Date(share.expiresAt))} · {share.views}{' '}
                {share.views === 1 ? 'view' : 'views'}
              </p>
              <p>
                {share.includeAttachments && share.includeComments
                  ? 'Includes files, image notes and comments.'
                  : share.includeAttachments
                    ? 'Includes files and image notes. Comments are private.'
                    : share.includeComments
                      ? 'Includes comment text. Files and image notes are private.'
                      : 'Files, image notes and comments are private.'}
              </p>
            </div>
            {url ? (
              <>
                <div className="share-url">
                  <input
                    aria-label="Public link"
                    readOnly
                    value={url}
                    onFocus={(event) => event.target.select()}
                  />
                  <button type="button" className="primary" onClick={() => void copy()}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <a href={url} target="_blank" rel="noreferrer">
                  Preview public page <ExternalLink size={14} />
                </a>
                <small>
                  Copy the link before leaving this task. For privacy, it can’t be retrieved later.
                </small>
              </>
            ) : (
              <p>The original link is still active. Replace it to get a new URL.</p>
            )}
            <footer>
              <button type="button" className="share-revoke" onClick={() => setMode('revoke')}>
                <Link2Off size={15} /> Revoke link
              </button>
              <button type="button" className="secondary" onClick={() => setMode('replace')}>
                Replace link
              </button>
            </footer>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <p>
              Anyone with this link can view the saved task, including its project name, people,
              description, checklist and future updates.
            </p>
            {dirty && (
              <p className="share-warning">Your unsaved edits will appear only after you save them.</p>
            )}
            <label className="share-expiry">
              <Clock3 size={15} /> Link expires in
              <select
                aria-label="Link expires in"
                disabled={busy}
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
              >
                <option value="1">1 hour</option>
                <option value="24">1 day</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
                <option value="8760">1 year</option>
                <option value="custom">Custom days</option>
              </select>
            </label>
            {duration === 'custom' && (
              <label className="share-expiry">
                Days (1–365)
                <input
                  type="number"
                  aria-label="Days"
                  required
                  min={1}
                  max={365}
                  step={1}
                  disabled={busy}
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                />
              </label>
            )}
            <div className="share-options">
              <label>
                <Paperclip size={16} />
                <span>
                  Include attachments<small>Files, description images and their notes</small>
                </span>
                <input
                  type="checkbox"
                  aria-label="Include attachments"
                  disabled={busy}
                  checked={files}
                  onChange={(e) => setFiles(e.target.checked)}
                />
              </label>
              <label>
                <MessageCircle size={16} />
                <span>
                  Include comments
                  <small>
                    {files ? 'Comment text, authors and images' : 'Comment text and author names only'}
                  </small>
                </span>
                <input
                  type="checkbox"
                  aria-label="Include comments"
                  disabled={busy}
                  checked={comments}
                  onChange={(e) => setComments(e.target.checked)}
                />
              </label>
            </div>
            {share && (
              <p className="share-warning">
                Replacing this link will immediately disable the previous URL.
              </p>
            )}
            <footer>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={share ? () => setMode('status') : close}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Creating…' : share ? 'Create replacement' : 'Create public link'}
              </button>
            </footer>
          </form>
        )}
        {error && (
          <p className="share-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
