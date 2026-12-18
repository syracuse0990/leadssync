import { useState } from 'react'
import { UserRoundPlus } from 'lucide-react'
import { Modal } from '../ui'
import { request } from '../api'
import { ConfirmAccess, LoadState, People } from './Access'
import { useDirectory, type AccountUser } from './accounts'
import './admin.css'

interface ManageMembersProps {
  onClose: () => void
  onInvite: () => void
  onRefresh: () => Promise<void>
}

export function ManageMembers({ onClose, onInvite, onRefresh }: ManageMembersProps) {
  const { data, refresh, loading, error } = useDirectory<{ users: AccountUser[] }>('members')
  const [selected, select] = useState<AccountUser>()
  const [result, setResult] = useState('')
  const users = data?.users ?? []
  const suspended = users.filter((member) => member.suspended).length

  async function changeAccess(member: AccountUser) {
    await request('members/' + member.id, 'PATCH', { suspended: !member.suspended })
    select(undefined)
    setResult(member.name + (member.suspended ? ' can sign in again.' : ' has been suspended.'))
    await Promise.all([refresh(), onRefresh()])
  }

  return (
    <Modal title="Manage members" onClose={onClose} wide>
      <div className="adm-members">
        {data ? (
          <>
            <div className="adm-members-head">
              <span>
                {users.length - suspended} active · {suspended} suspended
              </span>
              <button type="button" className="primary" onClick={onInvite}>
                <UserRoundPlus /> Invite members
              </button>
            </div>
            {result && (
              <div className="adm-success" role="status">
                {result}
              </div>
            )}
            <People users={users} onSelect={select} disabled={loading} />
          </>
        ) : (
          <LoadState error={error} retry={refresh} />
        )}
        {selected && (
          <ConfirmAccess
            subject="member"
            name={selected.name}
            email={selected.email}
            suspended={selected.suspended}
            onConfirm={() => changeAccess(selected)}
            onCancel={() => select(undefined)}
          />
        )}
      </div>
    </Modal>
  )
}
