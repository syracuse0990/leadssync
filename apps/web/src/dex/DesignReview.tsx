import { useEffect, useState, type FormEvent } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  Link2Off,
  LockKeyhole,
  PanelsTopLeft,
  Plus,
  Share2,
} from 'lucide-react'
import { Modal } from '../ui'
import { NextDeadline } from './ExpectedTimeline'
import { pendingApproval } from './workflow'
import { FilePicker } from './Files'
import { FeedbackFeed, ReviewDocument, prototypeLink, reviewDate } from './ReviewContent'
import type { Design, DexState, Send } from './types'

interface Props {
  state: DexState
  send: Send
  busy: boolean
  moduleId: string
  demo: boolean
  onDemoApprove?: () => void
  onRequirements: () => void
}

function problem(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function DesignForm({
  previous,
  moduleId,
  demo,
  send,
  busy,
  close,
  saved,
}: Pick<Props, 'moduleId' | 'demo' | 'send' | 'busy'> & {
  previous?: Design
  close: () => void
  saved: () => void
}) {
  const [title, setTitle] = useState(previous?.title ?? '')
  const [notes, setNotes] = useState(previous?.notes ?? '')
  const [flow, setFlow] = useState(previous?.flow ?? '')
  const [url, setURL] = useState(previous?.url ?? '')
  const [files, setFiles] = useState(previous?.files ?? [])
  const [uploading, setUploading] = useState(false)
  const [error, fail] = useState('')
  const locked = busy || uploading
  const valid = title.trim() && flow.trim() && (notes.trim() || url.trim() || files.length)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (locked || !valid) return
    if (url.trim() && !prototypeLink(url.trim())) {
      fail('Enter a complete HTTP or HTTPS link without a username or password.')
      return
    }
    fail('')
    try {
      await send({
        action: 'design',
        title: title.trim(),
        notes: notes.trim(),
        flow: flow.trim(),
        url: url.trim(),
        fileIds: files.map((file) => file.id),
      })
      saved()
    } catch (error) {
      fail(problem(error))
    }
  }

  return (
    <Modal
      wide
      title={previous ? 'New revision' : 'Create design'}
      onClose={() => {
        if (!locked) close()
      }}
    >
      <form className="stack dr-compose" onSubmit={submit}>
        {previous && (
          <p className="dr-hint">
            Version {previous.version} keeps its feedback. Saving a revision closes the current link and
            requires a new sign-off before development.
          </p>
        )}
        <label>
          Design title
          <input
            required
            data-focus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
            maxLength={160}
            placeholder="e.g. Sign-in and password recovery"
          />
        </label>
        <label>
          Design notes
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={busy}
            maxLength={8000}
            rows={3}
            placeholder="Describe the screens, important states and what changed."
          />
        </label>
        <label>
          Process flow
          <textarea
            value={flow}
            required
            onChange={(e) => setFlow(e.target.value)}
            disabled={busy}
            maxLength={8000}
            rows={3}
            placeholder="Walk through the steps a user takes, including exceptions."
          />
        </label>
        <label>
          Prototype URL
          <input
            value={url}
            type="url"
            onChange={(e) => setURL(e.target.value)}
            disabled={busy}
            maxLength={2048}
            placeholder="https://"
          />
        </label>
        <FilePicker
          moduleId={moduleId}
          purpose="design"
          demo={demo}
          files={files}
          onChange={setFiles}
          busy={busy}
          onUploading={setUploading}
        />
        <small>
          Include at least one of design notes, a prototype or a file. Reviewers will see all fields and
          files in this version when you share it.
        </small>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="secondary" disabled={locked} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={locked || !valid}>
            {busy ? 'Saving…' : previous ? 'Save revision' : 'Save design'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

type Issued = { token: string; expiresAt: string; designId: string }

function ShareDialog({
  state,
  send,
  busy,
  issued,
  remember,
  close,
  canShare,
}: Pick<Props, 'state' | 'send' | 'busy'> & {
  issued?: Issued
  remember: (value?: Issued) => void
  close: () => void
  canShare: boolean
}) {
  const { stakeholders, review } = state
  const design = state.designs.at(-1)!
  const [reviewer, choose] = useState(review?.stakeholderId ?? stakeholders[0]?.id ?? '')
  const [hours, expire] = useState('168')
  const [mode, change] = useState<'link' | 'replace' | 'revoke'>('link')
  const [error, fail] = useState('')
  const [copied, copy] = useState(false)
  const url =
    issued && issued.designId === design.id && issued.expiresAt === review?.expiresAt
      ? new URL('/s/ui/' + issued.token, location.origin).href
      : ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || (review && mode === 'link') || (mode === 'revoke' ? !review : !canShare)) return
    fail('')
    copy(false)
    try {
      if (mode === 'revoke') {
        await send({ action: 'revoke' })
        remember()
        close()
      } else {
        const result = await send({
          action: 'share',
          stakeholderId: reviewer,
          durationHours: Number(hours),
        })
        if (result.token && result.state.review)
          remember({
            token: result.token,
            expiresAt: result.state.review.expiresAt,
            designId: design.id,
          })
        change('link')
      }
    } catch (error) {
      fail(problem(error))
    }
  }

  async function copyURL() {
    try {
      await navigator.clipboard.writeText(url)
      copy(true)
      fail('')
    } catch {
      fail('Select the review link and copy it manually.')
    }
  }

  return (
    <Modal
      title="Share for review"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <form className="dr-share stack" onSubmit={submit}>
        <strong className="dr-target">
          <Share2 size={16} /> {design.title} · Version {design.version}
        </strong>
        {review && mode === 'revoke' ? (
          <>
            <p>
              The current link will stop working immediately. Existing feedback and sign-off stay on
              file.
            </p>
            <footer>
              <button type="button" className="secondary" disabled={busy} onClick={() => change('link')}>
                Cancel
              </button>
              <button className="primary danger" disabled={busy}>
                Revoke link
              </button>
            </footer>
          </>
        ) : review && mode === 'link' ? (
          <>
            <div>
              <strong>Shared for {stakeholders.find((s) => s.id === review.stakeholderId)?.name}</strong>
              <p>Expires {reviewDate.format(new Date(review.expiresAt))}</p>
            </div>
            {url ? (
              <>
                <div className="dr-link">
                  <input
                    aria-label="Public review link"
                    value={url}
                    readOnly
                    onFocus={(event) => event.target.select()}
                  />
                  <button type="button" className="primary" onClick={() => void copyURL()}>
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </div>
                <a href={url} className="text-link" target="_blank" rel="noopener noreferrer">
                  Preview review page <ExternalLink size={14} />
                </a>
                <small>
                  Copy the link before leaving this page. For privacy, it can’t be retrieved later.
                </small>
              </>
            ) : (
              <p>
                {canShare
                  ? 'The link is active. Replace it if you need a new URL.'
                  : 'The link stays available until it expires or you revoke access.'}
              </p>
            )}
            <footer>
              <button type="button" className="text-link dr-revoke" onClick={() => change('revoke')}>
                <Link2Off size={15} />
                Revoke link
              </button>
              {canShare && (
                <button type="button" className="secondary" onClick={() => change('replace')}>
                  Replace link
                </button>
              )}
            </footer>
          </>
        ) : canShare ? (
          <>
            <p>
              Anyone with this link can see the project, module and reviewer names, this design, files
              and public feedback. Requirements, evidence and team comments stay private.
            </p>
            <label>
              Reviewer
              <select required disabled={busy} value={reviewer} onChange={(e) => choose(e.target.value)}>
                {stakeholders.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} · {person.kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Link expires in
              <select disabled={busy} value={hours} onChange={(e) => expire(e.target.value)}>
                <option value="1">1 hour</option>
                <option value="24">1 day</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
              </select>
            </label>
            <p className="dr-hint">
              Anyone with the link can comment, request changes or sign off. Reviewers type their own
              names. LeadsSync does not verify their identity.
              {review && ' Replacing the link disables the previous URL.'}
            </p>
            <footer>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={review ? () => change('link') : close}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy || !reviewer}>
                {busy ? 'Creating…' : review ? 'Create replacement' : 'Create review link'}
              </button>
            </footer>
          </>
        ) : (
          <p>Sharing is closed for this version.</p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

function TeamComment({ busy, send }: Pick<Props, 'busy' | 'send'>) {
  const [text, write] = useState('')
  const [error, fail] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!text.trim() || busy) return
    fail('')
    try {
      await send({ action: 'comment', text: text.trim() })
      write('')
    } catch (error) {
      fail(problem(error))
    }
  }
  return (
    <form className="dr-panel dr-team stack" onSubmit={submit}>
      <label>
        <span>
          <LockKeyhole size={14} /> Team comment
        </span>
        <textarea
          rows={3}
          value={text}
          required
          maxLength={2000}
          placeholder="Only your project team can see this comment."
          onChange={(e) => write(e.target.value)}
          disabled={busy}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy || !text.trim()}>
        Post comment
      </button>
    </form>
  )
}

export function DesignReview({
  state,
  send,
  busy,
  moduleId,
  demo,
  onDemoApprove,
  onRequirements,
}: Props) {
  const [dialog, open] = useState<'edit' | 'share'>()
  const [issued, remember] = useState<Issued>()
  const [selected, select] = useState<string>()
  const [now, tick] = useState(() => Date.now())
  const latest = state.designs.at(-1)
  const design = state.designs.find((d) => d.id === selected) ?? latest
  const archived = design !== latest || state.stage === 'discovery'
  const changes = design?.feedback.some((item) => item.kind === 'changes')
  const canShare = !archived && !changes && state.stage === 'review' && !!state.stakeholders.length
  const active = state.review && Date.parse(state.review.expiresAt) > now
  const canEdit =
    design === latest &&
    ['discovery', 'review', 'development', 'qa'].includes(state.stage) &&
    !!state.requirements.length
  const close = () => open(undefined)

  useEffect(() => {
    if (!state.review) return
    const timer = window.setInterval(() => tick(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [state.review])

  return (
    <section className="dr-surface" aria-label="UI documentation">
      {pendingApproval(state.stage) && <NextDeadline state={state} onClick={onRequirements} />}
      {design ? (
        <>
          <div className="dr-toolbar">
            <label>
              <span>Version history</span>
              <select
                aria-label="Design version"
                value={design.id}
                onChange={(e) => select(e.target.value === latest?.id ? undefined : e.target.value)}
              >
                {state.designs.toReversed().map((item) => (
                  <option key={item.id} value={item.id}>
                    Version {item.version}
                    {item === latest ? ' · Latest' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div>
              {canEdit && (
                <button type="button" className="secondary" disabled={busy} onClick={() => open('edit')}>
                  <Plus /> New revision
                </button>
              )}
              {!demo && !archived && (canShare || active) && (
                <button type="button" className="primary" disabled={busy} onClick={() => open('share')}>
                  <Share2 />
                  {active ? 'Manage link' : 'Share for review'}
                </button>
              )}
              {demo && canShare && onDemoApprove && (
                <button type="button" className="primary" disabled={busy} onClick={onDemoApprove}>
                  Simulate sign-off
                </button>
              )}
            </div>
          </div>
          {design === latest && state.stage === 'discovery' ? (
            <p className="dr-hint">
              Requirements changed. Save a revision that reflects the updated scope before sharing.
            </p>
          ) : !archived && changes ? (
            <p className="dr-hint">
              The reviewer requested changes. Address the feedback in a new revision before sign-off.
            </p>
          ) : demo && canShare ? (
            <p className="dr-hint">
              Public links require a signed-in workspace. Simulate sign-off to try development in this
              demo.
            </p>
          ) : null}
          <div className="dr-grid">
            <ReviewDocument design={design} demo={demo} archived={archived} />
            <div className="dr-rail">
              {!archived && <TeamComment key={design.id} send={send} busy={busy} />}
              <FeedbackFeed feedback={design.feedback} />
            </div>
          </div>
        </>
      ) : (
        <div className="dr-panel dr-empty">
          <PanelsTopLeft size={28} />
          <h3>Document the UI and process flow</h3>
          <p>
            {canEdit
              ? 'Add screens, notes or a prototype and explain how people move through the module. Each revision keeps its own feedback.'
              : 'Add a requirement first. Then you can document the screens and process flow for review.'}
          </p>
          {canEdit ? (
            <button className="primary" type="button" disabled={busy} onClick={() => open('edit')}>
              <Plus />
              Create design
            </button>
          ) : (
            <button type="button" className="secondary" onClick={onRequirements}>
              Open requirements
            </button>
          )}
        </div>
      )}
      {dialog === 'edit' && canEdit && (
        <DesignForm
          key={latest?.id}
          moduleId={moduleId}
          demo={demo}
          previous={latest}
          busy={busy}
          send={send}
          close={close}
          saved={() => {
            remember(undefined)
            select(undefined)
            close()
          }}
        />
      )}
      {dialog === 'share' && latest && (
        <ShareDialog
          key={latest.id}
          state={active ? state : { ...state, review: null }}
          send={send}
          busy={busy}
          canShare={canShare}
          issued={issued}
          remember={remember}
          close={close}
        />
      )}
    </section>
  )
}
