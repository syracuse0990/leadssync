import { ArrowUpRight, CheckCircle2, History, LockKeyhole, MessageSquare, RotateCcw } from 'lucide-react'
import { Avatar } from '../shared'
import { FileList } from './Files'
import type { Design, Feedback } from './types'
import './review.css'

export const reviewDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function prototypeLink(value: string) {
  try {
    const url = new URL(value)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password)
      return url
  } catch {
    // Plain text and relative locations are never navigable.
  }
}

export function ReviewDocument({
  design,
  demo,
  token,
  archived,
}: {
  design: Design
  demo?: boolean
  token?: string
  archived?: boolean
}) {
  const link = prototypeLink(design.url)
  const signed = design.feedback.find((item) => item.kind === 'approve')
  const changes = design.feedback.some((item) => item.kind === 'changes')
  return (
    <article className="dr-panel dr-document">
      <div className="dr-meta">
        <span>Version {design.version}</span>
        {archived && (
          <span>
            <History size={14} /> Previous version
          </span>
        )}
        {signed ? (
          <span className="dr-accepted">
            <CheckCircle2 size={14} /> Signed off
          </span>
        ) : changes ? (
          <span className="dr-changes">
            <RotateCcw size={13} /> Changes requested
          </span>
        ) : (
          !archived && <span className="dr-reviewing">Awaiting sign-off</span>
        )}
      </div>
      <h2>{design.title}</h2>
      {design.notes && <p>{design.notes}</p>}
      {link && (
        <a className="dr-prototype" href={link.href} target="_blank" rel="noopener noreferrer">
          Open prototype <span>{link.host}</span>
          <ArrowUpRight size={15} />
        </a>
      )}
      {!!design.files.length && (
        <section>
          <h3>Screens &amp; files</h3>
          <FileList files={design.files} demo={demo} token={token} />
        </section>
      )}
      <section>
        <h3>Process flow</h3>
        <p>{design.flow}</p>
      </section>
      {signed && (
        <div className="dr-signature">
          <CheckCircle2 size={18} />
          <div>
            <strong>{signed.author} approved the design and process flow.</strong>
            <time dateTime={signed.at}>{reviewDate.format(new Date(signed.at))}</time>
          </div>
        </div>
      )}
    </article>
  )
}

export function FeedbackFeed({ feedback }: { feedback: Feedback[] }) {
  return (
    <section className="dr-panel dr-feedback" aria-label="Review history">
      <h3>
        <MessageSquare size={16} /> Feedback <span>{feedback.length}</span>
      </h3>
      {feedback.length ? (
        <ol>
          {feedback.toReversed().map(({ author, text, kind, at, internal, reviewer }, index) => (
            <li key={at + index}>
              <Avatar member={{ id: author, name: author }} size={28} />
              <div>
                <strong>{author}</strong>
                {internal && (
                  <small>
                    <LockKeyhole size={11} /> Team only
                  </small>
                )}
                {kind === 'approve' && <small className="dr-accepted">Signed off</small>}
                {kind === 'changes' && <small className="dr-changes">Changes requested</small>}
                <time dateTime={at}>{reviewDate.format(new Date(at))}</time>
                {reviewer && (
                  <span className="dr-recipient">Link for {reviewer} · Self-reported name</span>
                )}
                {text && <p>{text}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p>No feedback on this version yet.</p>
      )}
    </section>
  )
}
