import { describe, expect, it } from 'vitest'
import { actualDates, schedule, timelineError, validDay } from './planning'
import type { Design, DexState, LogEntry } from './types'
import { localToday } from '../views/dates'
import { canReturn } from './workflow'

const at = '2028-03-04T13:00:00Z'
const recorded = localToday(new Date(at))
const design: Design = {
  title: 'Checkout',
  version: 1,
  id: 'v1',
  notes: '',
  flow: 'Pay',
  url: '',
  files: [],
  feedback: [{ kind: 'approve', author: 'Jo', internal: false, at, text: '' }],
}
const pass: LogEntry = { action: 'pass', author: 'Kai', at, designId: 'v1', text: '' }
const state: DexState = {
  version: 1,
  stage: 'discovery',
  stakeholders: [],
  requirements: [],
  designs: [],
  review: null,
  history: [],
  journey: '',
  timeline: {
    startDate: '2028-02-28',
    designDate: '2028-02-29',
    qaDate: '2028-03-04',
    targetDate: '2028-03-12',
  },
}

describe('Dex timeline', () => {
  it('accepts partial plans and same-day milestones and checks order across omitted dates', () => {
    expect(timelineError({})).toBe('')
    expect(timelineError({ targetDate: '2028-02-29' })).toBe('')
    expect(timelineError({ startDate: '2028-02-29', qaDate: '2028-02-29' })).toBe('')
    expect(timelineError({ startDate: '2028-03-04', targetDate: '2028-03-01' })).toContain(
      'Target release',
    )
    expect(validDay('0000-01-01')).toBe(false)
    expect(validDay('2027-02-29')).toBe(false)
    expect(validDay('2028-2-09')).toBe(false)
  })

  it('reflects the nearest outstanding milestone, including today and overdue dates', () => {
    expect(schedule(state, '2028-02-27').next?.key).toBe('startDate')
    expect(schedule(state, '2028-02-29').next?.relative).toBe('Today')
    expect(schedule(state, '2028-03-01').next?.relative).toBe('1 day overdue')
    expect(schedule({ ...state, designs: [design], stage: 'qa' }, '2028-03-03').next?.relative).toBe(
      'Tomorrow',
    )
    expect(schedule({ ...state, timeline: undefined }).items).toEqual([])
  })

  it('does not use a previous approval or pass for the next revision or after a staging return', () => {
    const staged: DexState = {
      ...state,
      designs: [design],
      stage: 'production',
      history: [pass, { ...pass, action: 'stage' }],
    }
    expect(actualDates(staged)).toEqual({ designDate: recorded, qaDate: recorded })
    expect(canReturn(staged.stage)).toBe(true)
    const returned: DexState = {
      ...staged,
      stage: 'development',
      history: [...staged.history, { ...pass, action: 'return' }],
    }
    expect(actualDates(returned)).toEqual({ designDate: recorded })
    expect(schedule(returned).next?.key).toBe('qaDate')
    const revised: DexState = {
      ...returned,
      stage: 'review',
      designs: [design, { ...design, id: 'v2', feedback: [] }],
    }
    expect(actualDates(revised)).toEqual({})
    expect(schedule(revised).next?.key).toBe('designDate')
  })

  it('flags only requests needed before release and uses the recorded date once shipped', () => {
    const requests = ['2028-03-11', '2028-03-12', undefined].map((neededBy, i) => ({
      id: String(i),
      title: 'Pay',
      stakeholderId: 's1',
      details: '',
      evidence: '',
      files: [],
      neededBy,
    }))
    const ready: DexState = {
      ...state,
      requirements: requests,
      designs: [design],
      stage: 'production',
      history: [pass],
    }
    expect(schedule(ready).conflicts).toEqual([requests[0]])
    const shipped: DexState = {
      ...ready,
      stage: 'journey',
      history: [pass, { ...pass, action: 'release' }],
    }
    expect(schedule(shipped).release).toBe(recorded)
    expect(schedule(shipped).conflicts).toEqual([])
    expect(schedule(shipped).next).toBeUndefined()
    expect(canReturn(shipped.stage)).toBe(false)
  })
})
