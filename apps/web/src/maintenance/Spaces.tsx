import { useState, type FormEvent } from 'react'
import { ChevronDown, Folder, LockKeyhole, Search, Users } from 'lucide-react'
import { Avatar } from '../shared'
import type { Changes, MaintenanceData, Space } from './model'

function accessLabel(space: Space) {
  if (space.visibleToAll) return 'All members'
  const n = space.memberIds.length
  if (!n) return 'Hidden'
  return n === 1 ? '1 member' : n + ' members'
}

export function Spaces({ data, changes }: { data: MaintenanceData; changes: Changes }) {
  const [expanded, setExpanded] = useState<string>()
  const { members, projects } = data
  const visible = projects.filter((p) => p.visibleToAll || p.memberIds.length).length
  function toggle(id?: string) {
    changes.clear()
    setExpanded(id === expanded ? undefined : id)
  }
  return (
    <>
      <div className="mt-info">
        <p>Choose who can see each project. Account Holders always have access.</p>
        <span>
          {visible} of {projects.length} shared
        </span>
      </div>
      {!projects.length ? (
        <div className="mt-box mt-empty">
          <Folder size={25} />
          <strong>No projects yet</strong>
          <p>Create a project in the sidebar to manage who can access it.</p>
        </div>
      ) : (
        <div className="mt-box">
          {projects.map((space) => {
            const open = expanded === space.id
            const hidden = !space.visibleToAll && !space.memberIds.length
            return (
              <div className="mt-space" key={space.id}>
                <button
                  className="mt-space-title"
                  aria-expanded={open}
                  aria-controls={open ? 'mt-access' : undefined}
                  disabled={changes.busy}
                  onClick={() => toggle(space.id)}
                >
                  <Folder size={18} color={space.color} />
                  <strong title={space.name}>{space.name}</strong>
                  <small>{space.key}</small>
                  <span>
                    {hidden ? <LockKeyhole size={14} /> : <Users size={15} />}
                    {accessLabel(space)}
                  </span>
                  <ChevronDown size={16} />
                </button>
                {open && (
                  <AccessForm space={space} members={members} changes={changes} close={() => toggle()} />
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function AccessForm({
  space,
  members,
  changes,
  close,
}: {
  space: Space
  members: MaintenanceData['members']
  changes: Changes
  close: () => void
}) {
  const [search, setSearch] = useState('')
  // All members includes future signups. An empty list is owner-only.
  const [selection, select] = useState<string[] | null>(space.visibleToAll ? null : space.memberIds)
  const ids = members.map((m) => m.id)
  const selected = new Set(selection ?? ids)
  const query = search.trim().toLowerCase()
  const matches = members.filter((m) => (m.name + ' ' + m.email).toLowerCase().includes(query))
  function toggleMember(id: string) {
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    select(selected.size === ids.length ? null : Array.from(selected))
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    const saved = await changes.save('projects/' + space.id + '/access', 'PUT', 'Project access saved', {
      visibleToAll: selection === null,
      memberIds: selection ?? [],
    })
    if (saved) close()
  }
  return (
    <form id="mt-access" onSubmit={save} aria-label={'Access to ' + space.name}>
      <div className="mt-lookup">
        <label className="mt-all">
          <input
            type="checkbox"
            disabled={changes.busy}
            checked={selection === null}
            ref={(el) => {
              if (el) el.indeterminate = selection !== null && selected.size > 0
            }}
            onChange={() => select(selection === null ? [] : null)}
          />
          All members
        </label>
        {members.length > 0 && (
          <label className="search-box">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search members"
              placeholder="Search name or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        )}
      </div>
      {matches.length ? (
        <div className="mt-members">
          {matches.map((member) => (
            <label key={member.id}>
              <input
                type="checkbox"
                disabled={changes.busy}
                checked={selected.has(member.id)}
                onChange={() => toggleMember(member.id)}
              />
              <Avatar member={member} size={28} />
              <span>
                {member.name}
                <small title={member.email}>{member.email}</small>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p>{members.length ? 'No members match your search.' : 'There are no active members yet.'}</p>
      )}
      {changes.error && (
        <p className="mt-error" role="alert">
          {changes.error}
        </p>
      )}
      <footer>
        <span aria-live="polite">
          {selection === null
            ? 'Includes current and future members'
            : selected.size
              ? selected.size + ' of ' + members.length + ' selected'
              : 'Only the Account Holder can see this project'}
        </span>
        <button type="button" className="secondary" disabled={changes.busy} onClick={close}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={changes.busy}>
          Save access
        </button>
      </footer>
    </form>
  )
}
