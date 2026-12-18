import { useState } from 'react'
import { ArrowRight, CheckCircle2, Clock, Download, LockKeyhole, Pencil, RotateCcw } from 'lucide-react'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import type { ProjectModule, User } from '../types'
import type { DeliveryAction, DexState, Send } from './types'
import { canReturn, delivery, deployed, nextAction, pendingApproval, steps } from './workflow'
import { NextDeadline, RequestPlan } from './ExpectedTimeline'
import { milestones, priorities, schedule } from './planning'

type Props = { module: ProjectModule; state: DexState; send: Send; busy: boolean }
const when = (date: string) =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const prompts = {
  development:
    'Build the approved screens and process flow. Send the build to QA when the changes are ready.',
  qa: 'Check each requirement against the build. Pass QA or describe what needs to change.',
  staging:
    'Deploy the tested build to staging, then record it here. Return issues to development for another QA cycle.',
  production:
    'Verify staging. Return issues to development or record the production release once live checks pass.',
}

function History({ state }: { state: DexState }) {
  return (
    <section className="dx-box">
      <h3>
        <Clock /> Delivery history
      </h3>
      {!state.history.length && <p>Submissions, QA results and release records will appear here.</p>}
      {state.history
        .slice()
        .reverse()
        .map((entry, i) => (
          <article key={i}>
            <strong>{delivery[entry.action].past}</strong>
            <small>
              {entry.author} · UI v{state.designs.find((d) => d.id === entry.designId)?.version} ·{' '}
              {when(entry.at)}
            </small>
            {entry.text && <p>{entry.text}</p>}
          </article>
        ))}
    </section>
  )
}

export function Delivery({
  state,
  module,
  user,
  send,
  busy,
  onDesign,
  onJourney,
  onTasks,
  onRequirements,
}: Props & {
  user: User
  onDesign: () => void
  onTasks: () => void
  onJourney: () => void
  onRequirements: () => void
}) {
  const [error, fail] = useState('')
  const [step, choose] = useState<DeliveryAction>()
  const { stage } = state
  const next = nextAction[stage]
  const allowed = (id: string | undefined | null) => !id || user.role === 'owner' || user.id === id
  const canMove = allowed(
    stage === 'development' ? module.developerId : stage === 'qa' ? module.qaId : null,
  )
  const design = state.designs.at(-1)
  const signoff = design?.feedback.find((f) => f.kind === 'approve')
  const last = state.history.at(-1)
  const plan = schedule(state)
  const release = step === 'stage' || step === 'release'
  function start(action?: DeliveryAction) {
    fail('')
    choose(action)
  }
  return (
    <div className="dx-split">
      <div className="dx-stack">
        <section className="dx-box">
          {pendingApproval(stage) ? (
            <>
              <h3>
                <LockKeyhole /> Awaiting UI sign-off
              </h3>
              <p>Development starts when the reviewer approves the current design and process flow.</p>
              <button className="secondary dx-more" onClick={onDesign}>
                View UI &amp; flow <ArrowRight />
              </button>
            </>
          ) : deployed(stage) ? (
            <>
              <h3>
                <CheckCircle2 /> Released to production
              </h3>
              <p>
                {stage === 'complete'
                  ? 'The module is complete.'
                  : 'Document the final user journey to complete this module.'}
              </p>
              <button className="primary dx-more" onClick={onJourney}>
                Open user journey <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <div className="dx-row">
                <h3>{steps[stage]}</h3>
                <button className="text-link" onClick={onTasks}>
                  Open tasks <ArrowRight size={14} />
                </button>
              </div>
              <p>{prompts[stage as keyof typeof prompts]}</p>
              <NextDeadline state={state} onClick={onRequirements} />
              {last?.action === 'return' && last.designId === design?.id && (
                <p className="dx-notice">Changes requested · {last.text}</p>
              )}
              {!canMove && (
                <p>
                  Waiting for the assigned {stage === 'qa' ? 'QA lead' : 'developer'} or Account Holder.
                </p>
              )}
              <div className="dx-actions dx-more">
                {canReturn(stage) && (
                  <button
                    className="secondary"
                    disabled={busy || !allowed(module.qaId)}
                    onClick={() => start('return')}
                  >
                    <RotateCcw />
                    Return to development
                  </button>
                )}
                {next && (
                  <button className="primary" disabled={busy || !canMove} onClick={() => start(next)}>
                    {delivery[next].label}
                    <ArrowRight />
                  </button>
                )}
              </div>
            </>
          )}
        </section>
        {design && signoff && (
          <section className="dx-box">
            <div className="dx-row">
              <h3>Approved design · v{design.version}</h3>
              <button className="text-link" onClick={onDesign}>
                Open design
              </button>
            </div>
            <p>{design.title}</p>
            <small>
              Signed off by {signoff.author} · {when(signoff.at)}
            </small>
            <article>
              <strong>Process flow</strong>
              <p>{design.flow}</p>
            </article>
            {state.requirements.map((row) => (
              <article key={row.id}>
                <strong>{row.title}</strong>
                <RequestPlan row={row} release={plan.release} />
                <p>{row.details}</p>
              </article>
            ))}
          </section>
        )}
      </div>
      <History state={state} />
      {step && (
        <Modal
          title={delivery[step].label}
          onClose={() => {
            if (!busy) start()
          }}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const text = String(new FormData(e.currentTarget).get('notes') ?? '').trim()
              if (step === 'return' && !text) {
                fail('Describe what needs to be fixed.')
                return
              }
              try {
                await send({ action: 'deliver', step, text })
                start()
              } catch (reason) {
                fail(errorMessage(reason))
              }
            }}
          >
            {release && (
              <p>
                This records a deployment already performed by your team. It does not run a deployment.
              </p>
            )}
            <label>
              {step === 'return'
                ? 'Changes needed'
                : step === 'pass'
                  ? 'QA results'
                  : release
                    ? 'Release notes'
                    : 'Developer notes'}
              <textarea
                data-focus
                rows={5}
                maxLength={4000}
                name="notes"
                required={step === 'return'}
                placeholder={
                  release
                    ? 'Build version, environment URL and verification results'
                    : 'Add details for the next person…'
                }
              />
            </label>
            {release && (
              <label className="dx-check">
                <input type="checkbox" required />I confirm the build is deployed to{' '}
                {step === 'stage' ? 'staging' : 'production'}.
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <button type="button" className="secondary" disabled={busy} onClick={() => start()}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {delivery[step].label}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </div>
  )
}

function exportJourney(module: ProjectModule, state: DexState) {
  const design = state.designs.at(-1)!
  const signoff = design.feedback.find((f) => f.kind === 'approve')!
  const text = [
    module.name,
    module.description,
    state.timeline &&
      milestones.some(([key]) => state.timeline?.[key]) &&
      [
        'Expected timeline',
        ...milestones.map(
          ([key, label]) => state.timeline?.[key] && label + ' · ' + state.timeline[key],
        ),
      ]
        .filter(Boolean)
        .join('\n'),
    'Requirements',
    ...state.requirements.map((r, i) =>
      [
        i + 1 + '. ' + r.title,
        [
          state.stakeholders.find((s) => s.id === r.stakeholderId)?.name,
          priorities[r.priority ?? 'normal'] + ' priority',
          r.neededBy && 'Needed by ' + r.neededBy,
        ]
          .filter(Boolean)
          .join(' · '),
        r.details,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    'UI v' + design.version + ' · ' + design.title,
    design.notes,
    design.url,
    'Process flow',
    design.flow,
    'Approved by ' + signoff.author + ' · ' + when(signoff.at),
    'Delivery history',
    ...state.history.map((e) =>
      [delivery[e.action].past, e.author, when(e.at), e.text].filter(Boolean).join(' · '),
    ),
    'User journey',
    state.journey,
  ]
    .filter(Boolean)
    .join('\n\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  link.download = module.slug + '-journey.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function Journey({ module, state, send, busy }: Props) {
  const [draft, setDraft] = useState<string>()
  const [error, fail] = useState('')
  const design = state.designs.at(-1)
  async function save(finish: boolean) {
    fail('')
    try {
      if (finish) await send({ action: 'deliver', step: 'finish', text: '' })
      else await send({ action: 'journey', text: draft!.trim() })
      setDraft(undefined)
    } catch (reason) {
      fail(errorMessage(reason))
    }
  }
  if (!deployed(state.stage))
    return (
      <section className="dx-box dx-empty">
        <LockKeyhole />
        <h3>Document the final user journey</h3>
        <p>
          After the production release, use the approved flow to document the live module and export the
          handoff.
        </p>
      </section>
    )
  return (
    <div className="dx-split">
      <section className="dx-box">
        <div className="dx-row">
          <h3>User journey</h3>
          {state.journey && (
            <button className="secondary" onClick={() => exportJourney(module, state)}>
              <Download /> Export documentation
            </button>
          )}
        </div>
        {!state.journey && (
          <p>
            Describe who uses this module, their starting point, the steps they take, exceptions and the
            final outcome.
          </p>
        )}
        {state.journey && <p>{state.journey}</p>}
        <div className="dx-actions dx-more">
          <button
            className="secondary"
            onClick={() => {
              fail('')
              setDraft(state.journey || '')
            }}
          >
            <Pencil />
            {state.journey ? 'Edit journey' : 'Write journey'}
          </button>
          {state.stage === 'journey' && state.journey && (
            <button className="primary" disabled={busy} onClick={() => void save(true)}>
              Complete module
            </button>
          )}
          {state.stage === 'complete' && (
            <span className="dx-success">
              <CheckCircle2 size={16} /> Module complete
            </span>
          )}
        </div>
        {error && draft === undefined && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      <History state={state} />
      {draft !== undefined && (
        <Modal
          wide
          title="Document the user journey"
          onClose={() => {
            if (!busy) setDraft(undefined)
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void save(false)
            }}
          >
            {!draft && (
              <button
                className="text-link"
                type="button"
                onClick={() =>
                  setDraft(
                    [
                      'User and goal',
                      module.description,
                      'Starting point',
                      '',
                      'Steps',
                      design?.flow,
                      'Exceptions and recovery',
                      '',
                      'Outcome',
                    ].join('\n\n'),
                  )
                }
              >
                Start from approved flow
              </button>
            )}
            <label>
              User journey
              <textarea
                data-focus
                required
                value={draft}
                maxLength={30000}
                rows={14}
                onChange={(e) => setDraft(e.target.value)}
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                Cancel
              </button>
              <button className="primary" disabled={!draft.trim() || busy}>
                Save journey
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </div>
  )
}
