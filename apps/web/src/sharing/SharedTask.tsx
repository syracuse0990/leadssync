import { useEffect, useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  Download,
  Eye,
  FileText,
  Flag,
  FolderClosed,
  Link2Off,
  LockKeyhole,
  MessageCircle,
  Paperclip,
  UserRound,
  X,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { fileSize, mediaType } from '../attachments'
import { Avatar, priorities, Tag } from '../shared'
import type { Attachment, DescriptionImage, Priority } from '../types'
import './shared-task.css'

interface PublicTask {
  taskKey: string
  title: string
  projectName: string
  status: { name: string; color: string; isClosed: boolean }
  priority: Priority
  startDate: string | null
  dueDate: string | null
  createdBy: string | null
  assignee: string | null
  tag: string
  description: string
  descriptionImages: DescriptionImage[]
  attachments: Attachment[]
  checklist: { text: string; done: boolean }[]
  comments: { author: string; text: string; createdAt: string; attachments: Attachment[] }[]
  includeComments: boolean
  expiresAt: string
  sharedBy: string
  views: number
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// This route never loads the private workspace, even in a signed-in browser.
export default function SharedTask({ token }: { token: string }) {
  const [task, setTask] = useState<PublicTask>()
  const [problem, setProblem] = useState<'expired' | 'offline'>()
  const path = '/api/shared/' + encodeURIComponent(token)
  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow, noarchive'
    document.head.append(robots)
    const controller = new AbortController()
    let expires = 0
    let checking = false
    function clear(reason: 'expired' | 'offline') {
      setTask(undefined)
      setProblem(reason)
      expires = 0
    }
    async function load(check = false) {
      if (checking || controller.signal.aborted) return
      checking = true
      try {
        const res = await fetch(path, {
          method: check ? 'HEAD' : 'GET',
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal,
          referrerPolicy: 'no-referrer',
        })
        if (res.status === 404 || res.status === 410) return clear('expired')
        if (!res.ok) return clear('offline')
        if (check) return
        const data: PublicTask = await res.json()
        if (controller.signal.aborted) return
        const serverTime = Date.parse(res.headers.get('date') ?? '') || Date.now()
        expires = Date.now() + (Date.parse(data.expiresAt) - serverTime)
        if (!Number.isFinite(expires) || expires <= Date.now()) return clear('expired')
        setTask(data)
      } catch {
        if (!controller.signal.aborted) clear('offline')
      } finally {
        checking = false
      }
    }
    const start = window.setTimeout(() => void load(), 0)
    const check = () => {
      if (expires && Date.now() >= expires) clear('expired')
      else if (expires && !document.hidden) void load(true)
    }
    const timer = window.setInterval(check, 30000)
    const expiryTimer = window.setInterval(() => {
      if (expires && Date.now() >= expires) clear('expired')
    }, 1000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      controller.abort()
      robots.remove()
      window.clearTimeout(start)
      window.clearInterval(timer)
      window.clearInterval(expiryTimer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [path])
  useEffect(() => {
    document.title = (task?.title ?? 'Shared task') + ' · LeadsSync'
  }, [task])
  return (
    <div className="public-task">
      <header className="pt-top">
        <div>
          <a href="/" className="pt-brand">
            <img src="/logo.svg" alt="" width="27" height="27" />
            LeadsSync
          </a>
          <span className="pt-context">Shared task</span>
          <span className="spacer" />
          <span className="pt-read">
            <LockKeyhole size={14} />
            Read-only
          </span>
        </div>
      </header>
      {task ? (
        <TaskContent task={task} path={path} />
      ) : problem ? (
        <main className="pt-empty">
          <Link2Off size={28} />
          <h1>
            {problem === 'expired' ? 'This link is no longer available' : 'Couldn’t load the task'}
          </h1>
          {problem === 'expired' ? (
            <p>The link may have expired or been revoked. Ask the sender for a new link.</p>
          ) : (
            <button className="secondary" onClick={() => location.reload()}>
              Try again
            </button>
          )}
        </main>
      ) : (
        <p className="pt-empty" role="status">
          Opening shared task…
        </p>
      )}
    </div>
  )
}

function TaskContent({ task, path }: { task: PublicTask; path: string }) {
  const [preview, setPreview] = useState<Attachment>()
  const src = (file: Attachment) => path + '/attachments/' + encodeURIComponent(file.id)
  const priority = priorities[task.priority]
  const done = task.checklist.filter((item) => item.done).length
  const date = (value: string) => format(parseISO(value), 'MMM d, yyyy')
  const images = task.descriptionImages
  const Status = task.status.isClosed ? CheckCircle2 : Circle

  function thumbnail(file: Attachment) {
    return (
      <button
        className="pt-thumbnail"
        key={file.id}
        title={file.name}
        aria-label={'Preview ' + file.name}
        onClick={() => setPreview(file)}
      >
        <img alt={file.name} src={src(file)} loading="lazy" />
      </button>
    )
  }

  return (
    <main className="pt-layout">
      <aside>
        <section className="pt-panel pt-info">
          <div className="pt-project">
            <FolderClosed size={16} />
            {task.projectName}
          </div>
          <dl>
            <dt>Priority</dt>
            <dd>
              <Flag size={14} color={priority.color} fill={priority.color} />
              {priority.label}
            </dd>
            {task.assignee && (
              <>
                <dt>Assignee</dt>
                <dd>
                  <UserRound size={15} />
                  {task.assignee}
                </dd>
              </>
            )}
            {task.startDate && (
              <>
                <dt>Start date</dt>
                <dd>
                  <CalendarDays size={15} />
                  {date(task.startDate)}
                </dd>
              </>
            )}
            {task.dueDate && (
              <>
                <dt>Due date</dt>
                <dd>
                  <CalendarDays size={15} />
                  {date(task.dueDate)}
                </dd>
              </>
            )}
            {task.createdBy && (
              <>
                <dt>Created by</dt>
                <dd>{task.createdBy}</dd>
              </>
            )}
          </dl>
        </section>
        {!!task.attachments.length && (
          <section className="pt-panel pt-files">
            <h2>
              <Paperclip size={15} />
              Attachments <small>{task.attachments.length}</small>
            </h2>
            {task.attachments.map((file) => {
              const media = mediaType(file.mimeType)
              const label = (
                <>
                  <span className="pt-icon">
                    {media === 'image' ? (
                      <img src={src(file)} alt="" loading="lazy" />
                    ) : (
                      <FileText size={18} />
                    )}
                  </span>
                  <span className="pt-name">
                    <strong>{file.name}</strong>
                    <small>{fileSize(file.size)}</small>
                  </span>
                </>
              )
              return (
                <div className="pt-file" key={file.id}>
                  {media ? (
                    <button onClick={() => setPreview(file)}>{label}</button>
                  ) : (
                    <div>{label}</div>
                  )}
                  <a
                    href={src(file) + '?download=true'}
                    aria-label={'Download ' + file.name}
                    title="Download"
                  >
                    <Download size={16} />
                  </a>
                </div>
              )
            })}
          </section>
        )}
      </aside>
      <article className="pt-panel">
        <div className="pt-meta">
          <span>{task.taskKey}</span>
          <span className="pt-status">
            <Status size={14} color={task.status.color} />
            {task.status.name}
          </span>
          <Tag name={task.tag} />
        </div>
        <h1>{task.title}</h1>
        {(!!task.description || !!images.length) && (
          <section className="pt-description">
            <h2>Description</h2>
            {images.map((image, index) => {
              const file = task.attachments.find((f) => f.id === image.attachmentId)
              const before = task.description.slice(images[index - 1]?.offset ?? 0, image.offset)
              return (
                <div key={image.attachmentId}>
                  {before && <p>{before}</p>}
                  {file && (
                    <div
                      className={'pt-image' + (!image.concern && !image.expectedOutput ? ' solo' : '')}
                    >
                      {thumbnail(file)}
                      {(image.concern || image.expectedOutput) && (
                        <div>
                          {image.concern && (
                            <>
                              <h3>Concern</h3>
                              <p>{image.concern}</p>
                            </>
                          )}
                          {image.expectedOutput && (
                            <>
                              <h3>Expected Output</h3>
                              <p>{image.expectedOutput}</p>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {task.description.slice(images.at(-1)?.offset ?? 0) && (
              <p>{task.description.slice(images.at(-1)?.offset ?? 0)}</p>
            )}
          </section>
        )}
        {!!task.checklist.length && (
          <section className="pt-list">
            <h2>
              Checklist{' '}
              <small>
                {done} of {task.checklist.length}
              </small>
            </h2>
            {task.checklist.map((item, i) => (
              <div key={i} className={item.done ? 'complete' : ''}>
                {item.done ? (
                  <CheckCircle2 size={17} aria-label="Done" />
                ) : (
                  <Circle size={17} aria-label="Open" />
                )}
                {item.text}
              </div>
            ))}
          </section>
        )}
        {task.includeComments && (
          <section className="pt-comments">
            <h2>
              <MessageCircle size={16} /> Comments <small>{task.comments.length}</small>
            </h2>
            {!task.comments.length && <p>No comments yet.</p>}
            {task.comments.map((comment, i) => (
              <div className="pt-comment" key={i}>
                <Avatar member={{ id: String(i), name: comment.author }} size={30} />
                <div>
                  <strong>{comment.author}</strong>
                  <time dateTime={comment.createdAt}>
                    {dateTime.format(new Date(comment.createdAt))}
                  </time>
                  {comment.text && <p>{comment.text}</p>}
                  {!!comment.attachments.length && (
                    <div className="pt-comment-images">{comment.attachments.map(thumbnail)}</div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
        <footer>
          <span>Shared by {task.sharedBy}</span>
          <span>
            <Clock3 size={14} />
            Expires {dateTime.format(new Date(task.expiresAt))}
          </span>
          <span>
            <Eye size={14} />
            {task.views} {task.views === 1 ? 'view' : 'views'}
          </span>
        </footer>
      </article>
      {preview && (
        <dialog
          className="pt-lightbox"
          aria-label={'Preview ' + preview.name}
          ref={(node) => {
            if (node && !node.open) node.showModal()
          }}
          onClose={() => setPreview(undefined)}
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close()
          }}
        >
          <header>
            <strong>{preview.name}</strong>
            <a href={src(preview) + '?download=true'} aria-label={'Download ' + preview.name}>
              <Download size={17} />
            </a>
            <button aria-label="Close preview" onClick={() => setPreview(undefined)}>
              <X size={20} />
            </button>
          </header>
          {mediaType(preview.mimeType) === 'image' ? (
            <img src={src(preview)} alt={preview.name} />
          ) : mediaType(preview.mimeType) === 'video' ? (
            <video src={src(preview)} playsInline controls />
          ) : (
            <audio controls src={src(preview)} />
          )}
        </dialog>
      )}
    </main>
  )
}
