import type { CSSProperties } from 'react'
import { Monitor } from 'lucide-react'
import { contrast, readable } from '../../plugins/style-utils'
import { parseSpec, type AppSpec } from './spec'
import Tracker from './Tracker'
import Survey from './Survey'
import Calculator from './Calculator'
import './runtime.css'

const apps = { tracker: Tracker, calculator: Calculator, form: Survey }

export function MakeApp({ spec, resetKey = 0 }: { spec: AppSpec; resetKey?: number }) {
  let safe: AppSpec
  try {
    safe = parseSpec(spec)
  } catch (e) {
    return (
      <div role="alert" className="mr-error">
        {e instanceof Error ? e.message : 'Check the app definition.'}
      </div>
    )
  }
  const App = apps[safe.kind]
  const palette = {
    '--mr-accent': safe.accent,
    '--mr-link': readable(safe.accent, '#ffffff', 5.2),
    '--mr-on': contrast(safe.accent, '#ffffff') >= 4.5 ? '#ffffff' : '#070812',
  } as CSSProperties
  return (
    <section className="mr-runtime" aria-label={safe.title} style={palette}>
      <div className="mr-body">
        <App spec={safe} key={resetKey + JSON.stringify(safe)} />
        <small className="mr-local">
          <Monitor size={13} />
          Preview only. Changes stay here until you reset or leave.
        </small>
      </div>
    </section>
  )
}
