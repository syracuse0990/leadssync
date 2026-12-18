import { useState } from 'react'
import { BadgeCheck, CirclePause, CirclePlay, LoaderCircle } from 'lucide-react'
import { Modal } from '../ui'
import { Avatar } from '../shared'
import { dateLabel, failureMessage, type AccountUser } from './accounts'

export function AccessStatus({ suspended }: { suspended: boolean }) {
  return (
    <span className="adm-status" data-suspended={suspended}>
      {suspended ? 'Suspended' : 'Active'}
    </span>
  )
}

export function LoadState({ error, retry }: { error: string; retry: () => void }) {
  return error ? (
    <div className="adm-message" role="alert">
      {error}
      <button type="button" className="text-link" onClick={retry}>
        Try again
      </button>
    </div>
  ) : (
    <div className="adm-message" role="status">
      <LoaderCircle size={17} className="adm-spinner" /> Loading…
    </div>
  )
}

interface PeopleProps {
  users: AccountUser[]
  onSelect?: (member: AccountUser) => void
  disabled?: boolean
}

export function People({ users, onSelect, disabled }: PeopleProps) {
  return (
    <ul className="adm-people" aria-label="Registered users">
      {users.map((person) => (
        <li key={person.id}>
          <Avatar member={person} size={33} />
          <div className="adm-person">
            <strong>
              {person.name}
              {person.verified && <BadgeCheck size={15} role="img" aria-label="Email verified" />}
            </strong>
            <span>{person.email}</span>
            <span>
              {person.role === 'owner' ? 'Account holder' : 'User'} · Joined{' '}
              {dateLabel(person.createdAt)}
              {!person.verified && ' · Unverified'}
            </span>
          </div>
          <div className="adm-access">
            <AccessStatus suspended={person.suspended} />
            {onSelect && person.role === 'member' && (
              <button
                type="button"
                disabled={disabled}
                className="text-link"
                aria-label={(person.suspended ? 'Reactivate ' : 'Suspend ') + person.name}
                onClick={() => onSelect(person)}
              >
                {person.suspended ? 'Reactivate' : 'Suspend'}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

interface ConfirmProps {
  subject: 'account' | 'member'
  name: string
  email: string
  suspended: boolean
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export function ConfirmAccess({ subject, name, email, suspended, onCancel, onConfirm }: ConfirmProps) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const action = (suspended ? 'Reactivate ' : 'Suspend ') + subject
  const description =
    subject === 'account'
      ? suspended
        ? 'The account holder and active users can sign in again. Individually suspended users will remain suspended.'
        : 'Everyone will be signed out on all devices. Existing invitations, verification links and password reset links will expire. Projects and tasks will be preserved.'
      : suspended
        ? 'This member can sign in again and open projects shared with them.'
        : 'This member will be signed out on all devices and lose workspace access. Verification and password reset links will expire. Tasks and comments will be preserved.'

  async function apply() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (reason) {
      setError(failureMessage(reason))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={action + '?'}
      onClose={() => {
        if (!busy) onCancel()
      }}
    >
      <div className="adm-confirm">
        <div className="adm-person">
          <strong>{name}</strong>
          <span>{email}</span>
        </div>
        <p>{description}</p>
        {error && (
          <p role="alert" className="adm-error">
            {error}
          </p>
        )}
        <div className="adm-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel} data-focus>
            Cancel
          </button>
          <button
            type="button"
            className={suspended ? 'primary' : 'primary danger'}
            disabled={busy}
            onClick={() => void apply()}
          >
            {suspended ? <CirclePlay /> : <CirclePause />}
            {busy ? 'Saving…' : action}
          </button>
        </div>
      </div>
    </Modal>
  )
}
