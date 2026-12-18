import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  UserRoundPlus,
  UsersRound,
} from 'lucide-react'
import { LoadState } from '../admin/Access'
import { useDirectory } from '../admin/accounts'
import type { Task } from '../types'
import type { WorkspaceStore } from '../workspace'
import { DirectoryTable, Invitations, Requests } from './Tables'
import { TeamDialog } from './TeamDialog'
import {
  demoDirectory,
  directoryRows,
  exportDirectory,
  type Action,
  type Filter,
  type SortKey,
  type TeamData,
} from './model'
import './team.css'

interface Props {
  store: WorkspaceStore
  onTask?: (task: Task) => void
}

export default function TeamPage(props: Props) {
  if (props.store.demo) return <Directory {...props} data={demoDirectory(props.store.data)} />
  return <ConnectedDirectory {...props} />
}

function ConnectedDirectory(props: Props) {
  const { data, loading, error, refresh } = useDirectory<TeamData>('team')
  const admin = props.store.data.user.role === 'super_admin'
  useEffect(() => {
    if (admin) document.title = 'Team · LeadsSync Admin'
    function sync() {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', sync)
    const interval = window.setInterval(sync, 30000)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', sync)
    }
  }, [admin, refresh])
  return data ? (
    <Directory {...props} data={data} loading={loading} refresh={refresh} />
  ) : (
    <div className="section-area">
      {admin && (
        <a className="tm-back" href="/app">
          <ArrowLeft size={16} /> Accounts
        </a>
      )}
      <LoadState error={error} retry={refresh} />
    </div>
  )
}

const pageSize = 20
function Directory({
  store,
  onTask,
  data,
  refresh,
  loading,
}: Props & {
  data: TeamData
  refresh?: () => Promise<void>
  loading?: boolean
}) {
  const { user, workspace } = store.data
  const admin = user.role === 'super_admin'
  const manage = !store.demo && user.role === 'owner'
  const [filter, setFilter] = useState<Filter>('All')
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [account, setAccount] = useState('')
  const [sort, setSort] = useState<SortKey>('name')
  const [ascending, setAscending] = useState(true)
  const [page, setPage] = useState(0)
  const [action, setAction] = useState<Action>()
  const list = filter !== 'Pending' && filter !== 'Invites'
  const tenants = new Map(data.users.map((u) => [u.workspaceId, u.workspaceName]))
  const suspended = data.users.filter((u) => u.suspended).length
  const tabs: [Filter, number][] = [
    ['All', data.users.length],
    ['Active', data.users.length - suspended],
    ['Suspended', suspended],
  ]
  if (manage) tabs.push(['Pending', data.pending.length], ['Invites', data.invites.length])
  const term = query.trim().toLowerCase()
  const people = directoryRows(data.users, filter, query, role, account, sort, ascending)
  const pending = data.pending.filter((p) => (p.name + ' ' + p.email).toLowerCase().includes(term))
  const invites = data.invites.filter((i) => (i.email ?? 'Private link').toLowerCase().includes(term))
  const count = list ? people.length : filter === 'Pending' ? pending.length : invites.length
  const pages = Math.ceil(count / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * pageSize
  const end = start + pageSize
  const filtered = query || (list && (role || account))

  function clearFilters() {
    setQuery('')
    setAccount('')
    setRole('')
    setPage(0)
  }
  function switchTab(next: Filter) {
    if (next === filter) return
    clearFilters()
    setFilter(next)
    if (next === 'Pending' || next === 'Invites') void refresh?.()
  }
  function order(key: SortKey) {
    setAscending(key === sort ? !ascending : key === 'name' || key === 'workspaceName')
    setSort(key)
    setPage(0)
  }

  return (
    <section className="tm-page" aria-labelledby="team-title">
      {admin && (
        <a className="tm-back" href="/app">
          <ArrowLeft size={16} /> Accounts
        </a>
      )}
      <header className="tm-header">
        <h1 id="team-title">Team</h1>
        <span className="tm-workspace">{admin ? 'All workspaces' : workspace.name}</span>
        <span className="spacer" />
        {list && (manage || admin) && (
          <button
            className="secondary"
            disabled={!people.length}
            onClick={() => exportDirectory(people)}
            aria-label="Export CSV"
            title="Export filtered members to CSV"
          >
            <Download />
            <span>Export CSV</span>
          </button>
        )}
        {manage && (
          <button className="primary" onClick={() => setAction({ kind: 'invite' })}>
            <UserRoundPlus /> Invite members
          </button>
        )}
      </header>
      <div role="tablist" className="tm-tabs" aria-label="Team access">
        {tabs.map(([label, total], index) => (
          <button
            key={label}
            id={'team-' + label}
            role="tab"
            aria-selected={filter === label}
            aria-controls="team-panel"
            tabIndex={filter === label ? 0 : -1}
            onClick={() => switchTab(label)}
            onKeyDown={(e) => {
              const targets: Partial<Record<string, number>> = {
                Home: 0,
                End: tabs.length - 1,
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
              }
              const next = targets[e.key]
              if (typeof next !== 'number') return
              e.preventDefault()
              switchTab(tabs[next][0])
              document.getElementById('team-' + tabs[next][0])?.focus()
            }}
          >
            {label} <span className={label === 'Pending' && total ? 'tm-waiting' : ''}>{total}</span>
          </button>
        ))}
      </div>
      <div id="team-panel" role="tabpanel" aria-labelledby={'team-' + filter}>
        <div className="tm-tools">
          <label className="search-box">
            <Search size={16} />
            <input
              type="search"
              aria-label="Search team"
              placeholder={filter === 'Invites' ? 'Search invitations' : 'Search name or email'}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(0)
              }}
            />
          </label>
          {list && (
            <select
              aria-label="Filter by role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value)
                setPage(0)
              }}
            >
              <option value="">All roles</option>
              <option value="owner">Account Holder</option>
              <option value="member">User</option>
            </select>
          )}
          {admin && (
            <select
              aria-label="Filter by workspace"
              value={account}
              onChange={(e) => {
                setAccount(e.target.value)
                setPage(0)
              }}
            >
              <option value="">All workspaces</option>
              {[...tenants]
                .sort((a, b) => a[1].localeCompare(b[1]))
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          )}
          <span className="spacer" />
          {filtered && (
            <button className="text-link" onClick={clearFilters}>
              Clear filters
            </button>
          )}
          {refresh && (
            <button
              className="icon-btn"
              aria-label="Refresh team"
              title="Refresh team"
              disabled={loading}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} />
            </button>
          )}
        </div>
        {!count ? (
          <div className="tm-empty" role="status">
            <UsersRound size={26} />
            <strong>
              {filtered
                ? 'No matches'
                : {
                    Pending: 'No pending requests',
                    Invites: 'No outstanding invitations',
                    Active: 'No active members',
                    Suspended: 'No suspended members',
                    All: 'No members yet',
                  }[filter]}
            </strong>
            {filtered
              ? 'Try a different name or filter.'
              : filter === 'Pending'
                ? 'Requests appear here when an invitation requires approval.'
                : filter === 'Invites'
                  ? 'Unused invitation links appear here until they expire.'
                  : null}
          </div>
        ) : filter === 'Pending' ? (
          <Requests rows={pending.slice(start, end)} select={setAction} />
        ) : filter === 'Invites' ? (
          <Invitations rows={invites.slice(start, end)} select={setAction} />
        ) : (
          <DirectoryTable
            rows={people.slice(start, end)}
            admin={admin}
            manage={manage}
            userId={user.id}
            sort={sort}
            ascending={ascending}
            order={order}
            select={setAction}
          />
        )}
        {pages > 1 && (
          <footer className="tm-paging">
            <span aria-live="polite">
              {start + 1}–{Math.min(end, count)} of {count}
            </span>
            <button
              className="icon-btn"
              aria-label="Previous page"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-btn"
              aria-label="Next page"
              disabled={current + 1 >= pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </footer>
        )}
      </div>
      {action && (
        <TeamDialog
          action={action}
          store={store}
          close={() => setAction(undefined)}
          onTask={onTask}
          reload={async () => {
            await Promise.all([refresh?.(), store.refresh()])
          }}
        />
      )}
    </section>
  )
}
