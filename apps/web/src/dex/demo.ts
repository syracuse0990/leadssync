import { demoMetadata } from './Files'
import { delivery, canReturn, deployed, nextAction, pendingApproval } from './workflow'
import { timelineError, validDay } from './planning'
import type { DexAction, DexState } from './types'

const storageKey = (id: string) => 'leadssync.demo.dex.' + id

export function readExample(id: string): DexState {
  const value = localStorage.getItem(storageKey(id))
  return value
    ? JSON.parse(value)
    : {
        version: 0,
        stage: 'discovery',
        stakeholders: [],
        requirements: [],
        designs: [],
        review: null,
        history: [],
        journey: '',
      }
}

// Only the browser demo supports simulated approval. It never creates an external link.
export async function changeExample(
  id: string,
  version: number,
  author: string,
  action: DexAction | { action: 'simulate' },
) {
  const state = readExample(id)
  const at = new Date().toISOString()
  const latest = state.designs.at(-1)
  const changed = () => {
    if (readExample(id).version !== version)
      throw Error('This example changed in another tab. Refresh and try again.')
  }
  changed()
  if (
    ['stakeholder', 'removeStakeholder', 'requirement', 'removeRequirement'].includes(action.action) &&
    !pendingApproval(state.stage)
  )
    throw Error('Requirements are locked after design approval.')
  switch (action.action) {
    case 'timeline': {
      if (deployed(state.stage)) throw Error('The timeline is locked after release.')
      const issue = timelineError(action.timeline)
      if (issue) throw Error(issue)
      state.timeline = action.timeline
      break
    }
    case 'stakeholder': {
      const row = {
        id: action.id ?? crypto.randomUUID(),
        kind: action.kind,
        name: action.name,
        contact: action.contact,
        need: action.need,
      }
      if (action.id) state.stakeholders = state.stakeholders.map((s) => (s.id === row.id ? row : s))
      else state.stakeholders.push(row)
      state.stage = 'discovery'
      break
    }
    case 'removeStakeholder':
      if (state.requirements.some((r) => r.stakeholderId === action.id))
        throw Error('This stakeholder has requirements.')
      state.stakeholders = state.stakeholders.filter((s) => s.id !== action.id)
      state.stage = 'discovery'
      break
    case 'requirement': {
      const { stakeholderId, title, details, evidence, fileIds, neededBy, priority } = action
      if (neededBy && !validDay(neededBy)) throw Error('Enter a valid needed-by date.')
      const row = {
        id: action.id ?? crypto.randomUUID(),
        stakeholderId,
        neededBy,
        priority: priority ?? 'normal',
        title,
        details,
        evidence,
        files: await Promise.all(fileIds.map(demoMetadata)),
      }
      if (action.id) state.requirements = state.requirements.map((r) => (r.id === row.id ? row : r))
      else state.requirements.push(row)
      state.stage = 'discovery'
      break
    }
    case 'removeRequirement':
      state.requirements = state.requirements.filter((r) => r.id !== action.id)
      state.stage = 'discovery'
      break
    case 'design': {
      if (!state.requirements.length) throw Error('Add a requirement first.')
      const { title, notes, flow, url, fileIds } = action
      state.designs.push({
        id: crypto.randomUUID(),
        version: state.designs.length + 1,
        title,
        notes,
        flow,
        url,
        files: await Promise.all(fileIds.map(demoMetadata)),
        feedback: [],
      })
      state.stage = 'review'
      break
    }
    case 'comment':
      latest?.feedback.push({ author, kind: 'comment', text: action.text, internal: true, at })
      break
    case 'simulate':
      if (!latest || state.stage !== 'review') throw Error('Add a design for review first.')
      latest.feedback.push({
        author: 'Demo reviewer',
        kind: 'approve',
        text: 'Simulated approval of the UI and process flow.',
        internal: false,
        at,
      })
      state.stage = 'development'
      break
    case 'deliver': {
      const { step, text } = action
      if (step === 'return' ? !canReturn(state.stage) || !text.trim() : nextAction[state.stage] !== step)
        throw Error('Check the current stage.')
      if (step === 'finish' && !state.journey.trim()) throw Error('Document the journey first.')
      state.history.push({ action: step, text, at, author, designId: latest!.id })
      state.stage = delivery[step].to
      break
    }
    case 'journey':
      state.journey = action.text
      break
    default:
      throw Error('Sign in to share a design.')
  }
  changed()
  state.version++
  localStorage.setItem(storageKey(id), JSON.stringify(state))
  return { state }
}
