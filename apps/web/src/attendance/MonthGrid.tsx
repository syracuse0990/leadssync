import { useMemo, useState, type DragEvent } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, GripHorizontal, Plus } from 'lucide-react'
import { calendarWeeks, dayLabel, maxLanes, runLength, type Day } from './calendar'
import { barPaint } from './colors'
import {
  fmtDuration,
  fmtTime,
  minutes,
  typeMeta,
  type CalendarData,
  type Entry,
  type Person,
} from './model'
import './grid.css'

interface GridProps {
  data: CalendarData
  month: string
  today: string
  selectedDate: string
  currentUserId: string
  busy: boolean
  editable: (entry: Entry) => boolean
  onSelect: (day: Day, create?: boolean, entry?: Entry) => void
  onMove: (entry: Entry, date: string) => void
  onToday: () => void
}
interface Tip {
  top: number
  left: number
  below: boolean
  entry: Entry
  person: Person
}

const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function Details({ tip, editable }: { tip: Tip; editable: boolean }) {
  const { top, left, entry, person, below } = tip
  const count = runLength(entry)
  return createPortal(
    <div
      className="at-tip"
      role="tooltip"
      style={{ top, left, transform: below ? undefined : 'translateY(-100%)' }}
    >
      <strong>
        <i style={{ background: person.color }} />
        {person.name}
      </strong>
      <span>
        {typeMeta[entry.type].label} · {fmtTime(entry.startTime)} – {fmtTime(entry.endTime)} ·{' '}
        {fmtDuration(minutes(entry))}
      </span>
      <span>
        {count > 1
          ? dayLabel(entry.runStart) + ' – ' + dayLabel(entry.runEnd) + ' · ' + count + ' days'
          : dayLabel(entry.date)}
      </span>
      <p>{entry.note}</p>
      {editable && <small>Drag to move · Click to edit</small>}
    </div>,
    document.body,
  )
}

export function MonthGrid(props: GridProps) {
  const { month, today, data, selectedDate, currentUserId, busy, editable, onSelect, onMove, onToday } =
    props
  const weeks = useMemo(() => calendarWeeks(data, month, currentUserId), [data, month, currentUserId])
  const [expanded, setExpanded] = useState<string[]>([])
  const [drag, setDrag] = useState<Entry>()
  const [over, setOver] = useState('')
  const [tip, setTip] = useState<Tip>()
  function reveal(target: HTMLButtonElement, entry: Entry, person: Person) {
    if (drag) return
    const box = target.getBoundingClientRect()
    const below = box.top < 190
    setTip({
      entry,
      person,
      below,
      top: below ? box.bottom + 7 : box.top - 7,
      left: Math.max(8, Math.min(box.x + box.width / 2 - 127, innerWidth - 262)),
    })
  }
  function endDrag() {
    setDrag(undefined)
    setOver('')
  }
  function dropTarget(e: DragEvent, days: Day[]) {
    const rect = e.currentTarget.getBoundingClientRect()
    const col = Math.min(6, Math.max(0, Math.floor(((e.clientX - rect.left) * 7) / rect.width)))
    return days[col].date
  }
  return (
    <div className="at-month">
      <div className="at-grid" onScroll={() => setTip(undefined)}>
        <div className="at-weekdays">
          {labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        {weeks.map(({ days, bars, lanes, hidden }) => {
          const key = days[0].date
          const all = expanded.includes(key)
          const more = lanes > maxLanes
          const visible = all ? lanes : Math.min(lanes, maxLanes)
          return (
            <div
              className="at-week"
              key={key}
              style={{ minHeight: Math.max(83, 52 + visible * 25 + (more ? 23 : 0)) }}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                setOver(dropTarget(e, days))
              }}
              onDrop={(e) => {
                if (!drag) return
                e.preventDefault()
                const target = dropTarget(e, days)
                endDrag()
                if (target !== drag.date) onMove(drag, target)
              }}
            >
              {days.map((day, col) => {
                const { date, holidays } = day
                const inMonth = date.startsWith(month)
                const holidaysLabel = holidays.map((h) => h.name).join(' · ')
                return (
                  <div
                    key={date}
                    className={
                      'at-day' +
                      (!inMonth ? ' outside' : '') +
                      (col >= 5 ? ' weekend' : '') +
                      (holidays.length ? ' holiday' : '') +
                      (over === date ? ' over' : '')
                    }
                  >
                    <button
                      className="at-cell"
                      aria-label={'View ' + date + (holidaysLabel ? ', ' + holidaysLabel : '')}
                      aria-pressed={selectedDate === date}
                      disabled={busy || date < '2000-01-01' || date > '2100-12-31'}
                      onClick={() => onSelect(day)}
                    >
                      <span aria-current={date === today ? 'date' : undefined}>
                        {Number(date.slice(-2))}
                      </span>
                      {holidaysLabel && <small title={holidaysLabel}>{holidaysLabel}</small>}
                    </button>
                    {inMonth && !data.lock && (
                      <button
                        className="at-add"
                        aria-label={'Plot a shift on ' + date}
                        title="Plot a shift"
                        disabled={busy}
                        onClick={() => onSelect(day, true)}
                      >
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                )
              })}
              <div className="at-events">
                {bars
                  .filter((b) => b.lane < visible)
                  .map((bar) => {
                    const { entry, person, from, to } = bar
                    const title =
                      person.name +
                      ' · ' +
                      typeMeta[entry.type].label +
                      ' · ' +
                      fmtTime(entry.startTime) +
                      ' – ' +
                      fmtTime(entry.endTime) +
                      ' · ' +
                      entry.note
                    const changeable = editable(entry) && !busy
                    return (
                      <button
                        key={entry.id}
                        aria-label={title}
                        data-date={entry.date}
                        className={
                          'at-bar' +
                          (bar.left ? ' left' : '') +
                          (bar.right ? ' right' : '') +
                          (drag?.id === entry.id ? ' moving' : '')
                        }
                        style={{
                          gridColumn: from + 1 + ' / ' + (to + 2),
                          gridRow: bar.lane + 1,
                          ...barPaint(entry.type, person.color),
                        }}
                        draggable={changeable}
                        onDragStart={(e) => {
                          if (!changeable) {
                            e.preventDefault()
                            return
                          }
                          e.dataTransfer.effectAllowed = 'move'
                          e.dataTransfer.setData('text/plain', entry.id)
                          setTip(undefined)
                          setDrag(entry)
                        }}
                        onDragEnd={endDrag}
                        onPointerEnter={(e) => {
                          if (e.pointerType === 'mouse') reveal(e.currentTarget, entry, person)
                        }}
                        onPointerLeave={() => setTip(undefined)}
                        onFocus={(e) => reveal(e.currentTarget, entry, person)}
                        onBlur={() => setTip(undefined)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setTip(undefined)
                        }}
                        onClick={(e) => {
                          setTip(undefined)
                          if (busy) return
                          // A pointer can land on any date in a bar. Use that date for single-day edits.
                          const rect = e.currentTarget.getBoundingClientRect()
                          const offset = e.detail
                            ? Math.floor(((e.clientX - rect.left) / rect.width) * (to - from + 1))
                            : 0
                          const day = days[Math.min(to, Math.max(from, from + offset))]
                          const selected = day.entries.find(
                            (s) => s.userId === entry.userId && s.startTime === entry.startTime,
                          )
                          onSelect(day, false, selected ?? entry)
                        }}
                      >
                        {!bar.hideLabel && <span>{entry.note}</span>}
                        {!bar.hideName && (
                          <b>{entry.userId === currentUserId ? 'You' : person.name.split(' ')[0]}</b>
                        )}
                      </button>
                    )
                  })}
                {more &&
                  hidden.map(
                    (count, col) =>
                      count > 0 && (
                        <button
                          className="at-more"
                          key={col}
                          aria-expanded={all}
                          style={{ gridColumn: col + 1, gridRow: visible + 1 }}
                          onClick={() =>
                            setExpanded(all ? expanded.filter((w) => w !== key) : [...expanded, key])
                          }
                        >
                          {all ? 'Show less' : '+' + count + ' more'}
                        </button>
                      ),
                  )}
              </div>
            </div>
          )
        })}
        {tip && <Details tip={tip} editable={editable(tip.entry)} />}
      </div>
      <div className="at-legend">
        {Object.entries(typeMeta).map(([key, { label, color }]) => (
          <span key={key}>
            <i
              style={{
                background:
                  key === 'office' || key === 'remote' ? barPaint(key, data.myColor).background : color,
              }}
            />
            {label}
          </span>
        ))}
        <span className="spacer" />
        {!data.lock && (
          <span className="at-drag-note">
            <GripHorizontal size={15} /> Drag a shift to move it
          </span>
        )}
        <button onClick={onToday} disabled={busy}>
          <CalendarDays size={15} />
          Today
        </button>
      </div>
    </div>
  )
}
