import { useState } from 'react'
import { ArrowRight, History, RotateCcw } from 'lucide-react'
import { compileFormula } from './formula'
import { Heading, Inputs } from './Controls'
import { parseValues, type AppSpec, type Values } from './spec'

function format(n: number) {
  const small = Math.abs(n) < 0.01 && n !== 0
  return n.toLocaleString('en-US', { maximumFractionDigits: small ? 8 : 2, minimumFractionDigits: 2 })
}
export default function Calculator({ spec }: { spec: AppSpec }) {
  const numbers = spec.fields.filter((f) => f.type === 'number')
  const initial = spec.records[0] ?? parseValues(spec.fields, {})
  const [values, change] = useState(initial)
  const [history, set] = useState<{ values: Values; answer: string }[]>([])
  const [error, report] = useState('')
  const calculate = compileFormula(
    spec.formula,
    numbers.map((f) => f.id),
  )
  function result(v: Values) {
    const args = Object.fromEntries(numbers.map((f) => [f.id, Number(v[f.id])]))
    return format(calculate(args))
  }
  let answer = '—',
    issue = ''
  try {
    const checked = parseValues(spec.fields, values)
    if (numbers.every((f) => !f.required || checked[f.id] !== '')) answer = result(checked)
  } catch (err) {
    issue = err instanceof Error ? err.message : 'Check the inputs.'
  }
  const label = spec.formula
    .replace(/[a-z][a-zA-Z0-9]*/g, (id) => numbers.find((f) => f.id === id)!.label)
    .replaceAll('*', '×')
    .replaceAll('/', '÷')
  const update = (next: Values) => {
    change(next)
    report('')
  }
  return (
    <>
      <Heading spec={spec} />
      <div className="mr-calculator">
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            try {
              const checked = parseValues(spec.fields, values, true)
              const next = { values: checked, answer: result(checked) }
              set([next, ...history].slice(0, 12))
              report('')
            } catch (err) {
              report(err instanceof Error ? err.message : 'Check the inputs.')
            }
          }}
        >
          <Inputs spec={spec} values={values} change={update} />
          {spec.fields.some((f) => f.required) && <small>* Required</small>}
          {(error || issue) && (
            <p className="mr-error" role="alert">
              {error || issue}
            </p>
          )}
          <div className="mr-actions">
            <button className="mr-plain" type="button" onClick={() => update(initial)}>
              <RotateCcw size={14} />
              Reset inputs
            </button>
            <button type="submit" className="mr-main">
              {spec.action}
              <ArrowRight size={15} />
            </button>
          </div>
        </form>
        <div className="mr-result">
          <b>{spec.resultLabel}</b>
          <output aria-label={spec.resultLabel}>{answer}</output>
          <p>{label}</p>
        </div>
      </div>
      {history.length > 0 && (
        <div className="mr-history">
          <div className="mr-row">
            <b>
              <History size={15} /> Recent results
            </b>
            <button type="button" className="mr-plain" onClick={() => set([])}>
              Clear
            </button>
          </div>
          {history.map((entry, i) => (
            <button type="button" key={i} title="Use these values" onClick={() => update(entry.values)}>
              <span>{numbers.map((f) => f.label + ' ' + (entry.values[f.id] || '0')).join(' · ')}</span>
              <b>{entry.answer}</b>
              <RotateCcw size={13} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}
