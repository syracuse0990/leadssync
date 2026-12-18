import { useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpenText,
  Check,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  PanelsTopLeft,
  RefreshCw,
  Rocket,
  Settings,
  Workflow,
} from 'lucide-react'
import type { Project, ProjectModule, Snapshot, Task } from '../types'
import { Avatar } from '../shared'
import { ModuleSummary } from '../modules/ModuleSummary'
import { Requirements } from './Requirements'
import { NextDeadline } from './ExpectedTimeline'
import { DesignReview } from './DesignReview'
import { Delivery, Journey } from './Delivery'
import { useDex } from './useDex'
import { deployed, steps, stepOrder } from './workflow'
import type { DexState } from './types'
import './dex.css'

const tabs = {
  Summary: LayoutDashboard,
  Requirements: ClipboardList,
  'UI & flow': PanelsTopLeft,
  Delivery: Rocket,
  Tasks: ListChecks,
  'User journey': BookOpenText,
}
type Tab = keyof typeof tabs

type Props = {
  project: Project
  module: ProjectModule
  data: Snapshot
  demo: boolean
  settings: () => void
  open: (task: Task) => void
  children: ReactNode
}

function next(state: DexState): { tab: Tab; label: string; hint: string } {
  switch (state.stage) {
    case 'discovery':
      if (!state.stakeholders.length)
        return {
          tab: 'Requirements',
          label: 'Start requirements',
          hint: 'Identify who needs this module and what problem it solves.',
        }
      if (!state.requirements.length)
        return {
          tab: 'Requirements',
          label: 'Add requirements',
          hint: 'Gather requests and evidence from your stakeholders.',
        }
      return {
        tab: 'UI & flow',
        label: state.designs.length ? 'Revise UI' : 'Document UI',
        hint: 'Illustrate the interface and the steps a user takes.',
      }
    case 'review':
      if (state.designs.at(-1)?.feedback.some((f) => f.kind === 'changes'))
        return {
          tab: 'UI & flow',
          label: 'Review feedback',
          hint: 'Changes requested. Publish a revision for approval.',
        }
      return {
        tab: 'UI & flow',
        label: 'Open review',
        hint: state.review
          ? 'Waiting for the reviewer to accept the design and flow.'
          : 'Share the current revision for stakeholder sign-off.',
      }
    case 'development':
      return {
        tab: 'Delivery',
        label: 'Open development',
        hint: 'Implement the approved UI and send the build to QA.',
      }
    case 'qa':
      return {
        tab: 'Delivery',
        label: 'Review build',
        hint: 'Verify the requirements and return any issues to development.',
      }
    case 'staging':
      return {
        tab: 'Delivery',
        label: 'Record staging',
        hint: 'QA passed. Deploy to staging and record the result.',
      }
    case 'production':
      return {
        tab: 'Delivery',
        label: 'Record release',
        hint: 'Confirm staging checks and record the production release.',
      }
    case 'journey':
      return {
        tab: 'User journey',
        label: 'Write documentation',
        hint: 'Document the production flow to finish the module.',
      }
    case 'complete':
      return {
        tab: 'User journey',
        label: 'View documentation',
        hint: 'The module has shipped and its user journey is documented.',
      }
  }
}

function Milestones({ state, go }: { state: DexState; go: (tab: Tab) => void }) {
  const current = stepOrder.indexOf(state.stage)
  const action = next(state)
  return (
    <section className="dx-milestones" aria-label="Workflow progress">
      <ol>
        {stepOrder.slice(0, -1).map((key, i) => {
          const tab =
            key === 'discovery'
              ? 'Requirements'
              : key === 'review'
                ? 'UI & flow'
                : key === 'journey'
                  ? 'User journey'
                  : 'Delivery'
          return (
            <li key={key} data-done={i < current}>
              <button
                type="button"
                aria-label={'Go to ' + steps[key]}
                aria-current={i === current ? 'step' : undefined}
                onClick={() => go(tab)}
              >
                <span>{i < current ? <Check size={14} /> : i + 1}</span>
                {steps[key]}
              </button>
            </li>
          )
        })}
      </ol>
      <div className="dx-row">
        <p>
          <strong>{steps[state.stage]}</strong>
          {action.hint}
        </p>
        <button className="primary" onClick={() => go(action.tab)}>
          {action.label}
          <ArrowRight />
        </button>
      </div>
    </section>
  )
}

export function DexModule({ project, module, data, demo, settings, open, children }: Props) {
  const [tab, go] = useState<Tab>('Summary')
  const { state, busy, loading, send, problem, refresh, simulate } = useDex(
    module.id,
    demo,
    data.user.name,
  )
  const shared = state && { state, busy, send, module }
  const leads = [
    ['Business analyst', module.analystId],
    ['Developer', module.developerId],
    ['QA lead', module.qaId],
  ] as const
  return (
    <>
      <header className="dx-header">
        <div className="dx-row">
          <div className="dx-title">
            <h1 title={module.name}>{module.name}</h1>
            <span>
              <Workflow size={14} /> Dex
            </span>
          </div>
          <div className="dx-actions">
            <button
              className="icon-btn"
              title="Refresh workflow"
              aria-label="Refresh workflow"
              disabled={busy || loading}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} />
            </button>
            <button className="secondary" aria-label="Module settings" onClick={settings}>
              <Settings />
              <span>Module settings</span>
            </button>
          </div>
        </div>
        <nav aria-label="Module workflow">
          {(Object.keys(tabs) as Tab[]).map((key) => {
            const Icon = tabs[key]
            return (
              <button key={key} aria-pressed={tab === key} onClick={() => go(key)}>
                <Icon size={16} />
                {key}
              </button>
            )
          })}
        </nav>
      </header>
      {problem && (
        <button className="connection" onClick={() => void refresh()}>
          {problem} Click to retry.
        </button>
      )}
      {tab === 'Tasks' ? (
        children
      ) : !state || !shared ? (
        <div className="section-area" role="status">
          {!problem && 'Opening module…'}
        </div>
      ) : (
        <div className="dx-body" key={tab}>
          {tab === 'Summary' && (
            <>
              {module.description && <p className="dx-description">{module.description}</p>}
              <Milestones state={state} go={go} />
              <div className="dx-roles">
                {leads.map(([role, id]) => {
                  const member = data.members.find((m) => m.id === id)
                  return (
                    <button key={role} type="button" onClick={settings}>
                      <Avatar member={member} size={31} />
                      <span>
                        <small>{role}</small>
                        <strong>{member?.name ?? 'Unassigned'}</strong>
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="dx-counts">
                <NextDeadline state={state} onClick={() => go('Requirements')} />
                <button onClick={() => go('Requirements')}>
                  {state.stakeholders.length}{' '}
                  {state.stakeholders.length === 1 ? 'stakeholder' : 'stakeholders'}
                </button>
                <button onClick={() => go('Requirements')}>
                  {state.requirements.length}{' '}
                  {state.requirements.length === 1 ? 'requirement' : 'requirements'}
                </button>
                <button onClick={() => go('UI & flow')}>
                  {state.designs.length} {state.designs.length === 1 ? 'UI revision' : 'UI revisions'}
                </button>
                {deployed(state.stage) && (
                  <button onClick={() => go('User journey')}>View journey</button>
                )}
              </div>
              <ModuleSummary data={data} project={project} module={module} open={open} />
            </>
          )}
          {tab === 'Requirements' && (
            <Requirements
              {...shared}
              demo={demo}
              moduleId={module.id}
              onDesign={() => go('UI & flow')}
            />
          )}
          {tab === 'UI & flow' && (
            <DesignReview
              {...shared}
              onRequirements={() => go('Requirements')}
              demo={demo}
              moduleId={module.id}
              onDemoApprove={demo ? simulate : undefined}
            />
          )}
          {tab === 'Delivery' && (
            <Delivery
              {...shared}
              onRequirements={() => go('Requirements')}
              user={data.user}
              onDesign={() => go('UI & flow')}
              onTasks={() => go('Tasks')}
              onJourney={() => go('User journey')}
            />
          )}
          {tab === 'User journey' && <Journey {...shared} />}
        </div>
      )}
    </>
  )
}
