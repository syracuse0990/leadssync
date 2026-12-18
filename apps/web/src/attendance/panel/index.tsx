import { useId } from 'react'
import { CalendarDays, CalendarPlus, ChartPie, PencilLine, Plus, Star, Trash2 } from 'lucide-react'
import { Avatar } from '../../shared'
import { Popover } from '../../ui'
import { shortDay } from '../../views/dates'
import { monthLabel, runLength } from '../calendar'
import {
  fmtDuration,
  fmtTime,
  minutes,
  typeMeta,
  type Entry,
  type PanelProps,
  type PanelTab,
} from '../model'
import { monthStats } from './stats'
import { ShiftForm } from './ShiftForm'
import { Summary, Totals } from './Summary'
import './panel.css'

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })

type ShiftActions = Pick<PanelProps, 'busy' | 'onEdit' | 'onRemove'> & {
  entry: Entry
  canEdit: boolean
  length: number
}

function Actions({ entry, canEdit, length, busy, onEdit, onRemove }: ShiftActions) {
  return (
    <div className="atp-actions">
      {canEdit && (
        <button
          type="button"
          className="icon-btn"
          title="Edit shift"
          aria-label="Edit shift"
          disabled={busy}
          onClick={() => onEdit(entry)}
        >
          <PencilLine size={15} />
        </button>
      )}
      {length > 1 ? (
        <Popover label="Delete shift" className="icon-btn atp-delete" trigger={<Trash2 size={15} />}>
          {(close) =>
            [false, true].map((wholeRun) => (
              <button
                type="button"
                key={String(wholeRun)}
                disabled={busy}
                onClick={() => {
                  close()
                  onRemove(entry, wholeRun)
                }}
              >
                {wholeRun ? 'Delete all ' + length + ' days' : 'Delete this day only'}
              </button>
            ))
          }
        </Popover>
      ) : (
        <button
          type="button"
          className="icon-btn atp-delete"
          title="Delete shift"
          aria-label="Delete shift"
          disabled={busy}
          onClick={() => onRemove(entry, false)}
        >
          <Trash2 size={15} />
        </button>
      )}
    </div>
  )
}

function SelectedDay({
  data,
  selectedDate,
  month,
  currentUserId,
  canManage,
  busy,
  editor,
  onEdit,
  onRemove,
}: PanelProps) {
  const entries = data.entries
    .filter((e) => e.date === selectedDate)
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
  const holidays = data.holidays.filter((day) => day.date === selectedDate)
  const total = entries.reduce((sum, entry) => sum + minutes(entry), 0)
  const canPlot =
    !editor &&
    !data.lock &&
    selectedDate.startsWith(month) &&
    data.members.some((person) => !person.suspended && (canManage || person.id === currentUserId))
  if (editor && !data.lock && !entries.length && !holidays.length) return null
  return (
    <div className="atp-section">
      <div className="atp-row">
        <div>
          <h2>
            {weekday.format(new Date(selectedDate))}, {shortDay(selectedDate)}
          </h2>
          <p>
            {entries.length} {entries.length === 1 ? 'shift' : 'shifts'}
            {total > 0 && ' · ' + fmtDuration(total)}
          </p>
        </div>
        {canPlot && (
          <button
            type="button"
            className="primary atp-create"
            onClick={() => onEdit('create')}
            disabled={busy}
          >
            <Plus /> Plot
          </button>
        )}
      </div>
      {holidays.map((day) => (
        <div className="atp-holiday" key={day.id || day.name}>
          <Star size={13} /> {day.name} <span>{day.type}</span>
        </div>
      ))}
      {!entries.length && !editor ? (
        <div className="atp-empty">
          <CalendarDays size={22} />
          <strong>No shifts plotted</strong>
          {canPlot && <p>Plot a shift to start the schedule.</p>}
        </div>
      ) : (
        <div className="atp-shifts">
          {entries.map((entry) => {
            const person = data.members.find((member) => member.id === entry.userId)
            const mine = entry.userId === currentUserId
            const canRemove = !editor && !data.lock && (mine || canManage)
            const length = runLength(entry)
            const type = typeMeta[entry.type]
            return (
              <div className="atp-shift" key={entry.id}>
                <Avatar member={person} />
                <div>
                  <div className="atp-row">
                    <strong>{mine ? 'You' : (person?.name ?? 'Former member')}</strong>
                    {canRemove && (
                      <Actions
                        canEdit={!!person && !person.suspended}
                        {...{ entry, length, busy, onEdit, onRemove }}
                      />
                    )}
                  </div>
                  <div className="atp-shift-type">
                    <i style={{ background: type.color }} /> {type.label}
                    {length > 1 && ' · ' + length + ' days'}
                  </div>
                  {fmtTime(entry.startTime)} – {fmtTime(entry.endTime)} · {fmtDuration(minutes(entry))}
                  {entry.note && <p>{entry.note}</p>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function AttendancePanel(props: PanelProps) {
  const { tab, canManage, onTab, data, month, currentUserId, editor } = props
  const id = useId()
  const summary = canManage && tab === 'summary'
  const title = monthLabel(month)
  const stats = monthStats(data, month, currentUserId)
  const locked = !!data.lock
  const entry = editor && editor !== 'create' ? editor : undefined

  function switchTab(next: PanelTab) {
    onTab(next)
    document.getElementById(id + next)?.focus()
  }
  return (
    <div className="atp">
      {canManage && (
        <div className="atp-tabs" role="tablist" aria-label="Attendance panel">
          {(['summary', 'plot'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={id + key}
              aria-controls={id + 'panel'}
              aria-selected={tab === key}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => onTab(key)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                if (event.key === 'Home') switchTab('summary')
                else if (event.key === 'End') switchTab('plot')
                else switchTab(tab === 'plot' ? 'summary' : 'plot')
              }}
            >
              {key === 'summary' ? (
                <>
                  <ChartPie size={15} /> Summary
                </>
              ) : (
                <>
                  <CalendarPlus size={15} /> Plot
                </>
              )}
            </button>
          ))}
        </div>
      )}
      <div
        id={id + 'panel'}
        role={canManage ? 'tabpanel' : undefined}
        aria-labelledby={canManage ? id + tab : undefined}
      >
        {summary && (
          <Summary title={title} stats={stats} locked={locked} openPlot={() => switchTab('plot')} />
        )}
        <div hidden={summary}>
          {editor && !locked && <ShiftForm key={entry?.id ?? 'create'} {...props} entry={entry} />}
          {!summary && (
            <>
              <SelectedDay {...props} />
              <Totals title={title} stats={stats} locked={locked} canManage={canManage} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
