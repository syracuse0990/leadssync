import { useState } from 'react'
import { ArrowRight, Check, ListChecks, PenLine } from 'lucide-react'
import { Entry, EntrySummary, Heading } from './Controls'
import { parseValues, type AppSpec, type Values } from './spec'

export default function Survey({ spec }: { spec: AppSpec }) {
  const [view, show] = useState<'form' | 'done' | 'responses'>('form')
  const [rows, set] = useState(spec.records)
  const [editing, edit] = useState<number>()
  const empty = parseValues(spec.fields, {})
  function submit(record: Values) {
    if (editing === undefined) {
      set([record, ...rows])
      show('done')
    } else {
      set(rows.map((v, i) => (i === editing ? record : v)))
      edit(undefined)
    }
  }
  return (
    <div className="mr-survey">
      <Heading spec={spec} />
      {view === 'done' ? (
        <div className="mr-complete" role="status">
          <i>
            <Check size={24} />
          </i>
          <h3>Response recorded</h3>
          <p>Your response stays in this preview until you reset or leave.</p>
          <div className="mr-actions">
            <button className="mr-plain" type="button" onClick={() => show('form')}>
              Submit another
            </button>
            <button className="mr-main" type="button" onClick={() => show('responses')}>
              View responses <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mr-survey-tabs">
            <button
              type="button"
              aria-pressed={view === 'form'}
              onClick={() => {
                show('form')
                edit(undefined)
              }}
            >
              <PenLine size={15} />
              Form
            </button>
            <button type="button" aria-pressed={view === 'responses'} onClick={() => show('responses')}>
              <ListChecks size={15} />
              Responses ({rows.length})
            </button>
          </div>
          {view === 'form' ? (
            <Entry key="new" spec={spec} initial={empty} editing={false} submit={submit} />
          ) : editing !== undefined ? (
            <Entry
              key={editing}
              spec={spec}
              initial={rows[editing]}
              editing
              submit={submit}
              cancel={() => edit(undefined)}
              remove={() => {
                set(rows.filter((_, i) => i !== editing))
                edit(undefined)
              }}
            />
          ) : (
            <div className="mr-list">
              {rows.map((r, i) => (
                <article key={i} className="mr-card">
                  <EntrySummary
                    label={'Response ' + (rows.length - i)}
                    fields={spec.fields}
                    values={r}
                    edit={() => edit(i)}
                  />
                </article>
              ))}
              {!rows.length && <div className="mr-empty">Submit a response to see it here.</div>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
