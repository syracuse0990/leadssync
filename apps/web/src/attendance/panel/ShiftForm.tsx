import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { runLength } from '../calendar'
import {
  fmtTime,
  typeMeta,
  type Entry,
  type PanelProps,
  type ShiftInput,
  type ShiftType,
} from '../model'
import { dateRange } from './stats'

const presets = [
  { label: '8–5', startTime: '08:00', endTime: '17:00' },
  { label: '9–6', startTime: '09:00', endTime: '18:00' },
  { label: 'Half day', startTime: '08:00', endTime: '12:00' },
]

export function ShiftForm({
  entry,
  selectedDate,
  currentUserId,
  data,
  canManage,
  busy,
  error,
  onEdit,
  onSave,
  onRemove,
}: PanelProps & { entry?: Entry }) {
  const members = data.members.filter((person) => !person.suspended)
  const self = members.find((person) => person.id === currentUserId)
  const originalDays = entry ? runLength(entry) : 1
  const [wholeRun, setWholeRun] = useState(originalDays > 1)
  const singleDay = originalDays > 1 && !wholeRun
  const [form, setForm] = useState<ShiftInput>({
    userId: entry?.userId ?? self?.id ?? (canManage ? members[0]?.id : currentUserId) ?? '',
    date: entry?.runStart ?? selectedDate,
    endDate: entry?.runEnd ?? selectedDate,
    startTime: entry?.startTime ?? '09:00',
    endTime: entry?.endTime ?? '18:00',
    type: entry?.type ?? 'office',
    note: entry?.note ?? '',
    skipWeekends: false,
  })
  const update = (changes: Partial<ShiftInput>) => setForm({ ...form, ...changes })

  // A calendar click during creation changes the dates while keeping the draft.
  const [lastSelection, setLastSelection] = useState(selectedDate)
  if (!entry && lastSelection !== selectedDate) {
    setLastSelection(selectedDate)
    update({ date: selectedDate, endDate: selectedDate })
  }

  const endDate = form.endDate || form.date
  const { days, error: dateError } = dateRange(form.date, endDate, form.skipWeekends)
  const timeError = form.startTime && form.endTime && form.startTime >= form.endTime
  const target = members.find((member) => member.id === form.userId)
  const saveRun = wholeRun || (!!entry && days > 1)
  const cancel = () => onEdit(null)
  return (
    <form
      className="atp-section atp-form"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && target && days && !dateError && !timeError && form.note.trim()) {
          onSave({ ...form, endDate, note: form.note.trim() }, saveRun)
        }
      }}
    >
      <div className="atp-row">
        <div>
          <h2>
            {entry ? (wholeRun ? 'Edit ' + originalDays + '-day run' : 'Edit shift') : 'Plot a shift'}
          </h2>
          {entry && <p>{target?.name}</p>}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close shift form"
          onClick={cancel}
          disabled={busy}
        >
          <X size={17} />
        </button>
      </div>
      {entry && originalDays > 1 && (
        <div className="atp-options" role="group" aria-label="Apply changes to">
          <button
            type="button"
            aria-pressed={wholeRun}
            onClick={() => {
              if (wholeRun) return
              setWholeRun(true)
              update({ date: entry.runStart, endDate: entry.runEnd })
            }}
          >
            All {originalDays} days
          </button>
          <button
            type="button"
            aria-pressed={!wholeRun}
            onClick={() => {
              if (!wholeRun) return
              setWholeRun(false)
              update({ date: entry.date, endDate: entry.date })
            }}
          >
            This day only
          </button>
        </div>
      )}
      {canManage && !entry && (
        <label>
          Member
          <select required value={form.userId} onChange={(e) => update({ userId: e.target.value })}>
            {members.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
                {person.id === currentUserId && ' (you)'}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        <div className="atp-row">
          <label>
            {singleDay ? 'Date' : 'From'}
            <input
              type="date"
              required
              min="2000-01-01"
              max="2100-12-31"
              value={form.date}
              onChange={(e) => {
                const date = e.target.value
                update({ date, endDate: singleDay || form.endDate < date ? date : form.endDate })
              }}
            />
          </label>
          {!singleDay && (
            <label>
              To
              <input
                type="date"
                required={wholeRun}
                min={form.date || '2000-01-01'}
                max="2100-12-31"
                value={form.endDate}
                onChange={(e) => update({ endDate: e.target.value })}
              />
            </label>
          )}
        </div>
        {!singleDay && (
          <div className="atp-row atp-range">
            <p aria-live="polite">
              {entry ? 'Run length' : 'Plots'} {days} {days === 1 ? 'day' : 'days'}
            </p>
            {!entry && (
              <label>
                <input
                  type="checkbox"
                  checked={form.skipWeekends}
                  onChange={(e) => update({ skipWeekends: e.target.checked })}
                />
                Skip weekends
              </label>
            )}
          </div>
        )}
        {wholeRun && (
          <p className="atp-warning">Saving replaces all {originalDays} days with this schedule.</p>
        )}
        {dateError && (
          <p className="atp-error" role="alert">
            {dateError}
          </p>
        )}
      </div>
      {!entry && (
        <div className="atp-options" role="group" aria-label="Time presets">
          {presets.map(({ label, startTime, endTime }) => (
            <button
              type="button"
              key={label}
              title={fmtTime(startTime) + ' – ' + fmtTime(endTime)}
              aria-pressed={form.startTime === startTime && form.endTime === endTime}
              onClick={() =>
                update({ startTime, endTime, type: label === 'Half day' ? 'half_day' : form.type })
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div>
        <div className="atp-row">
          <label>
            Start
            <input
              type="time"
              required
              value={form.startTime}
              onChange={(e) => update({ startTime: e.target.value })}
            />
          </label>
          <label>
            End
            <input
              type="time"
              required
              value={form.endTime}
              onChange={(e) => update({ endTime: e.target.value })}
            />
          </label>
        </div>
        {timeError && (
          <p className="atp-error" role="alert">
            End time must be later than start time.
          </p>
        )}
      </div>
      <div>
        Type
        <div className="atp-options atp-types" role="group" aria-label="Shift type">
          {(Object.keys(typeMeta) as ShiftType[]).map((type) => (
            <button
              type="button"
              key={type}
              aria-pressed={form.type === type}
              onClick={() => update({ type })}
            >
              <i style={{ background: typeMeta[type].color }} /> {typeMeta[type].label}
            </button>
          ))}
        </div>
      </div>
      <label>
        <span>
          Note <b aria-hidden="true">*</b>
        </span>
        <input
          type="text"
          required
          maxLength={255}
          pattern=".*\S.*"
          title="Enter a note"
          placeholder="e.g. On-site support, client visit"
          value={form.note}
          onChange={(e) => update({ note: e.target.value })}
        />
      </label>
      {!target && (
        <p className="atp-error" role="alert">
          Choose an active workspace member.
        </p>
      )}
      {error && (
        <p className="atp-error" role="alert">
          {error}
        </p>
      )}
      <div className="atp-row">
        <button
          type="submit"
          className="primary"
          disabled={busy || !target || !!dateError || !!timeError}
        >
          {busy ? 'Saving…' : entry ? 'Save changes' : 'Plot shift'}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        {entry && (
          <button
            type="button"
            className="icon-btn atp-delete"
            disabled={busy}
            aria-label={wholeRun ? 'Delete all ' + originalDays + ' days' : 'Delete this shift'}
            title={wholeRun ? 'Delete all ' + originalDays + ' days' : 'Delete this shift'}
            onClick={() => onRemove(entry, wholeRun)}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    </form>
  )
}
