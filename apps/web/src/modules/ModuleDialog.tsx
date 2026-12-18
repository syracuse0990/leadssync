import { useState } from 'react'
import { FolderClosed, Link2, Trash2 } from 'lucide-react'
import type { Project, ProjectModule } from '../types'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { maxModules, moduleSlug } from './slugs'
import './module-dialog.css'

interface Props {
  project: Project
  module?: ProjectModule
  taskCount: number
  canDelete: boolean
  demo?: boolean
  onSave: (name: string) => Promise<void>
  onDelete: () => Promise<void>
  onClose: () => void
}

export function ModuleDialog({
  project,
  module,
  taskCount,
  canDelete,
  demo = false,
  onSave,
  onDelete,
  onClose,
}: Props) {
  const [name, setName] = useState(module?.name ?? '')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const trimmed = name.trim()
  const full = !module && project.modules.length >= maxModules
  const canSave = !busy && !full && trimmed !== '' && trimmed !== module?.name
  const deleteReason =
    project.modules.length <= 1
      ? 'Keep at least one module in this project.'
      : taskCount
        ? 'Move all tasks to another module before deleting this one.'
        : ''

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
    <Modal title={module ? 'Edit module' : 'New module'} onClose={close}>
      <form
        className="stack module-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSave) void perform(() => onSave(trimmed))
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
            onChange={(event) => {
              setError('')
              setName(event.target.value)
            }}
          />
        </label>
        <div className="module-path">
          <Link2 size={15} />
          <span>
            {demo ? '/demo/' : '/'}
            {project.slug}/<strong>{slug}</strong>/
          </span>
        </div>
        {full && <p role="alert">This project already has the maximum of {maxModules} modules.</p>}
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
