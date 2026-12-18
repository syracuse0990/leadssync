import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, request } from '../api'
import { errorMessage } from '../workspace'
import { readExample, changeExample } from './demo'
import type { DexAction, DexResult, DexState, Send } from './types'

export function useDex(moduleId: string, demo: boolean, author: string) {
  const [state, setState] = useState<DexState>()
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [problem, fail] = useState('')
  const saving = useRef(false)
  const sequence = useRef(0)
  const path = 'modules/' + moduleId + '/dex'
  const refresh = useCallback(async () => {
    if (saving.current) return
    const ticket = ++sequence.current
    setLoading(true)
    try {
      const response = demo ? readExample(moduleId) : await request<DexState>(path)
      if (ticket !== sequence.current) return
      setState(response)
      fail('')
    } catch (e) {
      if (ticket === sequence.current) {
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setState(undefined)
        fail(errorMessage(e))
      }
    } finally {
      if (ticket === sequence.current) setLoading(false)
    }
  }, [moduleId, demo, path])
  useEffect(() => {
    void refresh()
    const watch = () => {
      if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]'))
        void refresh()
    }
    document.addEventListener('visibilitychange', watch)
    const interval = setInterval(watch, 15000)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', watch)
    }
  }, [refresh])
  async function save(action: DexAction | { action: 'simulate' }): Promise<DexResult> {
    if (!state || saving.current) throw Error('Wait for the current change to finish.')
    saving.current = true
    sequence.current++
    setBusy(true)
    setLoading(false)
    let reload = false
    try {
      if (!demo && action.action === 'simulate') throw Error('Only reviewers can sign off.')
      const result = demo
        ? await changeExample(moduleId, state.version, author, action)
        : await request<DexResult>(path, 'POST', { ...action, version: state.version })
      setState(result.state)
      fail('')
      return result
    } catch (e) {
      reload = e instanceof ApiError && e.status === 409
      throw e
    } finally {
      setBusy(false)
      saving.current = false
      if (reload) void refresh()
    }
  }
  const send: Send = save
  return {
    state,
    problem,
    loading,
    busy,
    send,
    refresh,
    simulate: () => void save({ action: 'simulate' }).catch((e) => fail(errorMessage(e))),
  }
}
