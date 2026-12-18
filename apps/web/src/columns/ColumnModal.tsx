import { useId, useState } from 'react'
import {
  AlignLeft,
  CalendarDays,
  Check,
  ChevronDown,
  Columns3,
  Hash,
  Link2,
  List,
  Mail,
  Plus,
  Sparkles,
  SquareCheck,
  Trash2,
} from 'lucide-react'
import type { CustomColumn } from '../types'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { parseChoices } from './validation'

type Kind = CustomColumn['type']
type Definition = Omit<CustomColumn, 'id'>

const types = [
  { type: 'text', label: 'Text', hint: 'Names & notes', icon: AlignLeft, example: 'Example value' },
  { type: 'number', label: 'Number', hint: 'Amounts & points', icon: Hash, example: '1,500' },
  { type: 'date', label: 'Date', hint: 'Dates & deadlines', icon: CalendarDays, example: 'Oct 15' },
  {
    type: 'dropdown',
    label: 'Dropdown',
    hint: 'A list of choices',
    icon: List,
    example: 'Choose an option',
  },
  { type: 'checkbox', label: 'Checkbox', hint: 'Yes or no', icon: SquareCheck, example: 'Checked' },
  { type: 'link', label: 'Link', hint: 'Websites & files', icon: Link2, example: 'example.com' },
  { type: 'email', label: 'Email', hint: 'Contact details', icon: Mail, example: 'hello@example.com' },
] as const

const suggestions: { name: string; type: Kind; options?: string[] }[] = [
  {
    name: 'Department',
    type: 'dropdown',
    options: ['Operations', 'Sales', 'Marketing', 'Design', 'Engineering', 'Finance', 'HR', 'Support'],
  },
  { name: 'Client name', type: 'text' },
  { name: 'Budget', type: 'number' },
  { name: 'Review date', type: 'date' },
  {
    name: 'Approval status',
    type: 'dropdown',
    options: ['Pending', 'In review', 'Approved', 'Changes requested'],
  },
  { name: 'Reference link', type: 'link' },
  { name: 'Contact email', type: 'email' },
  { name: 'Approved', type: 'checkbox' },
  { name: 'Story points', type: 'number' },
]

function Preview({ name, type, required, options }: Definition) {
  const { icon: Icon, example } = types.find((item) => item.type === type)!
  return (
    <section className="cc-preview" aria-label="Table preview">
      <div className="cc-caption">
        Table preview <small>Example values</small>
      </div>
      <div className="cc-table">
        <div>Task</div>
        <div>
          <Icon size={14} />
          <span>{name || 'Your column'}</span>
          {required && <b>*</b>}
        </div>
        <div>
          <i /> <span>Plan the next release</span>
        </div>
        <div>
          {type === 'checkbox' ? (
            <SquareCheck size={17} />
          ) : type === 'dropdown' ? (
            <>
              <span className="cc-chip">{options[0] ?? example}</span>
              <ChevronDown size={14} />
            </>
          ) : (
            <span className={type === 'email' || type === 'link' ? 'cc-sample-link' : ''}>
              {example}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

interface Props {
  column?: CustomColumn
  existingNames?: string[]
  onClose: () => void
  onSave: (column: Definition) => Promise<void>
  onDelete?: () => Promise<void>
}

export function ColumnModal({ column, onClose, onSave, onDelete, existingNames = [] }: Props) {
  const id = useId()
  const [name, setName] = useState(column?.name ?? '')
  const [type, setType] = useState<Kind>(column?.type ?? 'text')
  const [lines, setLines] = useState(column?.options.join('\n') ?? '')
  const [required, setRequired] = useState(column?.required ?? false)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const taken = new Set(existingNames.map((item) => item.trim().toLowerCase()))
  const key = name.trim().toLowerCase()
  const available = suggestions.filter((item) => {
    const candidate = item.name.toLowerCase()
    return !taken.has(candidate) && candidate.includes(key) && (candidate !== key || item.type !== type)
  })
  const options = type === 'dropdown' ? parseChoices(lines) : []
  const definition = { name: name.trim(), type, required, options }

  async function perform(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      onClose()
    } catch (reason) {
      setError(errorMessage(reason))
      setBusy(false)
    }
  }

  function save() {
    if (!key) return setError('Enter a column name.')
    if (taken.has(key)) return setError('A column with this name already exists.')
    if (type === 'dropdown') {
      if (!options.length) return setError('Enter at least one choice.')
      if (options.length > 50) return setError('Use up to 50 choices.')
      if (options.some((choice) => [...choice].length > 80))
        return setError('Keep each choice to 80 characters or fewer.')
    }
    void perform(() => onSave(definition))
  }

  function toggleDelete() {
    if (busy) return
    setError('')
    setDeleting(!deleting)
  }

  if (deleting && column && onDelete) {
    return (
      <Modal key="confirm" title="Delete column?" onClose={toggleDelete}>
        <div className="stack">
          <p>
            Deleting <strong>{column.name}</strong> also removes its values from every task in this
            project. This can’t be undone.
          </p>
          {error && (
            <div className="cc-error" role="alert">
              {error}
            </div>
          )}
          <footer>
            <button
              type="button"
              className="secondary"
              data-focus
              disabled={busy}
              onClick={toggleDelete}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary danger"
              disabled={busy}
              onClick={() => void perform(onDelete)}
            >
              {busy ? 'Deleting…' : 'Delete column'}
            </button>
          </footer>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      wide
      title={column ? 'Edit column' : 'Add a column'}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        className="cc-form"
        aria-busy={busy}
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <Columns3 className="cc-symbol" size={36} aria-hidden="true" />
        <p>
          {column
            ? 'Changes apply to all tasks in this project.'
            : 'Track the details that matter to your project.'}
        </p>
        <div className="cc-scroll" inert={busy}>
          <label className="cc-name">
            Column name
            <input
              data-focus
              required
              value={name}
              maxLength={80}
              autoComplete="off"
              placeholder="e.g. Budget, Client name, Review date"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {!column && available.length > 0 && (
            <div className="cc-suggestions">
              <span>
                <Sparkles size={13} /> Try a suggestion
              </span>
              {available.map((item) => (
                <button
                  type="button"
                  key={item.name}
                  aria-label={`Use ${item.name} suggestion`}
                  onClick={() => {
                    setName(item.name)
                    setType(item.type)
                    setLines(item.options?.join('\n') ?? '')
                    setError('')
                  }}
                >
                  {item.name}
                </button>
              ))}
            </div>
          )}
          <fieldset className="cc-types">
            <legend>Column type</legend>
            <div>
              {types.map(({ type: kind, icon: Icon, label, hint }) => (
                <label key={kind}>
                  <input
                    type="radio"
                    name="type"
                    aria-label={label}
                    value={kind}
                    checked={type === kind}
                    onChange={() => setType(kind)}
                  />
                  <Icon size={17} />
                  <span>
                    {label}
                    <small>{hint}</small>
                  </span>
                  {type === kind && <Check size={13} />}
                </label>
              ))}
            </div>
          </fieldset>
          {type === 'dropdown' && (
            <section className="cc-options">
              <label htmlFor={id} className="cc-caption">
                Dropdown options <small aria-hidden="true">{options.length} / 50</small>
              </label>
              <textarea
                id={id}
                aria-label="Dropdown options"
                aria-describedby={id + '-hint'}
                value={lines}
                onChange={(event) => setLines(event.target.value)}
                required
                rows={3}
                placeholder={'Pending\nIn review\nApproved'}
              />
              <small id={id + '-hint'}>
                One choice per line. Extra spaces and duplicates are removed automatically.
              </small>
              {options.length > 0 && (
                <div className="cc-choices">
                  {options.slice(0, 8).map((choice) => (
                    <span className="cc-chip" key={choice}>
                      {choice}
                    </span>
                  ))}
                  {options.length > 8 && <small>+{options.length - 8} more</small>}
                </div>
              )}
            </section>
          )}
          <label className="cc-required">
            <input
              type="checkbox"
              aria-label="Mark as required"
              checked={required}
              onChange={(event) => setRequired(event.target.checked)}
            />
            <span>
              Mark as required <small>Team members must fill this in when creating a task.</small>
            </span>
          </label>
          <Preview {...definition} />
        </div>
        {error && (
          <div role="alert" className="cc-error">
            {error}
          </div>
        )}
        <footer>
          {column && onDelete && (
            <button
              type="button"
              className="cc-delete"
              aria-label="Delete column"
              onClick={toggleDelete}
              disabled={busy}
            >
              <Trash2 size={16} />
              <span>Delete column</span>
            </button>
          )}
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {!column && <Plus />}
            {busy ? 'Saving…' : column ? 'Save changes' : 'Add column'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
