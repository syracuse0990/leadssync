import {
  ArrowRight,
  CalendarCheck2,
  Clock3,
  Clock9,
  LockKeyhole,
  Monitor,
  TreePalm,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Avatar } from '../../shared'
import { shortDay } from '../../views/dates'
import { fmtDuration, typeMeta, type ShiftType } from '../model'
import type { Stats } from './stats'

function Metrics({ items }: { items: [string, string | number, LucideIcon][] }) {
  return (
    <dl className="atp-metrics">
      {items.map(([label, value, Icon]) => (
        <div key={label}>
          <dt>
            <Icon size={14} /> {label}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

type SummaryProps = { title: string; stats: Stats; locked: boolean }

export function Summary({ title, stats, locked, openPlot }: SummaryProps & { openPlot: () => void }) {
  const { shifts, counts, members, plotted, onLeave, pending } = stats
  const segments = (Object.keys(counts) as ShiftType[]).filter((type) => counts[type])
  const percent = members.length ? Math.round((plotted / members.length) * 100) : 0
  return (
    <>
      <div className="atp-section">
        <div className="atp-row">
          <div>
            <h2>{title}</h2>
            <p>
              {plotted} of {members.length} members plotted
            </p>
          </div>
          <svg className="atp-coverage" width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
            <circle cx="19" cy="19" r="16" stroke="var(--pale)" />
            <circle
              cx="19"
              cy="19"
              r="16"
              pathLength="100"
              stroke="var(--accent)"
              transform="rotate(-90 19 19)"
              strokeDasharray={percent + ' 100'}
            />
            <text x="19" y="22" textAnchor="middle" fill="var(--accent)" fontSize="8" fontWeight="650">
              {percent}%
            </text>
          </svg>
        </div>
        <Metrics
          items={[
            ['Shifts plotted', shifts, CalendarCheck2],
            ['Leave days', stats.leaveDays, TreePalm],
            ['Remote shifts', counts.remote, Monitor],
            ['Half days', counts.half_day, Clock9],
          ]}
        />
        {shifts > 0 && (
          <div className="atp-breakdown">
            <div className="atp-bar" aria-hidden="true">
              {segments.map((type) => (
                <span
                  key={type}
                  style={{ flex: counts[type], background: typeMeta[type].color }}
                  title={typeMeta[type].label + ' · ' + counts[type]}
                />
              ))}
            </div>
            <div className="atp-legend">
              {segments.map((type) => (
                <span key={type}>
                  <i style={{ background: typeMeta[type].color }} />
                  {typeMeta[type].label} <strong>{counts[type]}</strong>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="atp-section">
        <h3>
          On leave <span>{onLeave.length}</span>
        </h3>
        {onLeave.length === 0 && <p>No leave scheduled this month.</p>}
        {onLeave.map(({ person, leaveDates }) => (
          <div key={person.id} className="atp-leave">
            <Avatar member={person} size={28} />
            <div>
              <strong>{person.name}</strong>
              <p>{leaveDates.map(shortDay).join(', ')}</p>
            </div>
            <span>
              {leaveDates.length} {leaveDates.length === 1 ? 'day' : 'days'}
            </span>
          </div>
        ))}
      </div>
      {(['remote', 'half_day'] as const).map((type) => {
        const rows = members.filter((m) => m[type]).sort((a, b) => b[type] - a[type])
        return (
          rows.length > 0 && (
            <div className="atp-section" key={type}>
              <h3>
                {type === 'remote' ? 'Working remotely' : 'Half days'} <span>{rows.length}</span>
              </h3>
              <div className={'atp-names atp-' + type}>
                {rows.map((row) => (
                  <span key={row.person.id}>
                    {row.person.name} · {row[type]}d
                  </span>
                ))}
              </div>
            </div>
          )
        )
      })}
      <div className="atp-section">
        <h3>
          Not plotted yet <span>{pending.length}</span>
        </h3>
        {pending.length ? (
          <div className="atp-names">
            {pending.map(({ person }) => (
              <span key={person.id}>{person.name}</span>
            ))}
          </div>
        ) : (
          <p>{members.length ? 'Everyone has at least one shift.' : 'No active members.'}</p>
        )}
      </div>
      <div className="atp-section">
        <button type="button" className="text-link" onClick={openPlot}>
          {locked ? 'View daily shifts' : 'Open plotting'} <ArrowRight size={15} />
        </button>
      </div>
    </>
  )
}

export function Totals({ title, stats, locked, canManage }: SummaryProps & { canManage: boolean }) {
  return (
    <div className="atp-section">
      <h3>{title} summary</h3>
      <Metrics
        items={[
          ['My hours', fmtDuration(stats.myMinutes), Clock3],
          ['My days plotted', stats.myDays, CalendarCheck2],
          ['Team shifts', stats.shifts, CalendarCheck2],
          ['Members plotted', stats.plotted, Users],
        ]}
      />
      <p className="atp-lock">
        <LockKeyhole size={14} />
        {locked
          ? canManage
            ? 'Unlock this month to make changes.'
            : 'Ask a workspace admin to unlock this month to make changes.'
          : canManage
            ? 'You can lock the month once the schedule is final.'
            : 'A workspace admin can lock the month once the schedule is final.'}
      </p>
    </div>
  )
}
