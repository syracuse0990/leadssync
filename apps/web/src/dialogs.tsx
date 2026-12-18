import { useState } from 'react'
import { Check, Copy, FolderClosed, Globe, Search, Trash2 } from 'lucide-react'
import { format, formatDistanceToNow, parseISO } from 'date-fns'
import { Avatar, priorities } from './shared'
import { descriptionSummary } from './attachments'
import { statusFor } from './workflow'
import { StatusIcon } from './Board'
import { request } from './api'
import type { Member, Project, ProjectModule, Snapshot, Task } from './types'
import { VerificationNotice } from './account/Branding'
import { AvatarColor } from './account/AvatarColor'
import { ModuleViews } from './projects/ModuleViews'
import { projectViews } from './projects/views'
import { Modal } from './ui'
import { errorMessage, type WorkspaceStore } from './workspace'

export type Panel =
  | 'login'
  | 'register'
  | 'team'
  | 'invite'
  | 'project'
  | 'newProject'
  | 'search'
  | 'help'
  | 'notifications'
export type ShowPanel = (panel?: Panel) => void
type Dismiss = () => void

function useSubmit() {
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  async function perform(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      await action()
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    perform,
    message: error && (
      <p className="error" role="alert">
        {error}
      </p>
    ),
  }
}

const colors = ['#7761e7', '#3491ee', '#f08b41', '#2bb58c', '#ea608e', '#36465e']
export function ProjectForm({
  project,
  store,
  close,
  go,
}: {
  project?: Project
  store: WorkspaceStore
  close: Dismiss
  go: (project?: Project) => void
}) {
  const [name, setName] = useState(project?.name ?? '')
  const [key, setKey] = useState(project?.key ?? '')
  const [manual, setManual] = useState(Boolean(project))
  const [description, setDescription] = useState(project?.description ?? '')
  const [color, setColor] = useState(project?.color ?? colors[0])
  const [views, setViews] = useState(() => projectViews(project?.views))
  const [deleting, confirm] = useState(false)
  const { message, busy, perform } = useSubmit()
  const dismiss = () => {
    if (!busy) close()
  }
  if (deleting && project)
    return (
      <Modal title="Delete project?" onClose={dismiss}>
        <div className="stack">
          <p>
            Deleting <strong>{project.name}</strong> will permanently remove all its tasks, comments, and
            activity.
          </p>
          {message}
          <footer>
            <button className="secondary" disabled={busy} onClick={() => confirm(false)}>
              Cancel
            </button>
            <button
              className="primary danger"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await store.deleteProject(project.id)
                  go()
                  close()
                })
              }
            >
              Delete project
            </button>
          </footer>
        </div>
      </Modal>
    )
  return (
    <Modal title={project ? 'Project settings' : 'New project'} onClose={dismiss} wide>
      <form
        className="stack project-form"
        onSubmit={(e) => {
          e.preventDefault()
          void perform(async () => {
            const saved = await store.saveProject(
              { name: name.trim(), description: description.trim(), color, key, views },
              project?.id,
            )
            go(saved)
            close()
          })
        }}
      >
        <div className="project-identity">
          <label>
            Project name
            <input
              data-focus
              required
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (!manual)
                  setKey(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z]/g, '')
                      .slice(0, 3),
                  )
              }}
            />
          </label>
          <label>
            Key
            <input
              required
              value={key}
              pattern="[A-Z][A-Z0-9]{1,5}"
              maxLength={6}
              title="Enter 2–6 uppercase letters or numbers, starting with a letter."
              onChange={(e) => {
                setManual(true)
                setKey(e.target.value.toUpperCase())
              }}
            />
          </label>
          <small>
            {project && name.trim() !== project.name
              ? 'Renaming may change the links to this project and its modules.'
              : 'The key is used in task IDs, for example ' + (key || 'WEB') + '-1.'}
          </small>
        </div>
        <label>
          Description
          <textarea
            value={description}
            rows={2}
            maxLength={2000}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="swatches" role="group" aria-label="Project color">
          <span>Project color</span>
          {colors.map((c) => (
            <button
              type="button"
              key={c}
              style={{ background: c }}
              aria-label={'Color ' + c}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
            >
              {color === c && <Check size={16} />}
            </button>
          ))}
        </div>
        <ModuleViews views={views} onChange={setViews} disabled={busy} />
        {message}
        <footer>
          {project && store.data.user.role === 'owner' && (
            <button
              type="button"
              className="icon-btn error"
              aria-label="Delete project"
              onClick={() => confirm(true)}
            >
              <Trash2 size={17} />
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="secondary" onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {project ? 'Save changes' : 'Create project'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function InviteMembers({
  store,
  show,
  onCreated,
}: {
  store: WorkspaceStore
  show: ShowPanel
  onCreated?: () => void
}) {
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [email, setEmail] = useState('')
  const [requireApproval, setApproval] = useState(false)
  const [avatarColor, setAvatarColor] = useState<string | null>(null)
  const { busy, perform, message } = useSubmit()
  const { user, workspace } = store.data
  const dismiss = () => {
    if (!busy) show()
  }

  async function createInvite() {
    const { token } = await request<{ token: string }>('invites', 'POST', {
      email: email.trim() || undefined,
      avatarColor: avatarColor ?? undefined,
      requireApproval,
    })
    setLink(location.origin + '/invite?token=' + encodeURIComponent(token))
    onCreated?.()
  }

  return (
    <Modal title="Invite members" onClose={dismiss}>
      {store.demo ? (
        <div className="stack">
          <p>
            This demo is saved in your browser. Create a workspace or sign in to invite your team and
            sync tasks across devices.
          </p>
          <button className="primary" onClick={() => show('register')}>
            Create account
          </button>
          <button className="text-link" onClick={() => show('login')}>
            Sign in
          </button>
        </div>
      ) : user.role !== 'owner' ? (
        <p>Ask the Account Holder for an invitation link.</p>
      ) : !user.verified && user.verificationRequired ? (
        <div className="stack">
          <p>Confirm your email address before inviting people to this workspace.</p>
          <VerificationNotice user={user} />
        </div>
      ) : link ? (
        <div className="stack">
          <p role="status">
            Share this link privately
            {email.trim() && (
              <>
                {' '}
                with <strong>{email.trim()}</strong>
              </>
            )}
            .
            {requireApproval
              ? ' Review the request on the Team page before they can join.'
              : ' They can join as soon as they sign up.'}
          </p>
          <div className="invite-field">
            <label htmlFor="invite-url">Private invitation link</label>
            <input
              id="invite-url"
              autoFocus
              readOnly
              value={link}
              aria-describedby="invite-url-help"
              onFocus={(event) => {
                event.currentTarget.select()
                event.currentTarget.scrollLeft = 0
              }}
            />
            <small id="invite-url-help">Copy the link before closing. It’s shown only once.</small>
          </div>
          {message}
          <footer>
            <button className="secondary" disabled={busy} onClick={dismiss}>
              Done
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  try {
                    await navigator.clipboard.writeText(link)
                    setCopied(true)
                  } catch {
                    throw new Error('Select the invitation link and copy it manually.')
                  }
                })
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </footer>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            void perform(createInvite)
          }}
        >
          <p>
            Invite one person to <strong>{workspace.name}</strong>. This single-use link expires in seven
            days.
          </p>
          <div className="invite-field">
            <label htmlFor="invite-email">Email address</label>
            <input
              id="invite-email"
              aria-describedby="invite-email-help"
              data-focus
              disabled={busy}
              autoComplete="off"
              autoCapitalize="none"
              type="email"
              maxLength={254}
              placeholder="Optional"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <small id="invite-email-help">Leave blank to let anyone with the link sign up.</small>
          </div>
          <AvatarColor value={avatarColor} disabled={busy} onChange={setAvatarColor} />
          <label className="invite-approval">
            <input
              type="checkbox"
              disabled={busy}
              aria-label="Require approval"
              aria-describedby="invite-approval-help"
              checked={requireApproval}
              onChange={(event) => setApproval(event.target.checked)}
            />
            <span>
              Require approval
              <small id="invite-approval-help">
                Review the request before granting workspace access.
              </small>
            </span>
          </label>
          {message}
          <footer>
            <button type="button" className="secondary" disabled={busy} onClick={dismiss}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create invite link'}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}

export function matches(task: Task, project: Project, query: string) {
  return [
    task.title,
    descriptionSummary(task),
    ...(task.descriptionImages ?? []).flatMap((image) => [
      image.concern ?? '',
      image.expectedOutput ?? '',
    ]),
    task.tag,
    project.key + '-' + task.number,
    ...Object.values(task.customValues ?? {}),
    ...(task.attachments?.map((f) => f.name) ?? []),
  ].some((v) => v.toLowerCase().includes(query.trim().toLowerCase()))
}

function TaskRow({
  task,
  project,
  member,
  open,
}: {
  task: Task
  project: Project
  member?: Member
  open: () => void
}) {
  const status = statusFor(project, task.status)
  return (
    <button className="task-row" onClick={open}>
      <StatusIcon status={status} />
      <span>
        <strong>{task.title}</strong>
        <small>
          {project.name} / {project.modules.find((m) => m.id === task.moduleId)?.name} · {project.key}-
          {task.number} · {status.name}
        </small>
      </span>
      <span className="spacer" />
      <span className="task-priority" style={{ color: priorities[task.priority].color }}>
        {priorities[task.priority].label}
      </span>
      {task.dueDate && <time>{format(parseISO(task.dueDate), 'MMM d')}</time>}
      <Avatar member={member} />
    </button>
  )
}

export function CommandSearch({
  data,
  close,
  go,
  open,
}: {
  data: Snapshot
  close: Dismiss
  go: (p: Project, module?: ProjectModule) => void
  open: (t: Task) => void
}) {
  const [query, setQuery] = useState('')
  const projects = data.projects.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
  const modules = query.trim()
    ? data.projects.flatMap((project) =>
        project.modules
          .filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()))
          .map((module) => ({ project, module })),
      )
    : []
  const tasks = data.tasks.filter((t) =>
    matches(
      t,
      data.projects.find((p) => p.id === t.projectId)!,
      query,
    ),
  )
  return (
    <Modal title="Search workspace" onClose={close} wide>
      <div className="search-box">
        <Search size={17} />
        <input
          data-focus
          placeholder="Find a task, module or project"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="results">
        {projects.map((p) => (
          <button
            className="task-row"
            key={p.id}
            onClick={() => {
              close()
              go(p)
            }}
          >
            <Globe size={18} color={p.color} />
            {p.name}
          </button>
        ))}
        {modules.map(({ project, module }) => (
          <button
            className="task-row"
            key={module.id}
            onClick={() => {
              close()
              go(project, module)
            }}
          >
            <FolderClosed size={18} color={project.color} />
            <span>
              <strong>{module.name}</strong>
              <small>{project.name}</small>
            </span>
          </button>
        ))}
        {tasks.map((t) => (
          <TaskRow
            key={t.id}
            task={t}
            project={data.projects.find((p) => p.id === t.projectId)!}
            member={data.members.find((m) => m.id === t.assigneeId)}
            open={() => {
              close()
              open(t)
            }}
          />
        ))}
        {projects.length + modules.length + tasks.length === 0 && (
          <p>No matching projects, modules or tasks.</p>
        )}
      </div>
    </Modal>
  )
}

export function ActivityFeed({ data, open }: { data: Snapshot; open: (t: Task) => void }) {
  const entries = [
    ...data.activities,
    ...data.comments.map((c) => ({ ...c, text: 'commented “' + c.text + '”' })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return (
    <div className="feed">
      {entries.length === 0 && <p>Activity and comments will appear here.</p>}
      {entries.slice(0, 100).map((e) => {
        const task = data.tasks.find((t) => t.id === e.taskId)
        const author = data.members.find((m) => m.id === e.authorId)
        return (
          task && (
            <button key={e.id} onClick={() => open(task)}>
              <Avatar member={author} size={32} />
              <span>
                <strong>{author?.name}</strong> {e.text}
                <small>
                  {task.title} · {formatDistanceToNow(new Date(e.createdAt), { addSuffix: true })}
                </small>
              </span>
            </button>
          )
        )
      })}
    </div>
  )
}

export function Help({ close }: { close: Dismiss }) {
  return (
    <Modal title="Using LeadsSync" onClose={close}>
      <div className="stack">
        <p>
          Use <strong>Ctrl K</strong> or <strong>⌘ K</strong> to search all projects. Press{' '}
          <strong>C</strong> inside a project to create a task.
        </p>
        <p>
          Drag cards to change status or reorder them in manual sort. You can also use each card’s menu
          to move it.
        </p>
        <p>
          Pick a start date and due date for the timeline. Tasks with due dates also appear on the
          calendar.
        </p>
        <p>
          Demo work stays in this browser. Create an account to start a separate workspace with your
          team. Owners can generate one-time invite links.
        </p>
        <p>Use Forgot password on the sign-in screen to request a private reset link.</p>
      </div>
    </Modal>
  )
}
