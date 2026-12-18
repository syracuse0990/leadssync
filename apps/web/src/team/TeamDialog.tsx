import { useState, type FormEvent } from 'react'
import { Check, Copy, ArrowUpRight } from 'lucide-react'
import { AvatarColor } from '../account/AvatarColor'
import { ConfirmAccess } from '../admin/Access'
import { dateLabel } from '../admin/accounts'
import { request } from '../api'
import { InviteMembers } from '../dialogs'
import { Avatar } from '../shared'
import type { Task } from '../types'
import { Modal } from '../ui'
import { statusFor } from '../workflow'
import { type WorkspaceStore, errorMessage } from '../workspace'
import { type Action, type Person, roles } from './model'

interface Props {
  action: Action
  store: WorkspaceStore
  onTask?: (task: Task) => void
  close: () => void
  reload: () => Promise<void>
}

function Profile({
  user,
  store,
  close,
  onTask,
}: Pick<Props, 'store' | 'close' | 'onTask'> & { user: Person }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const projects = new Map(store.data.projects.map((p) => [p.id, p]))
  const assignments = store.data.tasks
    .filter((t) => {
      const project = projects.get(t.projectId)
      return t.assigneeId === user.id && project && !statusFor(project, t.status).isClosed
    })
    .sort((a, b) => (a.dueDate ?? 'z').localeCompare(b.dueDate ?? 'z'))
  return (
    <Modal title="Member details" onClose={close}>
      <div className="tm-profile">
        <div className="tm-person">
          <Avatar member={user} size={43} />
          <span>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </span>
          <button
            className="icon-btn"
            title="Copy email"
            aria-label={copied ? 'Email copied' : 'Copy email'}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(user.email)
                setCopied(true)
                setFailed(false)
              } catch {
                setFailed(true)
              }
            }}
          >
            {copied ? <Check size={17} /> : <Copy size={16} />}
          </button>
        </div>
        {failed && <p role="alert">Select and copy the email address above.</p>}
        <dl>
          <div>
            <dt>Workspace</dt>
            <dd>{user.workspaceName}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{roles[user.role]}</dd>
          </div>
          <div>
            <dt>Joined</dt>
            <dd>{dateLabel(user.createdAt)}</dd>
          </div>
          <div>
            <dt>Access</dt>
            <dd>{user.suspended ? 'Suspended' : 'Active'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user.verified ? 'Verified' : 'Unverified'}</dd>
          </div>
          <div>
            <dt>Projects</dt>
            <dd>{user.projectCount}</dd>
          </div>
          <div>
            <dt>Assigned tasks</dt>
            <dd>
              {user.taskCount} total · {user.openCount} open
            </dd>
          </div>
        </dl>
        {onTask && assignments.length > 0 && (
          <div className="tm-assignments">
            <h3>Open tasks</h3>
            {assignments.map((task) => (
              <button
                key={task.id}
                onClick={() => {
                  close()
                  onTask(task)
                }}
              >
                <span>
                  {task.title}
                  <small>
                    {projects.get(task.projectId)?.name}
                    {task.dueDate && ' · Due ' + dateLabel(task.dueDate + 'T12:00:00')}
                  </small>
                </span>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

const actions = {
  edit: { title: 'Edit member', submit: 'Save changes', message: 'Member updated' },
  remove: { title: 'Remove member?', submit: 'Remove member', message: 'Member removed' },
  reset: {
    title: 'Send password reset link?',
    submit: 'Send reset link',
    message: 'Password reset requested',
  },
  approve: { title: 'Approve request?', submit: 'Approve request', message: 'Member approved' },
  reject: { title: 'Reject request?', submit: 'Reject request', message: 'Request rejected' },
  revoke: { title: 'Revoke invitation?', submit: 'Revoke invitation', message: 'Invitation revoked' },
}

export function TeamDialog({ action, store, onTask, close, reload }: Props) {
  const [name, setName] = useState('user' in action ? action.user.name : '')
  const [color, setColor] = useState('user' in action ? (action.user.avatarColor ?? null) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (action.kind === 'invite')
    return <InviteMembers store={store} show={close} onCreated={() => void reload()} />
  if (action.kind === 'profile')
    return <Profile user={action.user} store={store} close={close} onTask={onTask} />

  async function finished(message: string) {
    await reload()
    close()
    store.notify(message)
  }
  if (action.kind === 'access') {
    const { user } = action
    return (
      <ConfirmAccess
        subject="member"
        name={user.name}
        email={user.email}
        suspended={user.suspended}
        onCancel={close}
        onConfirm={async () => {
          await request('members/' + user.id, 'PATCH', { suspended: !user.suspended })
          await finished(user.name + (user.suspended ? ' can sign in again.' : ' has been suspended.'))
        }}
      />
    )
  }
  const info = actions[action.kind]
  const danger = ['remove', 'reject', 'revoke'].includes(action.kind)
  const target = 'user' in action ? action.user : 'application' in action ? action.application : null
  function dismiss() {
    if (!busy) close()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      switch (action.kind) {
        case 'edit':
          await request('team/' + action.user.id, 'PUT', { name: name.trim(), avatarColor: color })
          break
        case 'reset':
          await request('forgot-password', 'POST', { email: action.user.email })
          break
        case 'remove':
          await request('team/' + action.user.id, 'DELETE')
          break
        case 'approve':
        case 'reject':
          await request('team/requests/' + action.application.id + '/' + action.kind, 'POST', {})
          break
        case 'revoke':
          await request('invites/' + action.invite.id, 'DELETE')
          break
        default:
          return
      }
      await finished(info.message)
    } catch (reason) {
      setError(errorMessage(reason))
      setBusy(false)
    }
  }
  return (
    <Modal title={info.title} onClose={dismiss}>
      <form className="stack tm-form" onSubmit={submit}>
        {target && (
          <div className="tm-person">
            <Avatar
              member={action.kind === 'edit' ? { ...target, name, avatarColor: color } : target}
              size={38}
            />
            <span>
              <strong>{target.name}</strong>
              <small>{target.email}</small>
            </span>
          </div>
        )}
        {action.kind === 'edit' && (
          <>
            <label>
              Full name
              <input
                data-focus
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <AvatarColor value={color} onChange={setColor} disabled={busy} />
          </>
        )}
        {action.kind === 'reset' && (
          <p>
            The member will receive a private link to choose a new password. It expires in 30 minutes.
          </p>
        )}
        {action.kind === 'remove' && (
          <p>
            This permanently deletes the member’s login. If they have task or attendance history, suspend
            them instead.
          </p>
        )}
        {action.kind === 'approve' && (
          <p>This person can sign in and access projects shared with all members.</p>
        )}
        {action.kind === 'reject' && (
          <p>This discards the request. A new invitation will be needed to join.</p>
        )}
        {action.kind === 'revoke' && (
          <p>
            The invitation{' '}
            {action.invite.email && (
              <>
                for <strong>{action.invite.email}</strong>{' '}
              </>
            )}
            created {dateLabel(action.invite.createdAt, true)} will stop working immediately.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="secondary"
            data-focus={action.kind !== 'edit' || undefined}
            onClick={dismiss}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            className={'primary' + (danger ? ' danger' : '')}
            disabled={busy || (action.kind === 'edit' && !name.trim())}
          >
            {busy ? 'Saving…' : info.submit}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
