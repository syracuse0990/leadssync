import { useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Avatar } from '../shared'
import type { Activity, Comment, Member, User } from '../types'

type Props = {
  user: User
  members: Member[]
  comments: Comment[]
  activities: Activity[]
  text: string
  busy: boolean
  onType: (text: string) => void
  onPost: () => void
}

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function Discussion({ user, members, comments, activities, text, busy, onType, onPost }: Props) {
  const [tab, setTab] = useState<'comments' | 'activity'>('comments')
  const showComments = tab === 'comments'
  const feed = [...(showComments ? comments : activities)].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  )
  const authors = new Map(members.map((member) => [member.id, member]))

  return (
    <section className="te-discussion" aria-label="Discussion">
      <div className="te-switch">
        <button type="button" aria-pressed={showComments} onClick={() => setTab('comments')}>
          Comments {comments.length > 0 && <span>{comments.length}</span>}
        </button>
        <button type="button" aria-pressed={!showComments} onClick={() => setTab('activity')}>
          Activity
        </button>
      </div>
      {showComments && (
        <div className="te-comment">
          <Avatar member={user} size={28} />
          <div className="te-compose">
            <textarea
              rows={1}
              maxLength={4000}
              aria-label="Write a comment"
              placeholder="Write a comment…"
              value={text}
              disabled={busy}
              onChange={(event) => onType(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  event.stopPropagation()
                  onPost()
                }
              }}
            />
            <button
              type="button"
              className="te-primary"
              disabled={!text.trim() || busy}
              aria-label="Post comment"
              title="Post comment (Ctrl or ⌘ + Enter)"
              onClick={onPost}
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
      )}
      {!showComments && !feed.length && <p>No activity yet.</p>}
      <div aria-live="polite">
        {feed.map(({ id, authorId, createdAt, text }) => {
          const author = authors.get(authorId)
          return (
            <div className="te-comment" key={id}>
              <Avatar member={author} size={28} />
              <div className="te-message">
                <strong>{author?.name ?? 'Former member'}</strong>
                <time dateTime={createdAt}>{timestamp.format(new Date(createdAt))}</time>
                <p>{text}</p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
