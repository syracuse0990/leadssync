import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addMonths, format, parseISO } from 'date-fns'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  LockKeyholeOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Sun,
} from 'lucide-react'
import { request, ApiError } from '../api'
import { useDirectory, type Directory } from '../admin/accounts'
import { errorMessage, type WorkspaceStore } from '../workspace'
import { useLocalState } from '../ui'
import { MonthGrid } from './MonthGrid'
import { AttendancePanel } from './panel'
import { ColorPicker, ConfirmAction, Holidays, type Confirmation } from './Dialogs'
import { dayLabel, monthLabel, runLength, type Day } from './calendar'
import type { CalendarData, Editor, Entry, Holiday, PanelTab, ShiftInput } from './model'
import './attendance.css'

function todayInManila() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function AttendancePage({ store }: { store: WorkspaceStore }) {
  if (store.data.user.role === 'super_admin') return <PlatformCalendars store={store} />
  return <Schedule key={store.data.user.id} store={store} workspace={store.data.workspace} />
}

function PlatformCalendars({ store }: { store: WorkspaceStore }) {
  const { data, error, loading, refresh } = useDirectory<Directory>('admin/accounts')
  const [id, choose] = useState('')
  const workspaces =
    data?.accounts.filter((a) => !a.suspended).sort((a, b) => a.name.localeCompare(b.name)) ?? []
  const workspace = workspaces.find((w) => w.id === id) ?? workspaces[0]
  return (
    <>
      <div className="at-platform">
        <a href="/app">
          <ArrowLeft size={16} /> Accounts
        </a>
        <strong>Super Admin</strong>
        {workspace && (
          <select
            aria-label="Attendance workspace"
            value={workspace.id}
            onChange={(e) => choose(e.target.value)}
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.ownerEmail}
              </option>
            ))}
          </select>
        )}
      </div>
      {workspace ? (
        <Schedule key={workspace.id} store={store} workspace={workspace} />
      ) : (
        <div className="at-empty" role="status">
          {loading ? 'Loading workspaces…' : error || 'There are no active customer workspaces.'}
          {error && (
            <button className="secondary" onClick={() => void refresh()}>
              Retry
            </button>
          )}
        </div>
      )}
    </>
  )
}

interface ScheduleProps {
  store: WorkspaceStore
  workspace: { id: string; name: string }
}

function Schedule({ store, workspace }: ScheduleProps) {
  const today = todayInManila()
  const [date, selectDate] = useState(today)
  const month = date.slice(0, 7)
  const [collapsed, collapse] = useLocalState('leadssync.attendance.panel.' + store.data.user.id, false)
  const user = store.data.user
  const params = user.role === 'super_admin' ? 'workspaceId=' + encodeURIComponent(workspace.id) : ''
  return (
    <section className="at-page" aria-label="Attendance schedule">
      <Month
        key={month}
        {...{ store, workspace, today, month, date, selectDate, collapsed, collapse, params }}
      />
    </section>
  )
}

interface MonthProps extends ScheduleProps {
  today: string
  month: string
  date: string
  selectDate: (date: string) => void
  collapsed: boolean
  collapse: (collapsed: boolean) => void
  params: string
}

function Month({
  store,
  workspace,
  today,
  month,
  date,
  selectDate,
  collapsed,
  collapse,
  params,
}: MonthProps) {
  const { user } = store.data
  const manage = user.role !== 'member'
  const title = monthLabel(month)
  const { data, error, refresh } = useDirectory<CalendarData>(
    'attendance?month=' + month + (params ? '&' + params : ''),
  )
  const [tab, setTab] = useState<PanelTab>(manage ? 'summary' : 'plot')
  const [editor, edit] = useState<Editor>(null)
  const [dialog, show] = useState<'color' | 'holidays'>()
  const [confirmation, confirm] = useState<Confirmation>()
  const [problem, report] = useState('')
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const lock = data?.lock
  const locked = !!lock

  useEffect(() => {
    const sync = () => {
      if (!document.hidden && !busy) void refresh()
    }
    const timer = setInterval(sync, 30000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [busy, refresh])

  function scrollPanel() {
    requestAnimationFrame(() => {
      const el = panel.current
      if (!el) return
      el.scrollTop = 0
      if (el.getBoundingClientRect().top > innerHeight * 0.4) el.scrollIntoView({ block: 'start' })
    })
  }
  function openPanel(next: Editor) {
    if (busy) return
    edit(next)
    report('')
    setTab('plot')
    collapse(false)
    scrollPanel()
  }
  function allowed(entry: Entry) {
    return (
      !locked &&
      (manage || entry.userId === user.id) &&
      !data?.members.find((p) => p.id === entry.userId)?.suspended
    )
  }
  function select(day: Day, create = false, entry?: Entry) {
    const next = day.date
    if (!next.startsWith(month)) {
      selectDate(next)
      return
    }
    selectDate(next)
    const shift = entry ?? (day.entries.length === 1 ? day.entries[0] : null)
    if (create || (!entry && editor === 'create')) openPanel('create')
    else openPanel(shift && allowed(shift) ? shift : null)
  }
  function changeMonth(offset: number) {
    const next = format(addMonths(parseISO(month + '-01'), offset), 'yyyy-MM')
    selectDate(today.startsWith(next) ? today : next + '-01')
  }
  function goToday() {
    selectDate(today)
    edit(null)
    report('')
  }
  function open(which?: 'holidays' | 'color') {
    if (busy) return
    report('')
    show(which)
  }

  async function write(
    path: string,
    method: string,
    body: unknown,
    message: string,
    focusDate?: string,
  ) {
    if (busy) return
    setBusy(true)
    report('')
    try {
      const response = await request<{ created: number; skipped: number } | null>(
        path + (params ? '?' + params : ''),
        method,
        body,
      )
      if (response?.created) {
        const { created, skipped } = response
        message =
          created +
          (created === 1 ? ' shift' : ' shifts') +
          ' plotted' +
          (skipped ? ' · ' + skipped + ' skipped' : '')
      }
      store.notify(message)
      confirm(undefined)
      if (path !== 'preferences/attendance-color' && !path.includes('holidays')) edit(null)
      if (!path.startsWith('attendance/holidays/')) show(undefined)
      if (focusDate) selectDate(focusDate)
      if (panel.current && !dialog) panel.current.scrollTop = 0
      if (!focusDate || focusDate.startsWith(month)) await refresh()
    } catch (reason) {
      report(errorMessage(reason))
      if (reason instanceof ApiError && [401, 403, 404, 423].includes(reason.status)) {
        if (reason.status === 401) void store.refresh()
        else await refresh()
      }
    } finally {
      setBusy(false)
    }
  }

  function save(input: ShiftInput, run: boolean) {
    if (editor === 'create') void write('attendance', 'POST', input, 'Shift plotted', input.date)
    else if (editor)
      void write(
        'attendance/' + (run ? 'run/' : '') + editor.id,
        'PUT',
        input,
        run ? 'Run updated' : 'Shift updated',
        input.date,
      )
  }
  function remove(entry: Entry, run: boolean) {
    const count = run ? runLength(entry) : 1
    const label = count > 1 ? count + '-day run' : 'shift'
    const person = data?.members.find((p) => p.id === entry.userId)?.name
    const range =
      count > 1 ? dayLabel(entry.runStart) + ' – ' + dayLabel(entry.runEnd) : dayLabel(entry.date)
    report('')
    confirm({
      title: 'Remove this ' + label + '?',
      message:
        person +
        ' · ' +
        range +
        ' · ' +
        entry.startTime +
        ' – ' +
        entry.endTime +
        '. This cannot be undone.',
      action: count > 1 ? 'Remove ' + count + ' days' : 'Remove shift',
      danger: true,
      run: () =>
        void write(
          'attendance/' + (run ? 'run/' : '') + entry.id,
          'DELETE',
          undefined,
          count > 1 ? 'Run removed' : 'Shift removed',
        ),
    })
  }
  function toggleLock() {
    report('')
    confirm({
      title: (locked ? 'Unlock ' : 'Lock ') + title + '?',
      action: locked ? 'Unlock plotting' : 'Lock plotting',
      danger: !locked,
      message: locked
        ? 'Members will be able to change their schedules again.'
        : 'No one will be able to add, edit, move or delete shifts this month until a manager unlocks it.',
      run: () =>
        void write(
          'attendance/' + (locked ? 'unlock' : 'lock'),
          'POST',
          { month },
          locked ? 'Plotting unlocked' : 'Plotting locked',
        ),
    })
  }
  function removeHoliday(holiday: Holiday) {
    report('')
    confirm({
      title: 'Remove this holiday?',
      message: holiday.name + ' will be removed from ' + dayLabel(holiday.date) + '.',
      action: 'Remove holiday',
      danger: true,
      run: () => void write('attendance/holidays/' + holiday.id, 'DELETE', undefined, 'Holiday removed'),
    })
  }
  if (!data)
    return (
      <div className="at-empty" role="status">
        {error || 'Loading attendance…'}
        {error && (
          <button className="secondary" onClick={() => void refresh()}>
            Retry
          </button>
        )}
      </div>
    )
  const opts = { busy, error: problem, onClose: () => open() }
  const panelLabel = collapsed ? 'Show panel' : 'Hide panel'
  return (
    <>
      <div className="at-heading">
        <div>
          <h1>Attendance</h1>
          <p>Monthly schedule for {workspace.name}</p>
        </div>
        <div className="at-actions">
          <div className="at-pager">
            <button
              aria-label="Previous month"
              disabled={busy || month === '2000-01'}
              onClick={() => changeMonth(-1)}
            >
              <ChevronLeft size={17} />
            </button>
            <button title="Go to this month" disabled={busy} onClick={goToday}>
              {title}
            </button>
            <button
              aria-label="Next month"
              disabled={busy || month === '2100-12'}
              onClick={() => changeMonth(1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          {manage && (
            <Control label="Holidays" disabled={busy} onClick={() => open('holidays')}>
              <Sun />
            </Control>
          )}
          {user.role !== 'super_admin' && (
            <Control label="Pick your schedule color" disabled={busy} onClick={() => open('color')}>
              <i style={{ background: data.myColor }} />
            </Control>
          )}
          <Control
            label={panelLabel}
            disabled={busy}
            onClick={() => {
              collapse(!collapsed)
              if (collapsed) scrollPanel()
            }}
          >
            {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
          </Control>
          {manage && (
            <Control
              label={locked ? 'Unlock plotting' : 'Lock plotting'}
              disabled={busy}
              onClick={toggleLock}
            >
              {locked ? <LockKeyholeOpen /> : <LockKeyhole />}
            </Control>
          )}
          <button
            className="primary"
            aria-label="Plot a shift"
            disabled={busy || locked}
            onClick={() => openPanel('create')}
          >
            <Plus />
            Plot a shift
          </button>
        </div>
      </div>
      {lock && (
        <div className="at-banner">
          <LockKeyhole size={16} />
          <span>
            Plotting locked by {lock.lockedBy} on {format(new Date(lock.lockedAt), 'MMM d, yyyy')}.{' '}
            {title} is read-only.
          </span>
        </div>
      )}
      {problem && !dialog && !confirmation && (!editor || locked || collapsed || tab === 'summary') && (
        <div className="at-banner bad" role="alert">
          {problem}
          <button onClick={() => report('')}>Dismiss</button>
        </div>
      )}
      <div className={'at-content' + (collapsed ? ' wide' : '')}>
        <MonthGrid
          data={data}
          month={month}
          today={today}
          selectedDate={date}
          currentUserId={user.id}
          busy={busy}
          editable={allowed}
          onSelect={select}
          onToday={goToday}
          onMove={(entry, target) =>
            void write(
              'attendance/' + entry.id + '/move',
              'PATCH',
              { date: target },
              runLength(entry) > 1 ? 'Run moved' : 'Shift moved',
              target,
            )
          }
        />
        <aside ref={panel} hidden={collapsed} className="at-side" aria-label="Schedule details">
          <AttendancePanel
            data={data}
            month={month}
            selectedDate={date}
            currentUserId={user.id}
            canManage={manage}
            editor={editor}
            tab={tab}
            busy={busy}
            error={confirmation || dialog ? '' : problem}
            onTab={setTab}
            onEdit={openPanel}
            onSave={save}
            onRemove={remove}
          />
        </aside>
      </div>
      {dialog === 'color' && (
        <ColorPicker
          {...opts}
          initial={data.myColor}
          onSave={(color) =>
            void write('preferences/attendance-color', 'PATCH', { color }, 'Schedule color saved')
          }
        />
      )}
      {dialog === 'holidays' && (
        <Holidays
          {...opts}
          date={date}
          holidays={data.holidays.filter((h) => h.date.startsWith(month))}
          onRemove={removeHoliday}
          onSave={(holiday) =>
            void write('attendance/holidays', 'POST', holiday, 'Holiday saved', holiday.date)
          }
        />
      )}
      {confirmation && (
        <ConfirmAction
          {...opts}
          confirmation={confirmation}
          onClose={() => {
            if (!busy) {
              confirm(undefined)
              report('')
            }
          }}
        />
      )}
    </>
  )
}

function Control({
  children,
  label,
  onClick,
  disabled,
}: {
  children: ReactNode
  label: string
  onClick: () => void
  disabled: boolean
}) {
  return (
    <button className="secondary" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
      {label === 'Holidays' && <span>{label}</span>}
    </button>
  )
}
