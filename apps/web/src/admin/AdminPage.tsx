import { useEffect, useState } from 'react'
import {
  Building2,
  CalendarCheck,
  CheckCircle2,
  CirclePause,
  CirclePlay,
  History,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import { VerificationNotice } from '../account/Branding'
import { Avatar } from '../shared'
import type { User } from '../types'
import { AccountDirectory } from './AccountDirectory'
import { LoadState } from './Access'
import {
  dateLabel,
  failureMessage,
  useDirectory,
  type Account,
  type AuditEvent,
  type Directory,
} from './accounts'
import './admin.css'

interface AdminProps {
  user: User
  onSignOut: () => Promise<void>
}

function Metrics({ accounts }: { accounts: Account[] }) {
  const suspended = accounts.filter((a) => a.suspended).length
  const metrics = [
    { label: 'Total accounts', value: accounts.length, Icon: Building2 },
    { label: 'Active accounts', value: accounts.length - suspended, Icon: CheckCircle2 },
    { label: 'Suspended', value: suspended, Icon: CirclePause },
    {
      label: 'Registered users',
      value: accounts.reduce((total, a) => total + a.userCount, 0),
      Icon: Users,
    },
  ]
  return (
    <dl className="adm-metrics" aria-label="Platform totals">
      {metrics.map(({ label, value, Icon }) => (
        <div key={label}>
          <dt>
            <Icon size={16} />
            {label}
          </dt>
          <dd>{value.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  )
}

function AuditLog({ events }: { events: AuditEvent[] }) {
  if (!events.length)
    return (
      <div className="adm-panel adm-empty">
        <History size={24} />
        <strong>No access changes yet</strong>
        <p>Account suspensions and reactivations will appear here.</p>
      </div>
    )
  return (
    <ol className="adm-panel adm-log" aria-label="Account changes">
      {events.map((event) => (
        <li key={event.id}>
          {event.action === 'suspended' ? (
            <CirclePause size={18} color="#be5d30" />
          ) : (
            <CirclePlay size={18} color="#178058" />
          )}
          <span>
            <strong>{event.actorName}</strong> {event.action} <strong>{event.accountName}</strong>
          </span>
          <time dateTime={event.createdAt}>{dateLabel(event.createdAt, true)}</time>
        </li>
      ))}
    </ol>
  )
}

export function AdminPage({ user, onSignOut }: AdminProps) {
  const { data, loading, error, refresh } = useDirectory<Directory>('admin/accounts')
  const [tab, setTab] = useState<'Accounts' | 'Audit log'>('Accounts')
  const [message, setMessage] = useState('')
  const [leaving, setLeaving] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const directory = tab === 'Accounts'

  useEffect(() => {
    document.title = tab + ' · LeadsSync Admin'
    setMessage('')
  }, [tab])

  async function signOut() {
    setLeaving(true)
    setSignOutError('')
    try {
      await onSignOut()
    } catch (reason) {
      setSignOutError(failureMessage(reason))
    } finally {
      setLeaving(false)
    }
  }

  return (
    <div className="adm-console">
      <header className="adm-header">
        <div className="adm-container">
          <div className="adm-logo">
            <img src="/logo.svg" alt="" width="29" height="29" />
            LeadsSync
          </div>
          <nav aria-label="Administration">
            <button
              type="button"
              aria-current={directory ? 'page' : undefined}
              onClick={() => setTab('Accounts')}
            >
              <Building2 size={16} /> Accounts
            </button>
            <button
              type="button"
              aria-current={!directory ? 'page' : undefined}
              onClick={() => setTab('Audit log')}
            >
              <History size={17} /> Audit log
            </button>
            <a href="/users">
              <Users size={16} /> Team
            </a>
            <a href="/attendance">
              <CalendarCheck size={16} /> Attendance
            </a>
          </nav>
          <div className="adm-profile">
            <Avatar member={user} size={34} />
            <span>
              <strong title={user.email}>{user.name}</strong>
              <span>
                <ShieldCheck size={13} />
                Super Admin
              </span>
            </span>
          </div>
          <button
            type="button"
            className="secondary"
            aria-label="Sign out"
            onClick={() => void signOut()}
            disabled={leaving}
          >
            <LogOut />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      <main className="adm-container">
        <VerificationNotice user={user} />
        <div className="adm-heading">
          <div>
            <h1>{tab}</h1>
            <p>
              {directory
                ? 'Manage customer accounts and workspace access.'
                : 'The latest 100 account suspensions and reactivations.'}
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setMessage('')
              void refresh()
            }}
            disabled={loading}
            aria-label="Refresh"
          >
            <RefreshCw className={loading ? 'adm-spinner' : ''} />
            <span>Refresh</span>
          </button>
        </div>
        {signOutError && (
          <p className="adm-error" role="alert">
            {signOutError}
          </p>
        )}
        {!data ? (
          <LoadState error={error} retry={refresh} />
        ) : directory ? (
          <>
            <Metrics accounts={data.accounts} />
            {message && (
              <div className="adm-success" role="status">
                <CheckCircle2 size={16} /> {message}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Dismiss"
                  onClick={() => setMessage('')}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            <AccountDirectory
              accounts={data.accounts}
              onUpdate={async (account) => {
                setMessage(account.name + (account.suspended ? ' was reactivated.' : ' was suspended.'))
                await refresh()
              }}
            />
          </>
        ) : (
          <AuditLog events={data.audit} />
        )}
      </main>
    </div>
  )
}
