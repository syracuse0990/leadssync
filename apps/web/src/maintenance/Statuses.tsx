import { useState, type FormEvent } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleCheck,
  ListChecks,
  Pencil,
  Trash2,
} from 'lucide-react'
import { Modal } from '../ui'
import type { WorkflowStatus } from '../types'
import type { Changes } from './model'

const colors = [
  '#f87171',
  '#fb923c',
  '#fbbf24',
  '#facc15',
  '#a3e635',
  '#4ade80',
  '#34d399',
  '#2dd4bf',
  '#38bdf8',
  '#60a5fa',
  '#818cf8',
  '#a78bfa',
  '#c084fc',
  '#e879f9',
  '#f472b6',
  '#fb7185',
  '#94a3b8',
  '#64748b',
]

export type StatusAction = { type: 'add' } | { type: 'edit' | 'delete'; status: WorkflowStatus }

function Label({ name, color }: Pick<WorkflowStatus, 'name' | 'color'>) {
  return (
    <span className="mt-label" style={{ background: 'color-mix(in srgb, ' + color + ' 13%, white)' }}>
      <i style={{ backgroundColor: color }} />
      <span title={name}>{name}</span>
    </span>
  )
}

function State({ closed }: { closed: boolean }) {
  return (
    <span className="mt-state" data-closed={closed} title={closed ? 'Closes task' : 'Keeps task open'}>
      {closed ? <CircleCheck size={15} /> : <Circle size={14} />}
      <span>{closed ? 'Closed' : 'Open'}</span>
    </span>
  )
}

export function StatusList({
  statuses,
  changes,
  edit,
}: {
  statuses: WorkflowStatus[]
  changes: Changes
  edit: (action: StatusAction) => void
}) {
  function move(index: number, delta: number) {
    const ids = statuses.map((status) => status.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + delta, 0, id)
    void changes.save('default-statuses/reorder', 'POST', 'Status order saved', { ids })
  }
  return (
    <>
      <div className="mt-info">
        <p>
          New projects start with these statuses in this order. Existing projects keep their own
          statuses.
        </p>
        <span>{statuses.filter((s) => s.isClosed).length} closed</span>
      </div>
      {changes.error && (
        <p className="mt-error" role="alert">
          {changes.error}
        </p>
      )}
      {statuses.length ? (
        <div className="mt-box">
          <table className="mt-table" aria-label="Default statuses">
            <thead>
              <tr>
                <th className="mt-order">Order</th>
                <th>Status</th>
                <th className="mt-color">Color</th>
                <th className="mt-type">Type</th>
                <th className="mt-options">Actions</th>
              </tr>
            </thead>
            <tbody>
              {statuses.map((status, index) => (
                <tr key={status.id}>
                  <td className="mt-order">
                    <div>
                      <span>{index + 1}</span>
                      <button
                        className="icon-btn"
                        aria-label={'Move ' + status.name + ' up'}
                        title="Move up"
                        disabled={changes.busy || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ChevronUp size={16} />
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={'Move ' + status.name + ' down'}
                        title="Move down"
                        disabled={changes.busy || index === statuses.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ChevronDown size={16} />
                      </button>
                    </div>
                  </td>
                  <th scope="row">
                    <Label {...status} />
                  </th>
                  <td className="mt-color">{status.color.toUpperCase()}</td>
                  <td className="mt-type">
                    <State closed={status.isClosed} />
                  </td>
                  <td className="mt-options">
                    <button
                      className="icon-btn"
                      aria-label={'Edit ' + status.name}
                      title="Edit status"
                      disabled={changes.busy}
                      onClick={() => edit({ type: 'edit', status })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      className="icon-btn mt-remove"
                      aria-label={'Delete ' + status.name}
                      title="Delete status"
                      disabled={changes.busy}
                      onClick={() => edit({ type: 'delete', status })}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-box mt-empty">
          <ListChecks size={25} />
          <strong>No custom defaults</strong>
          <p>New projects use To do, In progress, In review, For QA and Done until you add a status.</p>
          <button className="secondary" onClick={() => edit({ type: 'add' })}>
            Create first status
          </button>
        </div>
      )}
    </>
  )
}

export function StatusDialog({
  action,
  changes,
  close,
}: {
  action: StatusAction
  changes: Changes
  close: () => void
}) {
  const original = action.type === 'add' ? undefined : action.status
  const [name, setName] = useState(original?.name ?? '')
  const [color, setColor] = useState(original?.color ?? '#34d399')
  const [isClosed, setClosed] = useState(original?.isClosed ?? false)
  const removing = action.type === 'delete'
  const title = removing ? 'Delete status' : original ? 'Edit status' : 'Add status'
  const path = original ? 'default-statuses/' + original.id : 'default-statuses'
  function dismiss() {
    if (!changes.busy) close()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const saved = removing
      ? await changes.save(path, 'DELETE', 'Status deleted')
      : await changes.save(
          path,
          original ? 'PUT' : 'POST',
          original ? 'Status updated' : 'Status added',
          {
            name: name.trim(),
            color,
            isClosed,
          },
        )
    if (saved) close()
  }
  return (
    <Modal title={title} onClose={dismiss}>
      <form className="mt-form" onSubmit={submit}>
        {removing ? (
          <p>
            Remove <strong>{name}</strong> from the defaults for new projects? Existing projects and
            tasks will keep this status.
          </p>
        ) : (
          <>
            <label className="mt-name">
              Status name
              <input
                data-focus
                required
                maxLength={255}
                placeholder="e.g. Ready for QA"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <fieldset>
              <legend>Color</legend>
              <div className="mt-palette">
                {colors.map((value) => (
                  <button
                    type="button"
                    key={value}
                    title={value}
                    aria-label={'Color ' + value}
                    aria-pressed={color === value}
                    style={{ backgroundColor: value }}
                    onClick={() => setColor(value)}
                  >
                    {color === value && <Check size={15} />}
                  </button>
                ))}
              </div>
              <label className="mt-custom">
                <input
                  aria-label="Custom color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
                Custom color <span>{color.toUpperCase()}</span>
              </label>
            </fieldset>
            <label className="mt-closed">
              <input type="checkbox" checked={isClosed} onChange={(e) => setClosed(e.target.checked)} />
              <span>
                Closes task<small>Tasks with this status count as completed.</small>
              </span>
            </label>
            <div className="mt-preview">
              <Label name={name.trim() || 'Status preview'} color={color} />
              <State closed={isClosed} />
            </div>
          </>
        )}
        {changes.error && (
          <p className="mt-error" role="alert">
            {changes.error}
          </p>
        )}
        <footer>
          <button
            className="secondary"
            type="button"
            data-focus={removing || undefined}
            disabled={changes.busy}
            onClick={dismiss}
          >
            Cancel
          </button>
          <button
            className={'primary' + (removing ? ' danger' : '')}
            disabled={!name.trim() || changes.busy}
          >
            {removing ? 'Delete status' : 'Save status'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
