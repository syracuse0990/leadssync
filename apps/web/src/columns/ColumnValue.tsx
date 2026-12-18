import { useId, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { ExternalLink, Mail } from 'lucide-react'
import type { CustomColumn } from '../types'
import { errorMessage } from '../workspace'
import { validateColumnValue } from './validation'

interface ValueProps {
  column: CustomColumn
  value: string
  disabled?: boolean
}

interface FieldProps extends ValueProps {
  onChange: (value: string) => void
  required?: boolean
}

interface ControlProps extends FieldProps {
  id: string
  label: string
  error?: string
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
}

function Control({
  id,
  label,
  column,
  value,
  disabled,
  required = column.required,
  onChange,
  error,
  onBlur,
  onKeyDown,
}: ControlProps) {
  const props = {
    id,
    disabled,
    'aria-label': label,
    'aria-required': required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? id + '-error' : undefined,
  }
  const { type } = column
  const issue = validateColumnValue(column, value, required)
  if (type === 'dropdown') {
    return (
      <select
        {...props}
        className="cc-input"
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="" disabled={required}>
          Choose…
        </option>
        {column.options.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    )
  }

  if (type === 'checkbox') {
    // An unanswered checkbox is distinct from an explicit No, even when required.
    return (
      <div className="cc-answer">
        <label>
          <input
            {...props}
            type="checkbox"
            checked={value === 'true'}
            ref={(input) => {
              if (input) {
                input.indeterminate = !value
                input.setCustomValidity(issue)
              }
            }}
            onChange={(event) => onChange(String(event.target.checked))}
          />
          {value ? (value === 'true' ? 'Yes' : 'No') : 'Unset'}
        </label>
        {!disabled && (!value || !required) && (
          <button
            type="button"
            aria-label={value ? `Clear ${label}` : `Set ${label} to No`}
            onClick={() => onChange(value ? '' : 'false')}
          >
            {value ? 'Clear' : 'Set No'}
          </button>
        )}
      </div>
    )
  }

  const link = type === 'link'
  const email = type === 'email'
  const target = value.trim()
  return (
    <div className="cc-value">
      <input
        {...props}
        className="cc-input"
        type={link ? 'url' : type}
        value={value}
        required={required}
        autoComplete="off"
        min={type === 'date' ? '0001-01-01' : undefined}
        max={type === 'date' ? '9999-12-31' : undefined}
        step={type === 'number' ? 'any' : undefined}
        placeholder={link ? 'https://…' : email ? 'name@example.com' : '—'}
        ref={(input) => input?.setCustomValidity(issue)}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {(link || email) && target && !issue && (
        <a
          href={link ? target : 'mailto:' + encodeURIComponent(target).replace('%40', '@')}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={link ? `Open ${label}` : `Email ${target}`}
        >
          {link ? <ExternalLink size={14} /> : <Mail size={14} />}
        </a>
      )}
    </div>
  )
}

export function ColumnField(props: FieldProps) {
  const id = useId()
  const { name } = props.column
  const required = props.required ?? props.column.required
  return (
    <div className="cc-field">
      <label htmlFor={id}>
        {name}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <Control {...props} label={name} id={id} />
    </div>
  )
}

interface CellProps extends ValueProps {
  taskTitle: string
  onSave: (value: string) => Promise<void>
}

export function ColumnCell({ column, value, onSave, disabled, taskTitle }: CellProps) {
  const id = useId()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const immediate = column.type === 'dropdown' || column.type === 'checkbox'

  function reset() {
    setDraft(undefined)
    setError('')
  }

  async function commit(raw: string) {
    const next = raw.trim()
    if (next === value) return reset()
    const issue = validateColumnValue(column, next)
    if (issue) return setError(issue)
    setSaving(true)
    try {
      await onSave(next)
      reset()
    } catch (reason) {
      if (immediate) setDraft(undefined)
      setError(errorMessage(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cc-cell" aria-busy={saving}>
      <Control
        id={id}
        column={column}
        label={`${column.name} for ${taskTitle}`}
        value={draft ?? value}
        disabled={disabled || saving}
        error={error}
        onChange={(next) => {
          setError('')
          setDraft(next)
          if (immediate) void commit(next)
        }}
        onBlur={(event) => {
          if (event.target.validity.badInput) return setError(event.target.validationMessage)
          if (draft !== undefined && !saving) void commit(draft)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            reset()
          }
        }}
      />
      {error && (
        <div className="cc-error" id={id + '-error'} role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
