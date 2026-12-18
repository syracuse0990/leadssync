import { useRef, useState } from 'react'
import { ArrowUp, ImagePlus } from 'lucide-react'
import { Avatar } from '../shared'
import { clipboardFiles, commentImageError, maxCommentImages } from '../attachments'
import type { Activity, Comment, Member, User } from '../types'
import { CommentImage } from './CommentImages'
import './comments.css'

type Props = {
  user: User
  members: Member[]
  comments: Comment[]
  activities: Activity[]
  text: string
  demo: boolean
  images: File[]
  onImages: (images: File[]) => void
  busy: boolean
  onType: (text: string) => void
  onPost: () => void
}

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function Discussion({
  user,
  members,
  comments,
  activities,
  text,
  busy,
  onType,
  onPost,
  demo,
  images,
  onImages,
}: Props) {
  const [tab, setTab] = useState<'comments' | 'activity'>('comments')
  const [hint, setHint] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const canPost = !busy && (!!text.trim() || images.length > 0)
  const verified = user.verified || !user.verificationRequired
  const verificationHint = 'Verify your email before adding comment images.'
  const showComments = tab === 'comments'
  const feed: Array<Comment | Activity> = [...(showComments ? comments : activities)].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  )
  const authors = new Map(members.map((member) => [member.id, member]))

  function add(files: File[]) {
    if (busy || !files.length) return
    const next = [...images, ...files]
    const issue = verified ? commentImageError(next) : verificationHint
    setHint(issue)
    if (!issue) onImages(next)
    input.current?.focus()
  }

  function post() {
    if (!canPost) return
    setHint('')
    onPost()
  }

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
          <div
            className="te-compose te-comment-composer"
            onPaste={(event) => {
              event.stopPropagation()
              const files = clipboardFiles(event.clipboardData)
              if (!files.length) return
              event.preventDefault()
              add(files)
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              event.stopPropagation()
            }}
            onDrop={(event) => {
              if (!event.dataTransfer.files.length) return
              event.preventDefault()
              // The parent clears its drag overlay and skips prevented drops.
              add([...event.dataTransfer.files])
            }}
          >
            <div className="te-comment-input">
              <textarea
                ref={input}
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
                    post()
                  }
                }}
              />
              <input
                type="file"
                hidden
                multiple
                ref={picker}
                aria-label="Choose comment images"
                accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                disabled={busy}
                onChange={(event) => {
                  add([...(event.currentTarget.files ?? [])])
                  event.currentTarget.value = ''
                }}
              />
              <button
                type="button"
                className="te-icon"
                aria-label="Add comment images"
                title="Add images or paste here (up to 6, 25 MB total)"
                disabled={busy || images.length >= maxCommentImages}
                onClick={() => (verified ? picker.current?.click() : setHint(verificationHint))}
              >
                <ImagePlus size={17} />
              </button>
              <button
                type="button"
                className="te-primary"
                disabled={!canPost}
                aria-label="Post comment"
                title="Post comment (Ctrl or ⌘ + Enter)"
                onClick={post}
              >
                <ArrowUp size={16} />
              </button>
            </div>
            {images.length > 0 && (
              <div
                className="te-comment-images te-queued-images"
                role="group"
                aria-label="Images to post"
              >
                {images.map((file, index) => (
                  <CommentImage
                    key={index}
                    file={file}
                    demo={demo}
                    disabled={busy}
                    onRemove={() => {
                      setHint('')
                      onImages(images.filter((_, i) => i !== index))
                      input.current?.focus()
                    }}
                  />
                ))}
              </div>
            )}
            {hint && (
              <p className="te-comment-hint" role="alert">
                {hint}
              </p>
            )}
          </div>
        </div>
      )}
      {!showComments && !feed.length && <p>No activity yet.</p>}
      <div aria-live="polite">
        {feed.map((entry) => {
          const { id, authorId, createdAt, text } = entry
          const files = 'attachments' in entry ? entry.attachments : undefined
          const author = authors.get(authorId)
          return (
            <div className="te-comment" key={id}>
              <Avatar member={author} size={28} />
              <div className="te-message">
                <strong>{author?.name ?? 'Former member'}</strong>
                <time dateTime={createdAt}>{timestamp.format(new Date(createdAt))}</time>
                {text && <p>{text}</p>}
                {!!files?.length && (
                  <div className="te-comment-images" role="group" aria-label="Comment images">
                    {files.map((file) => (
                      <CommentImage key={file.id} file={file} demo={demo} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
