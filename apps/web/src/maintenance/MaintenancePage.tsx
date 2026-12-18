import { useState } from 'react'
import { Building2, FolderLock, ListChecks, Plus } from 'lucide-react'
import { useDirectory } from '../admin/accounts'
import { request } from '../api'
import { errorMessage, type WorkspaceStore } from '../workspace'
import { StatusDialog, type StatusAction, StatusList } from './Statuses'
import { Spaces } from './Spaces'
import { WorkspaceProfile } from './WorkspaceProfile'
import type { Changes, MaintenanceData } from './model'
import './maintenance.css'

const tabs = [
  { id: 'statuses', label: 'Default statuses', Icon: ListChecks },
  { id: 'projects', label: 'Manage spaces', Icon: FolderLock },
  { id: 'workspace', label: 'Workspace', Icon: Building2 },
] as const
type Tab = (typeof tabs)[number]['id']

export default function MaintenancePage({ store }: { store: WorkspaceStore }) {
  const { data, refresh, error, loading } = useDirectory<MaintenanceData>('maintenance')
  const [tab, setTab] = useState<Tab>('statuses')
  const [dialog, open] = useState<StatusAction>()
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState('')
  const changes: Changes = {
    busy: saving || loading,
    error: issue,
    clear: () => setIssue(''),
    async save(path, method, message, body) {
      if (saving || loading) return false
      setIssue('')
      setSaving(true)
      try {
        await request(path, method, body)
        await refresh()
        store.notify(message)
        return true
      } catch (reason) {
        setIssue(errorMessage(reason))
        return false
      } finally {
        setSaving(false)
      }
    },
  }

  function select(next: Tab) {
    if (tab === next || saving) return
    changes.clear()
    setTab(next)
    // Membership may have changed while the owner was editing the template.
    if (next === 'projects') void refresh()
  }
  function edit(action?: StatusAction) {
    if (saving && action) return
    changes.clear()
    open(action)
  }
  return (
    <section className="mt-page" aria-labelledby="maintenance-title">
      <header className="mt-heading">
        <h1 id="maintenance-title">Maintenance</h1>
        {tab === 'statuses' && data && (
          <button className="primary" disabled={changes.busy} onClick={() => edit({ type: 'add' })}>
            <Plus /> Add status
          </button>
        )}
      </header>
      <div role="tablist" aria-label="Maintenance" className="mt-tabs">
        {tabs.map(({ id, label, Icon }, index) => (
          <button
            key={id}
            id={'mt-' + id}
            role="tab"
            aria-selected={tab === id}
            aria-controls="mt-panel"
            tabIndex={tab === id ? 0 : -1}
            disabled={saving}
            onClick={() => select(id)}
            onKeyDown={(event) => {
              const targets: Partial<Record<string, number>> = {
                Home: 0,
                End: tabs.length - 1,
                ArrowRight: (index + 1) % tabs.length,
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
              }
              const next = targets[event.key]
              if (typeof next !== 'number') return
              event.preventDefault()
              select(tabs[next].id)
              document.getElementById('mt-' + tabs[next].id)?.focus()
            }}
          >
            <Icon size={17} /> {label}
            {data && id !== 'workspace' && <span aria-hidden="true">{data[id].length}</span>}
          </button>
        ))}
      </div>
      <div
        id="mt-panel"
        role="tabpanel"
        aria-labelledby={'mt-' + tab}
        aria-busy={tab !== 'workspace' && changes.busy}
      >
        {tab === 'workspace' ? (
          <WorkspaceProfile store={store} />
        ) : error ? (
          <div className="mt-error" role="alert">
            {error}{' '}
            <button className="text-link" onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        ) : !data ? (
          <p className="mt-info" role="status">
            Opening Maintenance…
          </p>
        ) : tab === 'statuses' ? (
          <StatusList
            statuses={data.statuses}
            changes={dialog ? { ...changes, error: '' } : changes}
            edit={edit}
          />
        ) : (
          <Spaces data={data} changes={changes} />
        )}
      </div>
      {dialog && <StatusDialog action={dialog} close={() => edit()} changes={changes} />}
    </section>
  )
}
