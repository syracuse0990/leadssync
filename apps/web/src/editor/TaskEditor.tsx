import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, Link2, Trash2, X } from 'lucide-react'
import type { LeaveGuard } from '../useAppRoute'
import type { Activity, Comment, Member, Project, Task, TaskInput, User } from '../types'
import { initialStatus } from '../workflow'
import { Checklist } from './Checklist'
import { Dialog } from './Dialog'
import { Discussion } from './Discussion'
import { ShareTask } from '../sharing/ShareTask'
import { TaskProperties } from './TaskProperties'
import { Attachments, useAttachments, type FileActions } from './Attachments'
import { DescriptionEditor, type DescriptionHandle } from './DescriptionEditor'
import { savedImages } from './description'
import { ColumnField } from '../columns'
import { descendants } from '../hierarchy'
import './editor.css'

interface Props {
  task?: Task
  guard?: LeaveGuard
  notify: (text: string) => void
  defaults: Partial<TaskInput>
  project: Project
  members: Member[]
  user: User
  comments: Comment[]
  activities: Activity[]
  onClose: () => void
  projectTasks: Task[]
  files: FileActions
  onSave: (input: TaskInput, original?: Task) => Promise<Task>
  onSaved: (moduleId: string) => void
  onDelete: (id: string) => Promise<void>
  onComment: (id: string, text: string, images?: File[]) => Promise<void>
}

function initialDraft(project: Project, source: Partial<TaskInput>): TaskInput {
  return {
    projectId: project.id,
    moduleId: source.moduleId ?? project.modules[0].id,
    parentId: source.parentId ?? null,
    customValues: source.customValues ?? {},
    cover: source.cover ?? null,
    title: source.title ?? '',
    description: source.description ?? '',
    descriptionImages: (source.descriptionImages ?? []).map((image) => ({
      attachmentId: image.attachmentId,
      offset: image.offset,
      concern: image.concern ?? '',
      expectedOutput: image.expectedOutput ?? '',
    })),
    status: source.status ?? initialStatus(project),
    priority: source.priority ?? 'medium',
    tag: source.tag ?? '',
    assigneeId: source.assigneeId ?? null,
    startDate: source.startDate ?? null,
    dueDate: source.dueDate ?? null,
    checklist: source.checklist ?? [],
  }
}

const prompts = {
  delete: {
    title: 'Delete this task?',
    text: 'This deletes the task, files, checklist, comments and activity. Subtasks will become top-level tasks.',
    action: 'Delete task',
  },
  discard: {
    title: 'Discard changes?',
    text: 'You will lose any unsaved edits, queued files and unposted comments.',
    action: 'Discard',
  },
  unposted: {
    title: 'Save without posting your comment?',
    text: 'Your task changes will be saved and the unfinished comment will be discarded.',
    action: 'Save without comment',
  },
}

export function TaskEditor({
  task: initialTask,
  guard,
  notify,
  defaults,
  project,
  members,
  user,
  comments,
  activities,
  onClose,
  onSave,
  onSaved,
  files,
  projectTasks,
  onDelete,
  onComment,
}: Props) {
  const [task, setTask] = useState(initialTask)
  const [original, setOriginal] = useState(() => initialDraft(project, task ?? defaults))
  const [draft, setDraft] = useState(original)
  const description = useRef<DescriptionHandle>(null)
  const images = draft.descriptionImages ?? []
  const attachments = useAttachments(
    task?.attachments ?? [],
    files,
    user.verified || !user.verificationRequired,
    images,
  )
  const excluded = task ? descendants(projectTasks, task.id) : new Set<string>()
  const parents = projectTasks.filter((t) => t.moduleId === draft.moduleId && !excluded.has(t.id))
  const [pending, setPending] = useState('')
  const [comment, setComment] = useState('')
  const [commentImages, setCommentImages] = useState<File[]>([])
  const hasComment = !!comment.trim() || commentImages.length > 0
  const [prompt, setPrompt] = useState<keyof typeof prompts | null>(null)
  const [busy, setBusy] = useState<'save' | 'comment' | 'delete' | null>(null)
  const [error, setError] = useState('')
  const taskKey = task ? project.key + '-' + task.number : 'New task'
  const page = useRef<HTMLElement>(null)
  const afterDiscard = useRef(onClose)
  const dirty =
    !!pending.trim() ||
    hasComment ||
    attachments.changed ||
    JSON.stringify(original) !== JSON.stringify(draft)

  useLayoutEffect(() => {
    page.current?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    if (!guard || (!busy && !dirty)) return
    guard.current = (proceed) => {
      if (busy) return
      afterDiscard.current = proceed
      setPrompt('discard')
    }
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      guard.current = null
      window.removeEventListener('beforeunload', warn)
    }
  }, [guard, busy, dirty])

  function change(fields: Partial<TaskInput>) {
    setDraft((current) => ({ ...current, ...fields }))
  }

  function close() {
    if (busy) return
    if (dirty) {
      afterDiscard.current = onClose
      setPrompt('discard')
    } else {
      onClose()
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href)
      notify('Task link copied')
    } catch {
      notify('Copy the task link from your address bar.')
    }
  }

  async function perform(operation: NonNullable<typeof busy>, action: () => Promise<void>) {
    if (busy) return
    setBusy(operation)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your changes. Try again.')
    } finally {
      setBusy(null)
    }
  }

  function checklistWithPending() {
    if (!pending.trim()) return draft.checklist
    return [...draft.checklist, { id: crypto.randomUUID(), text: pending.trim(), done: false }]
  }

  function save() {
    const input = {
      ...draft,
      title: draft.title.trim(),
      descriptionImages: savedImages(images, attachments.props.items),
      tag: draft.tag.trim(),
      checklist: checklistWithPending().map((item) => ({ ...item, text: item.text.trim() })),
    }
    if (!input.title) {
      setError('Enter a task title.')
      return
    }
    void perform('save', async () => {
      const saved =
        task && JSON.stringify(original) === JSON.stringify(input) ? task : await onSave(input, task)
      if (attachments.changed) {
        // If file storage fails, retry against the same saved task and version.
        setTask(saved)
        setOriginal(input)
        setDraft({ ...input, descriptionImages: images })
        setPending('')
        const result = await attachments.commit(saved.id)
        // A new image can only be linked after its task and file both exist.
        // Preserve successful placements even if a later upload failed.
        const linked = savedImages(images, result.items)
        if (linked.length !== input.descriptionImages.length) {
          const updated = { ...input, descriptionImages: linked }
          setTask(await onSave(updated, saved))
          setOriginal(updated)
        }
        if (result.error) throw result.error
      }
      onSaved(saved.moduleId)
    })
  }

  function confirmAction() {
    setPrompt(null)
    if (prompt === 'discard') afterDiscard.current()
    if (prompt === 'delete' && task) void perform('delete', () => onDelete(task.id))
    if (prompt === 'unposted') save()
  }

  const content = (
    <>
      {initialTask ? (
        <header className="te-header">
          <button type="button" className="te-back" disabled={!!busy} onClick={close}>
            <ArrowLeft size={16} /> Back to project
          </button>
          <span className="divider" />
          <span className="te-dot" style={{ backgroundColor: project.color }} />
          <span className="te-key">{taskKey}</span>
          <span className="spacer" />
          <button
            type="button"
            className="te-copy"
            aria-label="Copy link"
            title="Copy link for project members"
            onClick={() => void copyLink()}
          >
            <Link2 size={16} /> <span>Copy link</span>
          </button>
          {!files.demo && (
            <ShareTask
              task={initialTask}
              verified={user.verified || !user.verificationRequired}
              busy={!!busy}
              dirty={dirty}
            />
          )}
        </header>
      ) : (
        <header className="te-header">
          <span className="te-dot" style={{ backgroundColor: project.color }} />
          <span className="te-project">{project.name}</span>
          <ChevronRight size={14} />
          <span className="te-project">
            {project.modules.find((m) => m.id === draft.moduleId)?.name}
          </span>
          <ChevronRight size={14} />
          <span className="te-key">{taskKey}</span>
          <button
            className="te-icon"
            type="button"
            aria-label="Close task"
            title="Close (Esc)"
            data-initial-focus={task ? '' : undefined}
            disabled={!!busy}
            onClick={close}
          >
            <X size={18} />
          </button>
        </header>
      )}

      <form
        id="te-form"
        className="te-body"
        aria-busy={!!busy}
        inert={busy === 'save' || busy === 'delete'}
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) {
            if (hasComment) setPrompt('unposted')
            else save()
          }
        }}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            event.currentTarget.requestSubmit()
          }
        }}
      >
        <div className="te-content">
          <textarea
            className="te-title"
            data-initial-focus={!task ? '' : undefined}
            aria-label="Task title"
            placeholder="Task title"
            required
            rows={1}
            maxLength={200}
            value={draft.title}
            onChange={(event) => change({ title: event.target.value.replace(/[\r\n]+/g, ' ') })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.stopPropagation()
                event.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <DescriptionEditor
            ref={description}
            initial={original}
            items={attachments.props.items}
            demo={files.demo}
            add={attachments.props.add}
            preview={attachments.props.setPreview}
            onChange={change}
          />
          <Attachments
            {...attachments.props}
            remove={(item) => attachments.props.remove(item, description.current?.remove(item))}
            undo={(item) => {
              description.current?.restore(item)
              attachments.props.undo(item)
            }}
          />
          {!!project.columns?.length && (
            <section className="te-custom" aria-label="Custom columns">
              <h2>Custom columns</h2>
              {project.columns.map((column) => (
                <ColumnField
                  key={column.id}
                  column={column}
                  required={column.required && (!task || !!original.customValues?.[column.id])}
                  value={draft.customValues?.[column.id] ?? ''}
                  onChange={(value) =>
                    change({ customValues: { ...draft.customValues, [column.id]: value } })
                  }
                />
              ))}
            </section>
          )}
          <Checklist
            items={draft.checklist}
            pending={pending}
            onType={setPending}
            onChange={(checklist) => change({ checklist })}
            onAdd={() => {
              change({ checklist: checklistWithPending() })
              setPending('')
            }}
          />
          {task && (
            <Discussion
              user={user}
              demo={files.demo}
              images={commentImages}
              onImages={setCommentImages}
              members={members}
              comments={comments.filter((c) => c.taskId === task.id)}
              activities={activities.filter((c) => c.taskId === task.id)}
              text={comment}
              busy={!!busy}
              onType={setComment}
              onPost={() => {
                if (!hasComment) return
                void perform('comment', async () => {
                  await onComment(task.id, comment.trim(), commentImages)
                  setComment('')
                  setCommentImages([])
                })
              }}
            />
          )}
        </div>
        <TaskProperties
          project={project}
          draft={draft}
          members={members}
          parents={parents}
          movingSubtasks={!!task && task.moduleId !== draft.moduleId && excluded.size > 1}
          onChange={change}
        />
      </form>

      <footer className="te-footer">
        {error && (
          <p className="te-error" role="alert">
            {error}
          </p>
        )}
        {task && (
          <button
            className="te-icon te-danger"
            type="button"
            title="Delete task"
            aria-label="Delete task"
            disabled={!!busy}
            onClick={() => setPrompt('delete')}
          >
            <Trash2 size={16} />
          </button>
        )}
        <button type="button" className="te-action" disabled={!!busy} onClick={close}>
          Cancel
        </button>
        <button
          className="te-action te-primary"
          type="submit"
          form="te-form"
          title="Save (Ctrl or ⌘ + Enter)"
          disabled={!!busy}
        >
          {busy === 'save' ? attachments.progress || 'Saving…' : task ? 'Save changes' : 'Create task'}
        </button>
      </footer>
    </>
  )

  return (
    <>
      {initialTask ? (
        <section
          ref={page}
          className="te-editor te-page"
          aria-label={'Edit task ' + taskKey}
          tabIndex={-1}
          {...(!busy && !prompt ? attachments.handlers : {})}
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              !event.defaultPrevented &&
              !document.querySelector('dialog[open]')
            ) {
              event.preventDefault()
              close()
            }
          }}
        >
          {content}
        </section>
      ) : (
        createPortal(
          <Dialog
            title={task ? 'Edit task ' + taskKey : 'New task'}
            onDismiss={close}
            fileHandlers={busy ? undefined : attachments.handlers}
          >
            {content}
          </Dialog>,
          document.body,
        )
      )}
      {prompt && (
        <Dialog confirmation title={prompts[prompt].title} onDismiss={() => setPrompt(null)}>
          <h2>{prompts[prompt].title}</h2>
          <p>{prompts[prompt].text}</p>
          <footer className="te-footer">
            <button type="button" className="te-action" onClick={() => setPrompt(null)}>
              Keep editing
            </button>
            <button type="button" className="te-action te-primary te-danger" onClick={confirmAction}>
              {prompts[prompt].action}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  )
}
