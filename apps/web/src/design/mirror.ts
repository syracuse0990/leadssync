import { useEffect, useRef, useState } from 'react'
import { request, ApiError } from '../api'
import type { PreviewLink } from '../routes'
import { routePath } from '../routes'
export type Screen = { page: string; frame: string }

export function previewURL(file: string, demo: boolean, preview: PreviewLink) {
  return (
    location.origin +
    routePath(demo ? 'demo/app/design' : 'app/design', undefined, undefined, {
      kind: 'files',
      id: file,
      preview,
    })
  )
}

function endpoint(file: string, room: string) {
  return 'design/files/' + file + '/mirror/' + room
}
export function useBroadcast(file: string, demo: boolean, page: string, frame: string, room?: string) {
  const [problem, report] = useState('')
  // Serialize changes so a late PUT cannot undo a newer selection or Stop.
  const outgoing = useRef(Promise.resolve())
  useEffect(() => {
    if (!room || !frame) return
    const path = endpoint(file, room)
    let active = true
    const publish = async () => {
      if (!active) return
      try {
        const payload = { page, frame }
        if (demo) localStorage.setItem(path, JSON.stringify({ ...payload, time: Date.now() }))
        else await request(path, 'PUT', payload)
        if (active) report('')
      } catch {
        if (active) report('The link opens this screen. Live follow is reconnecting.')
      }
    }
    const update = () => {
      outgoing.current = outgoing.current.then(publish)
    }
    update()
    const timer = setInterval(update, 7500)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [room, file, demo, frame, page])
  useEffect(() => {
    if (!room) return
    const path = endpoint(file, room)
    return () => {
      if (demo) {
        try {
          localStorage.removeItem(path)
        } catch {
          /* optional */
        }
      } else
        outgoing.current = outgoing.current.then(async () => {
          await request(path, 'DELETE').catch(() => {
            /* Automatic expiry after 25s */
          })
        })
    }
  }, [demo, room, file])
  return problem
}
export function useFollow(file: string, demo: boolean, room?: string) {
  const [screen, next] = useState<Screen>()
  const [following, toggle] = useState(!!room)
  const [available, online] = useState<boolean>()
  useEffect(() => {
    if (!room || !following) return
    let active = true,
      busy = false
    const path = endpoint(file, room)
    async function read() {
      if (!active || document.hidden || busy) return
      busy = true
      try {
        const stored = demo ? JSON.parse(localStorage.getItem(path) ?? 'null') : null
        const item: Screen | null = demo
          ? stored?.time > Date.now() - 25000
            ? stored
            : null
          : (await request<{ screen: Screen | null }>(path)).screen
        if (!active) return
        online(!!item)
        if (item) next((prev) => (prev?.page === item.page && prev.frame === item.frame ? prev : item))
      } catch (e) {
        if (active) online(false)
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) active = false
      } finally {
        busy = false
      }
    }
    void read()
    const timer = setInterval(() => void read(), 1200)
    document.addEventListener('visibilitychange', read)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [room, following, file, demo])
  return { screen, following, available, toggle: () => toggle((v) => !v) }
}
