import { useState, type FormEvent } from 'react'
import { LogoUpload } from '../account/Branding'
import { errorMessage, type WorkspaceStore } from '../workspace'

export function WorkspaceProfile({ store }: { store: WorkspaceStore }) {
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { name } = store.data.workspace
  const value = draft ?? name
  const changed = Boolean(value.trim()) && value.trim() !== name

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !changed) return
    setError('')
    setBusy(true)
    try {
      await store.rename(value.trim())
      setDraft(undefined)
      store.notify('Workspace name updated')
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="mt-info">Manage the name and logo your team sees.</p>
      <div className="mt-box mt-profile">
        <form onSubmit={save}>
          <label htmlFor="workspace-name">Workspace name</label>
          <div className="mt-profile-name">
            <input
              id="workspace-name"
              required
              maxLength={80}
              disabled={busy}
              value={value}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button className="primary" disabled={!changed || busy}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
            {error && (
              <p className="mt-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </form>
        <section aria-labelledby="mt-logo-title">
          <h2 id="mt-logo-title">Workspace logo</h2>
          <LogoUpload store={store} />
        </section>
      </div>
    </>
  )
}
