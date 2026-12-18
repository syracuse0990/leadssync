import { useState, type FormEvent } from 'react'
import { CalendarDays, Check, Pencil, Trash2, X } from 'lucide-react'
import { parseValues, type AppSpec, type Field, type Values } from './spec'

export function Heading({ spec }: { spec: AppSpec }) {
  return (
    <div className="mr-heading">
      <h2>{spec.title}</h2>
      {spec.subtitle && <p>{spec.subtitle}</p>}
    </div>
  )
}

export function Inputs({
  spec,
  values,
  change,
}: {
  spec: AppSpec
  values: Values
  change: (v: Values) => void
}) {
  return (
    <div className="mr-inputs">
      {spec.fields.map((f) => {
        const value = values[f.id] || ''
        const set = (input: string) => change({ ...values, [f.id]: input })
        const required = f.required
        const label = (
          <span>
            {f.label}
            {required && (
              <span aria-hidden="true" className="mr-required">
                {' '}
                *
              </span>
            )}
          </span>
        )
        if (f.type === 'checkbox')
          return (
            <label className="mr-check" key={f.id}>
              <input
                type="checkbox"
                required={required}
                checked={value === 'true'}
                onChange={(e) => set(String(e.target.checked))}
              />
              {label}
            </label>
          )
        return (
          <label className="mr-field" key={f.id}>
            {label}
            {f.type === 'select' ? (
              <select
                aria-label={f.label}
                required={required}
                value={value}
                onChange={(e) => set(e.target.value)}
              >
                <option value="">Select an option</option>
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : f.type === 'text' && spec.kind === 'form' ? (
              <textarea
                aria-label={f.label}
                rows={2}
                required={required}
                value={value}
                maxLength={160}
                onChange={(e) => set(e.target.value)}
              />
            ) : (
              <input
                aria-label={f.label}
                type={f.type}
                required={required}
                value={value}
                step={f.type === 'number' ? 'any' : undefined}
                maxLength={160}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </label>
        )
      })}
    </div>
  )
}

export function Entry({
  spec,
  initial,
  editing,
  submit,
  cancel,
  remove,
}: {
  spec: AppSpec
  initial: Values
  editing: boolean
  submit: (values: Values) => void
  cancel?: () => void
  remove?: () => void
}) {
  const [values, set] = useState(initial)
  const [error, report] = useState('')
  const [removing, confirm] = useState(false)
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    e.stopPropagation()
    try {
      const record = parseValues(spec.fields, values, true)
      if (!Object.values(record).some(Boolean)) throw Error('Fill out at least one field.')
      submit(record)
    } catch (err) {
      report(err instanceof Error ? err.message : 'Check the fields.')
    }
  }
  return (
    <form autoComplete="off" onSubmit={send} className="mr-entry">
      {cancel && (
        <div className="mr-row">
          <b>{!editing ? spec.action : spec.kind === 'form' ? 'Edit response' : 'Edit record'}</b>
          <button type="button" className="mr-icon" aria-label="Close editor" onClick={cancel}>
            <X size={17} />
          </button>
        </div>
      )}
      <Inputs
        spec={spec}
        values={values}
        change={(v) => {
          set(v)
          report('')
          confirm(false)
        }}
      />
      {spec.fields.some((f) => f.required) && <small>* Required</small>}
      {error && (
        <p role="alert" className="mr-error">
          {error}
        </p>
      )}
      {removing ? (
        <div className="mr-actions">
          <strong>Delete this {spec.kind === 'form' ? 'response' : 'record'}?</strong>
          <button className="mr-plain" type="button" onClick={() => confirm(false)}>
            Keep
          </button>
          <button className="mr-main mr-danger" type="button" onClick={remove}>
            Confirm delete
          </button>
        </div>
      ) : (
        <div className="mr-actions">
          {remove && (
            <button className="mr-plain mr-remove" type="button" onClick={() => confirm(true)}>
              <Trash2 size={14} />
              Delete
            </button>
          )}
          {cancel && (
            <button className="mr-plain" type="button" onClick={cancel}>
              Cancel
            </button>
          )}
          <button className="mr-main" type="submit">
            <Check size={16} />
            {editing ? 'Save changes' : spec.kind === 'form' ? spec.action : 'Save record'}
          </button>
        </div>
      )}
    </form>
  )
}

const dateFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
export function display(f: Field, value: string) {
  if (!value) return '—'
  if (f.type === 'checkbox') return value === 'true' ? 'Yes' : 'No'
  if (f.type === 'date') return dateFormat.format(new Date(value + 'T00:00:00Z'))
  return value
}

export function EntrySummary({
  label,
  fields,
  values,
  edit,
}: {
  label: string
  fields: Field[]
  values: Values
  edit: () => void
}) {
  return (
    <button type="button" className="mr-summary" aria-label={'Edit ' + label} onClick={edit}>
      <span className="mr-row">
        <b>{label}</b>
        <Pencil size={13} />
      </span>
      {fields
        .filter((f) => values[f.id])
        .map((f) => (
          <span key={f.id} className="mr-attribute">
            {f.type === 'date' ? <CalendarDays size={13} /> : <span>{f.label}</span>}
            <strong title={f.label}>{display(f, values[f.id])}</strong>
          </span>
        ))}
    </button>
  )
}
