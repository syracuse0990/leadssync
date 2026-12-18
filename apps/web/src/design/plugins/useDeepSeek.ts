import { useEffect, useState } from 'react'
import { request } from '../../api'

// Screenshots in these tools are references for structured output, never image generation.
export function useDeepSeek(fileId: string, enabled = true) {
  const [status, setStatus] = useState<'checking' | 'ready' | 'missing' | 'error'>('checking')
  useEffect(() => {
    if (!enabled) return
    let active = true
    void request<{ deepseek: boolean }>('design/ai')
      .then(({ deepseek }) => {
        if (active) setStatus(deepseek ? 'ready' : 'missing')
      })
      .catch(() => {
        if (active) setStatus('error')
      })
    return () => {
      active = false
    }
  }, [enabled])
  const ready = enabled && status === 'ready'
  const notice = {
    checking: 'Checking DeepSeek Flash availability…',
    ready: '',
    missing: 'DeepSeek Flash is unavailable for this workspace.',
    error: 'Couldn’t check DeepSeek Flash availability. Reopen this tool to retry.',
  }[status]
  function draft<T>(
    operation: 'generate' | 'motion' | 'make' | 'frame',
    brief: { prompt: string } & Record<string, unknown>,
  ) {
    if (!ready) throw Error(notice || 'Sign in to generate a draft.')
    return request<T>('design/files/' + fileId + '/' + operation, 'POST', {
      ...brief,
      provider: 'deepseek',
    })
  }
  return { ready, notice, draft }
}
