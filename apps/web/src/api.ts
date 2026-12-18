import type { Snapshot } from './types'

export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function request<T = void>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const result = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-LeadsSync': '1' },
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
  })
  const json = result.headers.get('content-type')?.includes('application/json')
    ? await result.json()
    : null
  if (!result.ok)
    throw new ApiError(
      json?.error || 'Could not complete this request. Please try again.',
      result.status,
    )
  if (!json && method === 'GET') throw new ApiError('The workspace service is unavailable.', 503)
  return json as T
}

export async function currentWorkspace() {
  try {
    return await request<Snapshot>('workspace')
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null
    throw err
  }
}
