import type { DeliveryAction, Stage } from './types'

export const steps = {
  discovery: 'Requirements',
  review: 'UI sign-off',
  development: 'Development',
  qa: 'QA testing',
  staging: 'Staging',
  production: 'Production',
  journey: 'User journey',
  complete: 'Complete',
} satisfies Record<Stage, string>
export const stepOrder = Object.keys(steps) as Stage[]
export const delivery: Record<DeliveryAction, { label: string; past: string; to: Stage }> = {
  submit: { label: 'Send to QA', past: 'Submitted for QA', to: 'qa' },
  return: { label: 'Return to development', past: 'Returned to development', to: 'development' },
  pass: { label: 'Pass QA', past: 'QA passed', to: 'staging' },
  stage: { label: 'Record staging deployment', past: 'Deployed to staging', to: 'production' },
  release: { label: 'Record production deployment', past: 'Deployed to production', to: 'journey' },
  finish: { label: 'Complete module', past: 'Module completed', to: 'complete' },
}

export const nextAction: Partial<Record<Stage, DeliveryAction>> = {
  development: 'submit',
  qa: 'pass',
  staging: 'stage',
  production: 'release',
  journey: 'finish',
}
export const pendingApproval = (stage: Stage) => stage === 'review' || stage === 'discovery'
export const deployed = (stage: Stage) => stage === 'journey' || stage === 'complete'
export const canReturn = (stage: Stage) =>
  stage === 'qa' || stage === 'staging' || stage === 'production'
