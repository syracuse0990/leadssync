import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { Modal } from '../ui'
import { dayLabel, monthLabel } from './calendar'
import { barPaint, toHex, toHsl } from './colors'
import type { Holiday } from './model'

interface Options {
  busy: boolean
  error: string
  onClose: () => void
}
export interface Confirmation {
  title: string
  message: string
  action: string
  danger: boolean
  run: () => void
}

export function ConfirmAction({
  confirmation,
  busy,
  error,
  onClose,
}: Options & { confirmation: Confirmation }) {
  return (
    <Modal title={confirmation.title} onClose={onClose}>
      <div className="stack">
        <p>{confirmation.message}</p>
        {error && (
          <p className="at-error" role="alert">
            {error}
          </p>
        )}
        <div className="at-footer">
          <button data-focus className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            className={'primary' + (confirmation.danger ? ' danger' : '')}
            onClick={confirmation.run}
            disabled={busy}
          >
            {confirmation.action}
          </button>
        </div>
      </div>
    </Modal>
  )
}

interface HolidayProps extends Options {
  date: string
  holidays: Holiday[]
  onSave: (holiday: Omit<Holiday, 'id'>) => void
  onRemove: (holiday: Holiday) => void
}
export function Holidays({ date, holidays, onSave, onRemove, busy, error, onClose }: HolidayProps) {
  const [day, select] = useState(date)
  const [type, setType] = useState<'local' | 'special'>('local')
  const [name, rename] = useState('')
  const custom = holidays.find((h) => h.date === day && h.id)
  return (
    <Modal title="Holidays" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && name.trim()) onSave({ date: day, name: name.trim(), type })
        }}
      >
        <strong>{monthLabel(date.slice(0, 7))}</strong>
        <div className="at-holidays">
          {!holidays.length && <p>No holidays this month.</p>}
          {holidays.map((h) => (
            <div key={h.id || h.date}>
              <div>
                <b>{h.name}</b>
                <small>
                  {dayLabel(h.date)} · {h.type}
                </small>
              </div>
              {h.id && (
                <button
                  className="icon-btn"
                  type="button"
                  disabled={busy}
                  aria-label={'Remove ' + h.name}
                  title={'Remove ' + h.name}
                  onClick={() => onRemove(h)}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="at-pair">
          <label>
            Date
            <input
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={day}
              required
              onChange={(e) => select(e.target.value)}
            />
          </label>
          <label>
            Type
            <select
              value={type}
              onChange={(e) => setType(e.target.value === 'special' ? 'special' : 'local')}
            >
              <option value="local">Local</option>
              <option value="special">Special</option>
            </select>
          </label>
        </div>
        <label>
          Holiday name
          <input
            data-focus
            placeholder="e.g. City founding day"
            value={name}
            required
            maxLength={120}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {custom && <p>Saving will replace “{custom.name}” on this date.</p>}
        {error && (
          <p role="alert" className="at-error">
            {error}
          </p>
        )}
        <div className="at-footer">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Close
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            Save holiday
          </button>
        </div>
      </form>
    </Modal>
  )
}

const presets = [
  '#008540',
  '#0f766e',
  '#0284c7',
  '#2563eb',
  '#4f46e5',
  '#7c3aed',
  '#c026d3',
  '#db2777',
  '#e11d48',
  '#ea580c',
  '#ca8a04',
  '#475569',
]

export function ColorPicker({
  initial,
  onSave,
  busy,
  error,
  onClose,
}: Options & { initial: string; onSave: (value: string) => void }) {
  const [hsl, change] = useState(() => toHsl(initial))
  const color = toHex(hsl)
  function choose(el: HTMLElement, x: number, y: number) {
    const rect = el.getBoundingClientRect()
    const degrees =
      (Math.atan2(y - rect.y - rect.height / 2, x - rect.x - rect.width / 2) * 180) / Math.PI
    change({ ...hsl, h: (degrees + 450) % 360, s: 88 })
  }
  return (
    <Modal title="Schedule color" onClose={onClose}>
      <div className="at-palette">
        <div className="at-adjust">
          <div
            className="at-wheel"
            aria-hidden="true"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              choose(e.currentTarget, e.clientX, e.clientY)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                choose(e.currentTarget, e.clientX, e.clientY)
            }}
          >
            <i style={{ background: color }} />
            <span style={{ transform: 'rotate(' + hsl.h + 'deg)' }} />
          </div>
          <div>
            {(
              [
                ['h', 'Hue', 0, 360],
                ['l', 'Lightness', 14, 80],
                ['s', 'Saturation', 20, 100],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key}>
                {label}
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={Math.round(hsl[key])}
                  onChange={(e) => change({ ...hsl, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
        </div>
        <div className="at-swatches">
          {presets.map((value) => (
            <button
              key={value}
              aria-label={'Use ' + value}
              title={value}
              style={barPaint('office', value)}
              onClick={() => change(toHsl(value))}
            >
              {value === color && <Check size={15} />}
            </button>
          ))}
        </div>
        <label className="at-custom">
          <input
            type="color"
            value={color}
            onChange={(e) => change(toHsl(e.target.value))}
            aria-label="Custom color"
          />
          {color.toUpperCase()}
        </label>
        <div className="at-pair">
          <span style={barPaint('office', color)}>On-site</span>
          <span style={barPaint('remote', color)}>Remote</span>
        </div>
        {error && (
          <p role="alert" className="at-error">
            {error}
          </p>
        )}
        <div className="at-footer">
          <button className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" onClick={() => onSave(color)} disabled={busy}>
            Save color
          </button>
        </div>
      </div>
    </Modal>
  )
}
