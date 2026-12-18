import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, Clock3, Link2Off } from 'lucide-react'
import { FeedbackFeed, ReviewDocument, reviewDate } from './ReviewContent'
import type { PublicReviewData, ReviewAction } from './types'

// Public pages never fetch the private workspace. Keep bearer links out of
// outgoing referrers and never rely on the visitor's LeadsSync session.
function useReview(token: string) {
  const [review, show] = useState<PublicReviewData>()
  const [error, report] = useState<'expired' | 'offline'>()
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  const expires = useRef(0)
  const writing = useRef(false)

  const invalidate = useCallback(() => {
    latest.current++
    expires.current = 0
    show(undefined)
    report('expired')
  }, [])

  const request = useCallback(
    async (action?: ReviewAction, signal?: AbortSignal) => {
      if (writing.current) return
      if (!/^[a-f0-9]{64}$/.test(token)) return invalidate()
      const ticket = ++latest.current
      if (action) {
        writing.current = true
        setBusy(true)
      }
      try {
        const response = await fetch('/api/shared/ui/' + token, {
          signal,
          method: action ? 'POST' : 'GET',
          body: action ? JSON.stringify(action) : undefined,
          headers: action ? { 'Content-Type': 'application/json', 'X-LeadsSync': '1' } : undefined,
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        })
        if (signal?.aborted || ticket !== latest.current) return
        if ([403, 404, 410].includes(response.status)) return invalidate()
        if (!response.ok) {
          const details = await response.json().catch(() => null)
          throw Error(details?.error || 'Could not reach the review. Please try again.')
        }
        const result: PublicReviewData = await response.json()
        if (signal?.aborted || ticket !== latest.current) return
        const now = Date.now()
        const server = Date.parse(response.headers.get('date') ?? '') || now
        expires.current = now + Date.parse(result.expiresAt) - server
        if (!Number.isFinite(expires.current) || expires.current <= now) return invalidate()
        show(result)
        report(undefined)
      } catch (e) {
        if (action) throw e
        if (!signal?.aborted && ticket === latest.current) report('offline')
      } finally {
        if (action) {
          writing.current = false
          setBusy(false)
        }
      }
    },
    [token, invalidate],
  )

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow, noarchive'
    document.head.append(robots)
    const controller = new AbortController()
    const refresh = () => void request(undefined, controller.signal)
    function check() {
      if (expires.current && Date.now() >= expires.current) invalidate()
      else if (expires.current && !document.hidden) refresh()
    }
    const load = window.setTimeout(refresh, 0)
    const poll = window.setInterval(check, 30_000)
    const expiry = window.setInterval(() => {
      if (expires.current && Date.now() >= expires.current) invalidate()
    }, 1000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      controller.abort()
      robots.remove()
      window.clearTimeout(load)
      window.clearInterval(poll)
      window.clearInterval(expiry)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [request, invalidate])
  return { review, error, busy, request }
}

const decisions = {
  comment: ['Comment', 'Post comment', 'What feedback would you like to share?'],
  changes: [
    'Request changes',
    'Send request',
    'What should change before you can approve this version?',
  ],
  approve: ['Sign off', 'Confirm sign-off', 'Add an optional note for the team'],
}

type Decision = ReviewAction['kind']

function ReviewForm({
  review,
  busy,
  request,
}: {
  review: PublicReviewData
  busy: boolean
  request: (action: ReviewAction) => Promise<void>
}) {
  const [kind, decide] = useState<Decision>('comment')
  const [author, identify] = useState('')
  const [text, write] = useState('')
  const [confirmed, confirm] = useState(false)
  const [error, fail] = useState('')
  const [notice, notify] = useState('')
  const { design } = review
  const changes = design.feedback.some((entry) => entry.kind === 'changes')
  const choice = changes ? 'comment' : kind
  const approving = choice === 'approve'
  const valid = author.trim() && (approving ? confirmed : text.trim())

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    fail('')
    notify('')
    try {
      await request({ kind: choice, author: author.trim(), text: text.trim(), designId: design.id })
      write('')
      decide('comment')
      confirm(false)
      if (choice === 'comment') notify('Comment posted.')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save feedback. Please try again.')
    }
  }

  return (
    <form className="dr-panel dr-form stack" onSubmit={submit}>
      <h3>Review for {review.reviewer}</h3>
      {changes ? (
        <p className="dr-hint">
          Changes were requested. You can keep commenting while the team prepares a new version for
          sign-off.
        </p>
      ) : (
        <div className="dr-actions" role="group" aria-label="Review action">
          {(Object.keys(decisions) as Decision[]).map((key) => (
            <button
              key={key}
              type="button"
              disabled={busy}
              aria-pressed={key === choice}
              onClick={() => {
                decide(key)
                confirm(false)
                fail('')
                notify('')
              }}
            >
              {decisions[key][0]}
            </button>
          ))}
        </div>
      )}
      <label>
        Your full name
        <input
          autoComplete="name"
          required
          maxLength={120}
          disabled={busy}
          value={author}
          onChange={(event) => identify(event.target.value)}
        />
      </label>
      <label>
        Feedback
        <textarea
          rows={3}
          required={!approving}
          maxLength={2000}
          disabled={busy}
          value={text}
          onChange={(event) => {
            write(event.target.value)
            notify('')
          }}
          placeholder={decisions[choice][2]}
        />
      </label>
      {approving ? (
        <div className="dr-accept">
          <label>
            <input
              type="checkbox"
              required
              disabled={busy}
              checked={confirmed}
              onChange={(event) => confirm(event.target.checked)}
            />
            I approve this UI design and process flow.
          </label>
          <p>
            Signing off on version {design.version} moves this module to development and closes feedback.
          </p>
        </div>
      ) : choice === 'changes' ? (
        <p className="dr-hint">The team must submit a new version before sign-off.</p>
      ) : null}
      <small>Your name and response are visible to the team and other people with this link.</small>
      <button className="primary" disabled={!valid || busy}>
        {busy ? 'Sending…' : decisions[choice][1]}
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="dr-notice">
          <CheckCircle2 size={15} />
          {notice}
        </p>
      )}
    </form>
  )
}

export default function PublicReview({ token }: { token: string }) {
  const { review, error, busy, request } = useReview(token)
  useEffect(() => {
    document.title = (review?.design.title ?? 'Design review') + ' · LeadsSync'
  }, [review?.design.title])

  const signed = review?.design.feedback.some((item) => item.kind === 'approve')
  return (
    <div className="dr-public">
      <header>
        <div>
          <a href="/" rel="noreferrer">
            <img src="/logo.svg" alt="" width="26" height="26" />
            LeadsSync
          </a>
          <span>Design review</span>
          {review && (
            <time dateTime={review.expiresAt}>
              <Clock3 size={14} /> Expires {reviewDate.format(new Date(review.expiresAt))}
            </time>
          )}
        </div>
      </header>
      {review ? (
        <main className="dr-surface">
          <div className="dr-context">
            <span>{review.projectName}</span>
            <h1>{review.moduleName}</h1>
          </div>
          {error === 'offline' && (
            <p role="alert" className="dr-hint">
              Connection interrupted. Check your connection or refresh before responding.
            </p>
          )}
          <div className="dr-grid">
            <ReviewDocument design={review.design} token={token} />
            <div className="dr-rail">
              {signed ? (
                <section className="dr-panel dr-closed" role="status">
                  <CheckCircle2 size={20} />
                  <div>
                    <h3>Sign-off recorded</h3>
                    <p>Feedback is closed for version {review.design.version}.</p>
                  </div>
                </section>
              ) : (
                <ReviewForm key={review.design.id} review={review} request={request} busy={busy} />
              )}
              <FeedbackFeed feedback={review.design.feedback.filter((item) => !item.internal)} />
            </div>
          </div>
        </main>
      ) : error ? (
        <main className="dr-unavailable">
          <Link2Off size={26} />
          {error === 'expired' ? (
            <>
              <h1>This review is no longer available</h1>
              <p>
                The link may have expired or the team may have published a new version. Ask the sender
                for a new review link.
              </p>
            </>
          ) : (
            <>
              <h1>Couldn’t load this review</h1>
              <button type="button" className="secondary" onClick={() => void request()}>
                Try again
              </button>
            </>
          )}
        </main>
      ) : (
        <main className="dr-unavailable" role="status">
          Opening design review…
        </main>
      )}
    </div>
  )
}
