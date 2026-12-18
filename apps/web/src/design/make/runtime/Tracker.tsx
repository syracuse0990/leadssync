import { useRef, useState } from 'react'
import { Columns3, List, Plus, Search } from 'lucide-react'
import { Entry, EntrySummary, Heading, display } from './Controls'
import { parseValues, type AppSpec, type Values } from './spec'

export default function Tracker({ spec }: { spec: AppSpec }) {
  const stage = spec.fields.find((f) => f.type === 'select')
  const headline = spec.fields.find((f) => f.type === 'text') ?? spec.fields.find((f) => f !== stage)
  const details = spec.fields.filter((f) => f !== headline && f !== stage)
  const [rows, set] = useState(spec.records)
  const [editing, edit] = useState<{ index: number; values: Values }>()
  const [board, show] = useState(Boolean(stage))
  const [query, search] = useState('')
  const [filter, choose] = useState<string>()
  const dragging = useRef<number | null>(null)
  const [hover, mark] = useState<string>()
  const stages = stage ? [...stage.options, ...(rows.some((r) => !r[stage.id]) ? [''] : [])] : []
  const items = rows
    .map((values, index) => ({ values, index }))
    .filter(
      ({ values }) =>
        Object.values(values).some((v) => v.toLowerCase().includes(query.trim().toLowerCase())) &&
        (filter === undefined || !stage || values[stage.id] === filter),
    )
  function open(value?: string) {
    const empty = parseValues(spec.fields, {})
    if (stage) empty[stage.id] = value ?? filter ?? stage.options[0]
    edit({ index: -1, values: empty })
  }
  function save(row: Values) {
    if (!editing) return
    if (editing.index === -1) set([row, ...rows])
    else set(rows.map((v, i) => (i === editing.index ? row : v)))
    search('')
    choose(undefined)
    edit(undefined)
  }
  function move(index: number, value: string) {
    if (stage && rows[index] && (value || !stage.required)) {
      set(rows.map((v, i) => (i === index ? { ...v, [stage.id]: value } : v)))
      choose(undefined)
    }
  }
  function card({ values, index }: { values: Values; index: number }) {
    const name =
      headline && values[headline.id] ? display(headline, values[headline.id]) : 'Record ' + (index + 1)
    return (
      <article
        key={index}
        className="mr-card"
        draggable={!!stage && board}
        onDragStart={(e) => {
          dragging.current = index
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', '')
        }}
        onDragEnd={() => {
          dragging.current = null
          mark(undefined)
        }}
      >
        <EntrySummary
          label={name}
          fields={details}
          values={values}
          edit={() => edit({ values, index })}
        />
        {stage && (
          <select
            className="mr-stage"
            aria-label={stage.label + ' for ' + name}
            value={values[stage.id]}
            onChange={(e) => move(index, e.target.value)}
          >
            {(!stage.required || !values[stage.id]) && (
              <option value="" disabled={stage.required}>
                Unassigned
              </option>
            )}
            {stage.options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        )}
      </article>
    )
  }
  const countLabel = (name: string) => name || 'Unassigned'
  return (
    <>
      <div className="mr-row mr-heading-row">
        <Heading spec={spec} />
        {!editing && (
          <button type="button" className="mr-main" onClick={() => open()}>
            <Plus size={16} />
            {spec.action}
          </button>
        )}
      </div>
      {editing ? (
        <Entry
          spec={spec}
          initial={editing.values}
          editing={editing.index >= 0}
          submit={save}
          cancel={() => edit(undefined)}
          remove={
            editing.index < 0
              ? undefined
              : () => {
                  set(rows.filter((_, i) => i !== editing.index))
                  choose(undefined)
                  edit(undefined)
                }
          }
        />
      ) : (
        <>
          <div className="mr-metrics" aria-label="Record totals">
            {[undefined, ...stages].map((value, i) => {
              const total =
                value === undefined || !stage
                  ? rows.length
                  : rows.filter((v) => v[stage.id] === value).length
              return (
                <button
                  key={i}
                  aria-pressed={value === filter}
                  onClick={() => choose(value === filter ? undefined : value)}
                  type="button"
                >
                  <span>{value === undefined ? 'All records' : countLabel(value)}</span>
                  <strong>{total}</strong>
                  <span className="mr-meter">
                    <i style={{ width: (rows.length ? (100 * total) / rows.length : 0) + '%' }} />
                  </span>
                </button>
              )
            })}
          </div>
          <div className="mr-row mr-tools">
            <label className="mr-search">
              <Search size={16} />
              <input
                aria-label="Search records"
                type="search"
                placeholder="Search records"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {stage && (
              <div className="mr-toggle">
                <button
                  type="button"
                  title="Board"
                  aria-label="Board"
                  aria-pressed={board}
                  onClick={() => show(true)}
                >
                  <Columns3 size={15} />
                  <span>Board</span>
                </button>
                <button
                  type="button"
                  title="List"
                  aria-label="List"
                  aria-pressed={!board}
                  onClick={() => show(false)}
                >
                  <List size={16} />
                  <span>List</span>
                </button>
              </div>
            )}
          </div>
          {board && stage ? (
            <div className="mr-board">
              {stages
                .filter((v) => filter === undefined || v === filter)
                .map((value, i) => {
                  const matches = items.filter(({ values }) => values[stage.id] === value)
                  const droppable = Boolean(value || !stage.required)
                  return (
                    <div
                      className="mr-column"
                      key={value}
                      data-over={hover === value}
                      onDragOver={(e) => {
                        if (droppable && dragging.current !== null) {
                          e.preventDefault()
                          mark(value)
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark(undefined)
                      }}
                      onDrop={(e) => {
                        if (droppable && dragging.current !== null) {
                          e.preventDefault()
                          move(dragging.current, value)
                          dragging.current = null
                          mark(undefined)
                        }
                      }}
                    >
                      <div className="mr-column-title">
                        <i
                          style={{
                            background: ['var(--mr-accent)', '#c48923', '#0b9872', '#4f8bca'][i % 4],
                          }}
                        />
                        <b>{countLabel(value)}</b>
                        <span>{matches.length}</span>
                        {droppable && (
                          <button
                            type="button"
                            className="mr-icon"
                            aria-label={'Add to ' + countLabel(value)}
                            onClick={() => open(value)}
                          >
                            <Plus size={15} />
                          </button>
                        )}
                      </div>
                      {matches.map(card)}
                      {!matches.length && (
                        <small className="mr-vacant">
                          {query ? 'No matches' : droppable ? 'Add or drop a record here' : 'No records'}
                        </small>
                      )}
                    </div>
                  )
                })}
            </div>
          ) : (
            <div className="mr-list">
              {items.map(card)}
              {!items.length && (
                <div className="mr-empty">{query ? 'No matching records.' : 'No records yet.'}</div>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}
