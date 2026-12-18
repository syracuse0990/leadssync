import { useState } from 'react'
import { Check, Copy, Globe, Search, Trash2 } from 'lucide-react'
import { format, formatDistanceToNow, parseISO } from 'date-fns'
import { Avatar, priorities } from './shared'
import { statusFor, taskSummary } from './workflow'
import { StatusIcon } from './Board'
import { request } from './api'
import type { Member, Project, Snapshot, Task } from './types'
import { LogoUpload, VerificationNotice } from './account/Branding'
import { Modal } from './ui'
import { errorMessage, type WorkspaceStore } from './workspace'

export type Panel =
  | 'login'
  | 'register'
  | 'team'
  | 'invite'
  | 'settings'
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
    <Modal title={project ? 'Project settings' : 'New project'} onClose={dismiss}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void perform(async () => {
            const saved = await store.saveProject(
              { name: name.trim(), description: description.trim(), color, key },
              project?.id,
            )
            go(saved)
            close()
          })
        }}
      >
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
          <small>Used in task IDs, for example {key || 'WEB'}-1.</small>
        </label>
        <label>
          Description
          <textarea
            value={description}
            rows={3}
            maxLength={2000}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="swatches">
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

export function Team({
  store,
  show,
  invite,
}: {
  store: WorkspaceStore
  show: ShowPanel
  invite: boolean
}) {
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const { busy, perform, message } = useSubmit()
  const owner = store.data.user.role === 'owner'
  const assigned = new Map<string, number>()
  if (!invite) {
    for (const { assigneeId } of taskSummary(store.data).active) {
      if (assigneeId) assigned.set(assigneeId, (assigned.get(assigneeId) ?? 0) + 1)
    }
  }
  return (
    <Modal title={invite ? 'Invite members' : 'Team members'} onClose={() => show()}>
      <div className="stack">
        {invite ? (
          store.demo ? (
            <>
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
            </>
          ) : owner && !store.data.user.verified && store.data.user.verificationRequired ? (
            <>
              <p>Confirm your email address before inviting people to this workspace.</p>
              <VerificationNotice user={store.data.user} />
            </>
          ) : owner ? (
            <>
              <p>
                Invite one new member to <strong>{store.data.workspace.name}</strong>. Each single-use
                link expires after seven days.
              </p>
              {link ? (
                <>
                  <label>
                    Private invitation link
                    <input readOnly value={link} onFocus={(e) => e.target.select()} />
                  </label>
                  <button
                    className="primary"
                    onClick={() =>
                      void perform(async () => {
                        await navigator.clipboard.writeText(link)
                        setCopied(true)
                      })
                    }
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      const { token } = await request<{ token: string }>('invites', 'POST', {})
                      setLink(location.origin + '/invite?token=' + encodeURIComponent(token))
                    })
                  }
                >
                  Create invite link
                </button>
              )}
              {message}
            </>
          ) : (
            <p>Ask the workspace owner for an invitation link.</p>
          )
        ) : (
          <>
            {store.data.members.map((m) => (
              <div key={m.id} className="team-row">
                <Avatar member={m} size={32} />
                {m.name}
                {m.id === store.data.user.id && ' (you)'}
                <span className="spacer" />
                <small>{assigned.get(m.id) ?? 0} active</small>
              </div>
            ))}
            {owner && (
              <button className="primary" onClick={() => show('invite')}>
                Invite members
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

export function Settings({
  store,
  show,
  signOut,
}: {
  store: WorkspaceStore
  show: ShowPanel
  signOut: () => void
}) {
  const [name, setName] = useState(store.data.workspace.name)
  const { busy, perform, message } = useSubmit()
  const owner = store.data.user.role === 'owner'
  return (
    <Modal title="Workspace settings" onClose={() => show()}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void perform(async () => {
            await store.rename(name.trim())
            show()
          })
        }}
      >
        {owner && !store.demo && <LogoUpload store={store} />}
        <label>
          Workspace name
          <input
            value={name}
            disabled={!owner}
            maxLength={80}
            required
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>
          {store.demo
            ? 'Demo changes are saved only in this browser. Create a separate workspace to collaborate with your team.'
            : store.data.user.email + ' · ' + (owner ? 'Account Holder' : 'User')}
        </p>
        {message}
        <footer>
          {store.demo ? (
            <button type="button" className="text-link" onClick={() => show('register')}>
              Create account
            </button>
          ) : (
            <button type="button" className="text-link" onClick={signOut}>
              Sign out
            </button>
          )}
          {owner && (
            <button className="primary" disabled={busy || !name.trim()}>
              Save changes
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}

export function matches(task: Task, project: Project, query: string) {
  return [task.title, task.description, task.tag, project.key + '-' + task.number].some((v) =>
    v.toLowerCase().includes(query.trim().toLowerCase()),
  )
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
          {project.name} · {project.key}-{task.number} · {status.name}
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
  go: (p: Project) => void
  open: (t: Task) => void
}) {
  const [query, setQuery] = useState('')
  const projects = data.projects.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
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
          placeholder="Find a task or project"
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
        {projects.length + tasks.length === 0 && <p>No matching projects or tasks.</p>}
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
