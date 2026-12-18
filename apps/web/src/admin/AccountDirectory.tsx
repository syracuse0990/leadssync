import { useState } from 'react'
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  CirclePlay,
  FilterX,
  Search,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { Modal } from '../ui'
import { request } from '../api'
import { AccessStatus, ConfirmAccess, LoadState, People } from './Access'
import {
  dateLabel,
  kindLabels,
  useDirectory,
  type Account,
  type AccountUser,
  type Kind,
} from './accounts'

const pageSize = 10
const accountIcons = { company: Building2, group: Users, individual: UserRound }
const orders = {
  newest: {
    label: 'Newest first',
    compare: (a: Account, b: Account) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  },
  oldest: {
    label: 'Oldest first',
    compare: (a: Account, b: Account) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  },
  name: { label: 'Name A–Z', compare: (a: Account, b: Account) => a.name.localeCompare(b.name) },
  users: { label: 'Most users', compare: (a: Account, b: Account) => b.userCount - a.userCount },
}
type Order = keyof typeof orders
type Status = 'active' | 'suspended' | ''

function AccountIcon({ kind }: { kind: Kind }) {
  const Icon = accountIcons[kind]
  return (
    <span className="adm-kind" data-kind={kind}>
      <Icon size={18} />
    </span>
  )
}

interface DetailProps {
  account: Account
  onClose: () => void
  onChange: () => Promise<void>
}

function AccountDetails({ account, onClose, onChange }: DetailProps) {
  const path = 'admin/accounts/' + account.id
  const { data, error, refresh } = useDirectory<{ users: AccountUser[] }>(path + '/users')
  const [confirm, setConfirm] = useState(false)
  async function apply() {
    await request(path, 'PATCH', { suspended: !account.suspended })
    await onChange()
  }

  return (
    <Modal title="Account details" onClose={onClose} wide>
      <div className="adm-detail">
        <div className="adm-detail-title">
          <AccountIcon kind={account.kind} />
          <div className="adm-person">
            <strong>{account.name}</strong>
            <span>
              {kindLabels[account.kind]} · Registered {dateLabel(account.createdAt)}
            </span>
          </div>
          <AccessStatus suspended={account.suspended} />
        </div>
        <div className="adm-detail-counts">
          <strong>Users ({data?.users.length ?? account.userCount})</strong>
          <span>
            {account.projectCount} {account.projectCount === 1 ? 'project' : 'projects'}
          </span>
        </div>
        {account.suspended && (
          <p className="adm-muted">
            All sign-ins are blocked while the account is suspended. Individual access settings are shown
            below.
          </p>
        )}
        {data ? <People users={data.users} /> : <LoadState error={error} retry={refresh} />}
        <div className="adm-actions">
          <button
            type="button"
            className={account.suspended ? 'primary' : 'secondary adm-warning'}
            onClick={() => setConfirm(true)}
          >
            {account.suspended ? <CirclePlay /> : <CirclePause />}
            {account.suspended ? 'Reactivate account' : 'Suspend account'}
          </button>
        </div>
        {confirm && (
          <ConfirmAccess
            subject="account"
            name={account.name}
            email={account.ownerEmail}
            suspended={account.suspended}
            onCancel={() => setConfirm(false)}
            onConfirm={apply}
          />
        )}
      </div>
    </Modal>
  )
}

interface Props {
  accounts: Account[]
  onUpdate: (account: Account) => Promise<void>
}

export function AccountDirectory({ accounts, onUpdate }: Props) {
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<Kind | ''>('')
  const [status, setStatus] = useState<Status>('')
  const [sort, setSort] = useState<Order>('newest')
  const [page, setPage] = useState(0)
  const [selectedId, select] = useState<string>()
  const selected = accounts.find((a) => a.id === selectedId)
  const query = search.trim().toLowerCase()
  const matching = accounts
    .filter(
      (a) =>
        (!kind || a.kind === kind) &&
        (!status || (status === 'suspended') === a.suspended) &&
        [a.name, a.ownerName, a.ownerEmail].some((value) => value.toLowerCase().includes(query)),
    )
    .sort(orders[sort].compare)
  const pageCount = Math.ceil(matching.length / pageSize)
  const current = Math.max(0, Math.min(page, pageCount - 1))
  const start = current * pageSize
  const entries = matching.slice(start, start + pageSize)

  function clear() {
    setSearch('')
    setKind('')
    setStatus('')
    setPage(0)
  }

  return (
    <section className="adm-panel" aria-label="Account directory">
      <div className="adm-filters">
        <div className="adm-search">
          <Search size={17} />
          <input
            aria-label="Search accounts by name, account holder or email"
            placeholder="Search accounts, names or emails"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
          />
          {search && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Clear search"
              onClick={() => {
                setSearch('')
                setPage(0)
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <select
          aria-label="Account type"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as Kind | '')
            setPage(0)
          }}
        >
          <option value="">All types</option>
          {Object.entries(kindLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Account status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as Status)
            setPage(0)
          }}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <select
          aria-label="Sort accounts"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as Order)
            setPage(0)
          }}
        >
          {Object.entries(orders).map(([value, order]) => (
            <option key={value} value={value}>
              {order.label}
            </option>
          ))}
        </select>
      </div>
      {entries.length ? (
        <>
          <table className="adm-table" aria-label="Registered accounts">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Account holder</th>
                <th scope="col">Users</th>
                <th scope="col">Projects</th>
                <th scope="col">Registered</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((account) => (
                <tr key={account.id}>
                  <td>
                    <button
                      type="button"
                      className="adm-open"
                      onClick={() => select(account.id)}
                      aria-label={'View ' + account.name}
                    >
                      <AccountIcon kind={account.kind} />
                      <span className="adm-cell">
                        <strong title={account.name}>{account.name}</strong>
                        <span>{kindLabels[account.kind]}</span>
                      </span>
                      <ChevronRight className="adm-row-arrow" size={16} aria-hidden />
                    </button>
                  </td>
                  <td>
                    <span className="adm-cell">
                      <strong title={account.ownerName}>{account.ownerName}</strong>
                      <span title={account.ownerEmail}>{account.ownerEmail}</span>
                    </span>
                  </td>
                  <td>
                    {account.userCount}
                    <span className="adm-mobile-label">
                      {account.userCount === 1 ? ' user' : ' users'}
                    </span>
                  </td>
                  <td>
                    {account.projectCount}
                    <span className="adm-mobile-label">
                      {account.projectCount === 1 ? ' project' : ' projects'}
                    </span>
                  </td>
                  <td>
                    <time dateTime={account.createdAt}>{dateLabel(account.createdAt)}</time>
                  </td>
                  <td>
                    <AccessStatus suspended={account.suspended} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="adm-pagination">
            <span aria-live="polite">
              {matching.length === 1
                ? '1 account'
                : start + 1 + '–' + (start + entries.length) + ' of ' + matching.length + ' accounts'}
            </span>
            {pageCount > 1 && (
              <div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Previous page"
                  disabled={!current}
                  onClick={() => setPage(current - 1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <span>
                  {current + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Next page"
                  disabled={current === pageCount - 1}
                  onClick={() => setPage(current + 1)}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            )}
          </footer>
        </>
      ) : (
        <div className="adm-empty" role="status">
          {accounts.length ? (
            <>
              <FilterX size={24} />
              <strong>No matching accounts</strong>
              <button type="button" className="text-link" onClick={clear}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <Users size={24} />
              <strong>No registrations yet</strong>
              <p>Customer accounts will appear here when they sign up.</p>
            </>
          )}
        </div>
      )}
      {selected && (
        <AccountDetails
          key={selected.id}
          account={selected}
          onClose={() => select(undefined)}
          onChange={async () => {
            select(undefined)
            await onUpdate(selected)
          }}
        />
      )}
    </section>
  )
}
