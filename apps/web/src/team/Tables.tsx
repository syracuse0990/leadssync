import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  Check,
  CirclePause,
  CirclePlay,
  Crown,
  Ellipsis,
  KeyRound,
  Link2,
  Pencil,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { Avatar } from '../shared'
import { Popover } from '../ui'
import { dateLabel } from '../admin/accounts'
import { roles, type Action, type Application, type Invite, type Person, type SortKey } from './model'

type Rows<T> = { rows: T[]; select: (action: Action) => void }

function MemberMenu({ user, select }: { user: Person; select: Rows<Person>['select'] }) {
  return (
    <Popover label={'Actions for ' + user.name} trigger={<Ellipsis size={19} />} width={209}>
      {(close) => {
        function pick(kind: 'edit' | 'access' | 'reset' | 'remove') {
          close()
          select({ kind, user })
        }
        return (
          <>
            <button onClick={() => pick('edit')}>
              <Pencil /> Edit member
            </button>
            {!user.suspended && (
              <button onClick={() => pick('reset')}>
                <KeyRound /> Send reset link
              </button>
            )}
            <button onClick={() => pick('access')}>
              {user.suspended ? <CirclePlay /> : <CirclePause />}
              {user.suspended ? 'Reactivate member' : 'Suspend member'}
            </button>
            <hr />
            <button className="tm-remove" onClick={() => pick('remove')}>
              <Trash2 /> Remove member
            </button>
          </>
        )
      }}
    </Popover>
  )
}

export function DirectoryTable({
  rows,
  admin,
  manage,
  userId,
  sort,
  ascending,
  order,
  select,
}: Rows<Person> & {
  admin: boolean
  manage: boolean
  userId: string
  sort: SortKey
  ascending: boolean
  order: (key: SortKey) => void
}) {
  function header(key: SortKey, label: string) {
    const Icon = key !== sort ? ArrowUpDown : ascending ? ArrowUp : ArrowDown
    return (
      <th
        scope="col"
        className={'tm-' + key}
        aria-sort={key !== sort ? undefined : ascending ? 'ascending' : 'descending'}
      >
        <button onClick={() => order(key)}>
          {label}
          <Icon size={13} />
        </button>
      </th>
    )
  }
  return (
    <div className="tm-box">
      <table className="tm-table" aria-label="Team members">
        <thead>
          <tr>
            {header('name', 'Member')}
            {admin && header('workspaceName', 'Workspace')}
            <th scope="col" className="tm-role">
              Role
            </th>
            <th scope="col" className="tm-status">
              Status
            </th>
            {header('projectCount', 'Projects')}
            {header('openCount', 'Tasks')}
            {header('createdAt', 'Joined')}
            {manage && <th scope="col" className="tm-actions" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((user) => (
            <tr key={user.id}>
              <th scope="row" className="tm-name">
                <button
                  className="tm-person"
                  title={'View ' + user.name}
                  onClick={() => select({ kind: 'profile', user })}
                >
                  <Avatar member={user} size={35} />
                  <span>
                    <strong>
                      <span>{user.name}</span>
                      {user.id === userId && <small>You</small>}
                      {user.verified && <BadgeCheck size={15} role="img" aria-label="Email verified" />}
                    </strong>
                    <small title={user.email}>{user.email}</small>
                  </span>
                </button>
              </th>
              {admin && (
                <td className="tm-workspaceName" title={user.workspaceName}>
                  {user.workspaceName}
                </td>
              )}
              <td className="tm-role">
                <span data-role={user.role}>
                  {user.role === 'owner' ? <Crown size={15} /> : <UserRound size={15} />}
                  {roles[user.role]}
                </span>
              </td>
              <td className="tm-status">
                <span data-suspended={user.suspended}>{user.suspended ? 'Suspended' : 'Active'}</span>
              </td>
              <td className="tm-projectCount">
                {user.projectCount} <span>{user.projectCount === 1 ? 'project' : 'projects'}</span>
              </td>
              <td className="tm-openCount">
                <button
                  onClick={() => select({ kind: 'profile', user })}
                  title={'View assignments for ' + user.name}
                >
                  {user.taskCount ? (
                    <>
                      <span>
                        {user.openCount} open <small>of {user.taskCount}</small>
                      </span>
                      <span className="tm-progress" aria-hidden="true">
                        <span
                          style={{
                            width: (100 * (user.taskCount - user.openCount)) / user.taskCount + '%',
                          }}
                        />
                      </span>
                    </>
                  ) : (
                    <span className="tm-muted">No tasks</span>
                  )}
                </button>
              </td>
              <td className="tm-createdAt">
                <time dateTime={user.createdAt}>{dateLabel(user.createdAt)}</time>
              </td>
              {manage && (
                <td className="tm-actions">
                  {user.role === 'member' && <MemberMenu user={user} select={select} />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Requests({ rows, select }: Rows<Application>) {
  return (
    <ul className="tm-box tm-queue" aria-label="Pending requests">
      {rows.map((application) => (
        <li key={application.id}>
          <div className="tm-person">
            <Avatar member={application} size={35} />
            <span>
              <strong>{application.name}</strong>
              <small>{application.email}</small>
            </span>
          </div>
          <span>Requested {dateLabel(application.createdAt)}</span>
          <div>
            <button
              className="secondary"
              aria-label={'Reject ' + application.name}
              onClick={() => select({ kind: 'reject', application })}
            >
              <X /> Reject
            </button>
            <button
              className="primary"
              aria-label={'Approve ' + application.name}
              onClick={() => select({ kind: 'approve', application })}
            >
              <Check /> Approve
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function Invitations({ rows, select }: Rows<Invite>) {
  return (
    <ul className="tm-box tm-queue" aria-label="Unused invitations">
      {rows.map((invite) => (
        <li key={invite.id}>
          <div className="tm-person">
            <span className="tm-link">
              <Link2 size={17} />
            </span>
            <span>
              <strong>{invite.email || 'Private link'}</strong>
              <small>
                {invite.requireApproval ? 'Approval required' : 'Direct access'} · Created{' '}
                {dateLabel(invite.createdAt, true)}
              </small>
            </span>
          </div>
          <span>Expires {dateLabel(invite.expiresAt, true)}</span>
          <div>
            <button className="secondary" onClick={() => select({ kind: 'revoke', invite })}>
              Revoke
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
