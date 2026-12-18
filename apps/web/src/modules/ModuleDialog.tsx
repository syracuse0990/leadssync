import { useRef, useState } from 'react'
import { FolderClosed, Link2, Trash2, Columns3, Workflow } from 'lucide-react'
import type { Member, ModuleSettings, Project, ProjectModule } from '../types'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { capitalizeModuleName } from './names'
import { maxModules, moduleSlug } from './slugs'
import './module-dialog.css'

interface Props {
  project: Project
  members: Member[]
  module?: ProjectModule
  taskCount: number
  canDelete: boolean
  demo?: boolean
  onSave: (name: string, settings: ModuleSettings) => Promise<void>
  onDelete: () => Promise<void>
  onClose: () => void
}

export function ModuleDialog({
  project,
  members,
  module,
  taskCount,
  canDelete,
  demo = false,
  onSave,
  onDelete,
  onClose,
}: Props) {
  const [name, setName] = useState(() => capitalizeModuleName(module?.name ?? ''))
  const [settings, setSettings] = useState<ModuleSettings>(() => ({
    description: module?.description ?? '',
    methodology: module?.methodology ?? 'default',
    analystId: module?.analystId ?? null,
    developerId: module?.developerId ?? null,
    qaId: module?.qaId ?? null,
  }))
  const composing = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const trimmed = capitalizeModuleName(name.trim())
  const tooLong = [...trimmed].length > 80
  const full = !module && project.modules.length >= maxModules
  const canSave = !busy && !full && !tooLong && trimmed !== ''
  const deleteReason =
    project.modules.length <= 1
      ? 'Keep at least one module in this project.'
      : taskCount
        ? 'Move all tasks to another module before deleting this one.'
        : ''

  function changeName(input: HTMLInputElement) {
    const raw = input.value
    const next = composing.current ? raw : capitalizeModuleName(raw)
    if (next !== raw) {
      // Preserve edits in the middle, including when one letter grows (ß to SS).
      const { selectionStart, selectionEnd, selectionDirection } = input
      const offset = (at: number | null) =>
        at === null ? null : capitalizeModuleName(raw.slice(0, at)).length
      input.value = next
      input.setSelectionRange(offset(selectionStart), offset(selectionEnd), selectionDirection ?? 'none')
    }
    setError('')
    setName(next)
  }

  function close() {
    if (!busy) onClose()
  }
  async function perform(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }
  const message = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  if (confirming && module && canDelete && !deleteReason)
    return (
      <Modal key="confirm" title="Delete module?" onClose={close}>
        <div className="stack">
          <p>
            This will permanently remove <strong>{module.name}</strong> from{' '}
            <strong>{project.name}</strong>. Its link will stop working.
          </p>
          {message}
          <footer>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              data-focus
              onClick={() => {
                setError('')
                setConfirming(false)
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary danger"
              disabled={busy}
              onClick={() => void perform(onDelete)}
            >
              {busy ? 'Deleting…' : 'Delete module'}
            </button>
          </footer>
        </div>
      </Modal>
    )

  const slug = trimmed ? moduleSlug(project, trimmed, module) : 'module-name'
  return (
    <Modal title={module ? 'Module settings' : 'New module'} onClose={close} wide>
      <form
        className="stack module-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSave && !composing.current)
            void perform(() =>
              onSave(trimmed, { ...settings, description: settings.description.trim() }),
            )
        }}
      >
        <div className="module-project">
          <FolderClosed size={16} color={project.color} />
          <span>{project.name}</span>
          {module && (
            <small>
              {taskCount} {taskCount === 1 ? 'task' : 'tasks'}
            </small>
          )}
        </div>
        <label>
          Module name
          <input
            data-focus
            required
            maxLength={80}
            value={name}
            disabled={busy || full}
            placeholder="e.g. Login page"
            autoComplete="off"
            onCompositionStart={() => {
              composing.current = true
            }}
            onCompositionEnd={(event) => {
              composing.current = false
              changeName(event.currentTarget)
            }}
            onChange={(event) => changeName(event.currentTarget)}
          />
        </label>
        <div className="module-path">
          <Link2 size={15} />
          <span>
            {demo ? '/demo/' : '/'}
            {project.slug}/<strong>{slug}</strong>/
          </span>
        </div>
        <label>
          Description
          <textarea
            rows={2}
            maxLength={1000}
            placeholder="What is this module for?"
            value={settings.description}
            onChange={(e) => setSettings({ ...settings, description: e.target.value })}
          />
        </label>
        <fieldset className="module-method">
          <legend>Methodology</legend>
          <div>
            <button
              type="button"
              aria-pressed={settings.methodology === 'default'}
              aria-label="Default methodology"
              onClick={() => setSettings({ ...settings, methodology: 'default' })}
            >
              <Columns3 size={17} /> Default
              <small>Manage tasks using the project’s enabled views.</small>
            </button>
            <button
              type="button"
              aria-pressed={settings.methodology === 'dex'}
              aria-label="Dex methodology"
              onClick={() => setSettings({ ...settings, methodology: 'dex' })}
            >
              <Workflow size={17} /> Dex
              <small>Requirements, UI sign-off, QA, releases and user journey.</small>
            </button>
          </div>
        </fieldset>
        {settings.methodology === 'dex' && (
          <div className="module-leads">
            {(
              [
                ['analystId', 'Business analyst'],
                ['developerId', 'Developer'],
                ['qaId', 'QA lead'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <select
                  value={settings[key] ?? ''}
                  onChange={(e) => setSettings({ ...settings, [key]: e.target.value || null })}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <small>
              Assigned developers submit work for testing. QA leads can accept it or return it for
              changes. An Account Holder can cover either role.
            </small>
          </div>
        )}
        {module?.methodology === 'dex' && settings.methodology === 'default' && (
          <small role="status">
            Switching to Default revokes the public review link. Tasks and Dex history are kept.
          </small>
        )}
        {full && <p role="alert">This project already has the maximum of {maxModules} modules.</p>}
        {tooLong && <p role="alert">Use up to 80 characters for the module name.</p>}
        {module && canDelete && deleteReason && <small>{deleteReason}</small>}
        {message}
        <footer>
          {module && canDelete && (
            <button
              type="button"
              className="icon-btn error"
              aria-label="Delete module"
              title={deleteReason || 'Delete module'}
              disabled={busy || !!deleteReason}
              onClick={() => {
                setError('')
                setConfirming(true)
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!canSave}>
            {busy ? 'Saving…' : module ? 'Save changes' : 'Create module'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
