import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '../api'

export type Kind = 'company' | 'group' | 'individual'

export interface Account {
  id: string
  name: string
  kind: Kind
  ownerName: string
  ownerEmail: string
  userCount: number
  projectCount: number
  suspended: boolean
  createdAt: string
}

export interface AccountUser {
  id: string
  name: string
  email: string
  role: 'owner' | 'member'
  verified: boolean
  suspended: boolean
  createdAt: string
}

export interface AuditEvent {
  id: string
  actorName: string
  accountName: string
  action: 'suspended' | 'reactivated'
  createdAt: string
}

export interface Directory {
  accounts: Account[]
  audit: AuditEvent[]
}

export const kindLabels: Record<Kind, string> = {
  company: 'Company',
  group: 'Group',
  individual: 'Individual',
}

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const instant = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function dateLabel(value: string, includeTime = false) {
  return (includeTime ? instant : day).format(new Date(value))
}

export function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : 'An error occurred. Please try again.'
}

// Access changes invalidate previous reads. A slow response must never restore an old access state.
export function useDirectory<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef<Promise<T> | null>(null)
  const refresh = useCallback(async () => {
    const ticket = request<T>(path)
    pending.current = ticket
    setLoading(true)
    setError('')
    try {
      const result = await ticket
      if (ticket === pending.current) setData(result)
    } catch (reason) {
      if (ticket === pending.current) {
        setData(undefined)
        setError(failureMessage(reason))
      }
    } finally {
      if (ticket === pending.current) {
        pending.current = null
        setLoading(false)
      }
    }
  }, [path])

  useEffect(() => {
    void refresh()
    return () => {
      pending.current = null
    }
  }, [refresh])

  return { data, error, loading, refresh }
}
