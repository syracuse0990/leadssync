import { useState } from 'react'
import { CalendarDays, CalendarPlus, Check, Clock3, Flag, Pencil, TriangleAlert } from 'lucide-react'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { dayIndex } from '../views/dates'
import type { DexState, Requirement, Send, Timeline } from './types'
import { deployed } from './workflow'
import { displayDate, milestones, priorities, schedule, timelineError } from './planning'
import './planning.css'

type Props = { state: DexState; send: Send; busy: boolean }

function TimelineEditor({ state, send, busy, close }: Props & { close: () => void }) {
  const [plan, setPlan] = useState<Timeline>(state.timeline ?? {})
  const [error, fail] = useState('')
  const changed = milestones.some(([key]) => plan[key] !== state.timeline?.[key])
  const empty = !milestones.some(([key]) => plan[key])
  const issue = timelineError(plan)
  const conflicts = schedule({ ...state, timeline: plan }).conflicts.length
  const span =
    !issue && plan.targetDate && plan.startDate ? dayIndex(plan.startDate, plan.targetDate) + 1 : 0
  return (
    <Modal title="Expected timeline" onClose={() => !busy && close()}>
      <form
        className="stack dx-plan-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (issue || busy || !changed) return
          fail('')
          try {
            await send({ action: 'timeline', timeline: plan })
            close()
          } catch (reason) {
            fail(errorMessage(reason))
          }
        }}
      >
        <p>Set the dates you know. You can adjust them without restarting design review.</p>
        <div className="dx-plan-fields">
          {milestones.map(([key, label], i) => (
            <label key={key}>
              {label}
              <input
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                data-focus={i === 0 ? '' : undefined}
                value={plan[key] ?? ''}
                onChange={(e) => {
                  fail('')
                  setPlan({ ...plan, [key]: e.target.value || undefined })
                }}
              />
            </label>
          ))}
        </div>
        {issue || error ? (
          <p className="error" role="alert">
            {issue || error}
          </p>
        ) : (
          <>
            {span > 0 && (
              <small role="status">
                {span} calendar {span === 1 ? 'day' : 'days'} from start through release
              </small>
            )}
            {conflicts > 0 && (
              <p className="dx-notice" role="status">
                {conflicts === 1 ? '1 request is' : conflicts + ' requests are'} needed before this
                release date.
              </p>
            )}
          </>
        )}
        <footer>
          {!empty && (
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={() => {
                fail('')
                setPlan({})
              }}
            >
              Clear dates
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="secondary" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !changed || !!issue}>
            Save timeline
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function ExpectedTimeline({
  state,
  send,
  busy,
  showConflicts,
}: Props & { showConflicts: () => void }) {
  const [editing, edit] = useState(false)
  const { items, next, conflicts } = schedule(state)
  const locked = deployed(state.stage)
  if (!items.length && locked) return null
  return (
    <section className="dx-plan" aria-label="Expected timeline">
      <div className="dx-plan-head">
        <div className="dx-plan-title">
          <CalendarDays size={18} />
          <h3>Expected timeline</h3>
        </div>
        {!locked && (
          <button type="button" className="secondary" disabled={busy} onClick={() => edit(true)}>
            {items.length ? (
              <>
                <Pencil /> Edit timeline
              </>
            ) : (
              <>
                <CalendarPlus /> Set timeline
              </>
            )}
          </button>
        )}
      </div>
      {items.length > 0 ? (
        <ol>
          {items.map((item) => (
            <li
              key={item.key}
              data-state={
                item.recorded ? 'done' : item.late ? 'late' : next === item ? 'next' : undefined
              }
            >
              {item.key === 'startDate' && item.done ? (
                <CalendarDays size={16} aria-hidden />
              ) : (
                <span className="dx-node">{item.recorded && <Check size={12} />}</span>
              )}
              <div>
                <span>{item.label}</span>
                <strong>
                  <time dateTime={item.date}>{displayDate(item.date)}</time>
                </strong>
                {item.recorded ? (
                  <small>Recorded {displayDate(item.recorded)}</small>
                ) : (
                  (next === item || item.late) && <small>{item.relative}</small>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p>Plan the start, UI sign-off, QA and production release.</p>
      )}
      {conflicts.length > 0 && (
        <p className="dx-plan-warning">
          <TriangleAlert size={14} />
          <span>
            {conflicts.length === 1 ? '1 request' : conflicts.length + ' requests'} needed before{' '}
            {locked ? 'the recorded release' : 'the target release'}.
          </span>
          <button className="text-link" type="button" onClick={showConflicts}>
            {conflicts.length === 1 ? 'View request' : 'View requests'}
          </button>
        </p>
      )}
      {editing && !locked && (
        <TimelineEditor state={state} send={send} busy={busy} close={() => edit(false)} />
      )}
    </section>
  )
}

export function NextDeadline({ state, onClick }: { state: DexState; onClick: () => void }) {
  const { next, conflicts, items } = schedule(state)
  if (!items.length) return null
  const release = items.find((item) => item.key === 'targetDate')?.recorded
  return (
    <button type="button" className="dx-deadline" data-late={next?.late} onClick={onClick}>
      <Clock3 size={14} />
      {next
        ? next.label + ' · ' + displayDate(next.date) + ' · ' + next.relative
        : release
          ? 'Released ' + displayDate(release)
          : 'View timeline'}
      {conflicts.length > 0 && !deployed(state.stage) && (
        <TriangleAlert size={14} aria-label="Requests needed before release" />
      )}
    </button>
  )
}

export function RequestPlan({ row, release }: { row: Requirement; release?: string }) {
  const early = !!(row.neededBy && release && row.neededBy < release)
  if (!row.neededBy && (!row.priority || row.priority === 'normal')) return null
  return (
    <div className="dx-req-plan">
      {row.priority && row.priority !== 'normal' && (
        <span data-priority={row.priority}>
          <Flag size={12} />
          {priorities[row.priority]} priority
        </span>
      )}
      {row.neededBy && (
        <span>
          <CalendarDays size={13} />
          Needed by {displayDate(row.neededBy)}
        </span>
      )}
      {early && (
        <span className="dx-before">
          <TriangleAlert size={13} />
          Before release
        </span>
      )}
    </div>
  )
}
