import { useState, useRef, type ChangeEvent } from 'react'
import { Mail, Upload } from 'lucide-react'
import type { Snapshot, User } from '../types'
import { request } from '../api'
import { errorMessage, type WorkspaceStore } from '../workspace'
import './branding.css'

export function WorkspaceIcon({ workspace, demo }: { workspace: Snapshot['workspace']; demo: boolean }) {
  const [broken, fail] = useState<number>()
  return (
    <span className="workspace-icon">
      {demo ? (
        <svg viewBox="0 0 32 32" width="25" fill="none" stroke="currentColor" strokeWidth="2.2">
          <ellipse cx="16" cy="16" rx="8" ry="12" transform="rotate(40 16 16)" />
          <ellipse cx="16" cy="16" rx="8" ry="12" transform="rotate(-40 16 16)" />
        </svg>
      ) : workspace.logoVersion > 0 && broken !== workspace.logoVersion ? (
        <img
          src={'/api/workspace/logo?v=' + workspace.logoVersion}
          alt=""
          onError={() => fail(workspace.logoVersion)}
        />
      ) : (
        workspace.name[0]
      )}
    </span>
  )
}

export function VerificationNotice({ user }: { user: User }) {
  const [busy, setBusy] = useState(false)
  const [message, announce] = useState('')
  if (user.verified || !user.verificationRequired) return null
  async function resend() {
    setBusy(true)
    try {
      await request('resend-verification', 'POST', {})
      announce('Check your inbox. We send at most one link per minute.')
    } catch (err) {
      announce(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="verify-notice" role="status">
      <Mail size={16} />
      <span>{message || 'Check ' + user.email + ' to verify your account.'}</span>
      <button type="button" onClick={() => void resend()} disabled={busy}>
        {busy ? 'Requesting…' : 'Resend link'}
      </button>
    </div>
  )
}

async function resize(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw Error('Choose a PNG, JPG or WebP file under 5 MB.')
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 160
  const ctx = canvas.getContext('2d')!
  const ratio = Math.min(160 / image.width, 160 / image.height)
  const width = image.width * ratio,
    height = image.height * ratio
  ctx.drawImage(image, (160 - width) / 2, (160 - height) / 2, width, height)
  image.close()
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Image could not be resized.'))),
      'image/png',
    )
  })
}
export function LogoUpload({ store }: { store: WorkspaceStore }) {
  const file = useRef<HTMLInputElement>(null)
  const [message, announce] = useState('')
  const [busy, setBusy] = useState(false)
  const { workspace, user } = store.data
  const verify = user.verificationRequired && !user.verified
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0]
    if (!selected) return
    e.target.value = ''
    setBusy(true)
    announce('')
    try {
      const body = await resize(selected)
      const response = await fetch('/api/workspace/logo', {
        method: 'PUT',
        headers: { 'X-LeadsSync': '1' },
        body,
      })
      if (!response.ok) throw Error((await response.json()).error || 'Upload failed.')
      await store.refresh()
      announce('Workspace logo saved.')
    } catch (error) {
      announce(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ls-brand-upload">
      <div>
        <WorkspaceIcon workspace={workspace} demo={false} />
        <input
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => void upload(e)}
          ref={file}
          aria-label="Workspace logo"
        />
        <button
          className="secondary"
          type="button"
          onClick={() => file.current?.click()}
          disabled={verify || busy}
        >
          <Upload />
          {busy ? 'Uploading…' : 'Upload logo'}
        </button>
      </div>
      <small role="status">
        {message ||
          (verify
            ? 'Verify your email before uploading a logo.'
            : 'PNG, JPG or WebP up to 5 MB. Changes save immediately.')}
      </small>
    </div>
  )
}
