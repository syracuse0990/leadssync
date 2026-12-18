import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, request } from '../api'
import { errorMessage } from '../workspace'
import type { LeaveGuard } from '../useAppRoute'
import type { ArtDocument } from './document'
import type { StudioStorage } from './storage'
import { fetchImages, preview, type Images } from './render'
import type { Edit, FileInfo, StudioFile } from './types'
import type { Point } from './engine'

export function useDocument(
  initial: StudioFile,
  doc: ArtDocument,
  storage: StudioStorage,
  guard: LeaveGuard,
) {
  const [scene, set] = useState(doc.scene)
  const [info, update] = useState<FileInfo>(initial)
  const images = useRef<Images>(new Map())
  const [loaded, render] = useState(0)
  const [status, report] = useState('Saved')
  const [failure, problem] = useState('')
  const [lost, revoke] = useState(false)
  const control = useRef({
    serial: 0,
    saved: 0,
    saving: false,
    lastEdit: 0,
    info: initial as FileInfo,
    stopped: false,
  })
  const revised = useCallback(() => {
    const c = control.current
    c.serial++
    c.lastEdit = Date.now()
    set(doc.scene)
    report('Saving…')
  }, [doc])
  function edit(action: Edit) {
    if (doc.edit(action)) revised()
  }
  function undo(redo = false) {
    if (doc.undo(redo)) revised()
  }
  const sync = useCallback(
    async (force = false) => {
      const c = control.current
      if (c.saving || c.stopped) return
      c.saving = true
      const projectId = c.info.designProjectId
      try {
        for (let i = 0; i < 4; i++) {
          let conflict: string | undefined
          if (c.saved !== c.serial) {
            const serial = c.serial
            const content = doc.snapshot()
            const thumbnail = preview(doc.scene, images.current)
            try {
              c.info = await storage.save(c.info, content, thumbnail)
              c.saved = serial
              update(c.info)
              problem('')
              if (c.serial === serial) {
                report('Saved')
                return
              }
              continue
            } catch (e) {
              if (!(e instanceof ApiError && e.status === 409)) throw e
              conflict = e.message
            }
          } else if (force) return
          const latest = await storage.file(c.info.id, c.info.version)
          if (!latest && conflict) throw Error(conflict)
          if (latest) {
            if (latest.archived || latest.designProjectId !== projectId)
              throw new ApiError('File unavailable.', 404)
            doc.merge(latest.content)
            c.info = latest
            update(latest)
            set(doc.scene)
          }
          problem('')
          if (c.saved === c.serial) {
            report('Saved')
            return
          }
        }
        report('Saving…')
      } catch (e) {
        if (e instanceof ApiError && [401, 403, 404, 409].includes(e.status)) {
          c.stopped = true
          revoke(true)
        }
        problem(errorMessage(e))
        report(c.saved === c.serial ? 'Offline' : 'Unsaved')
      } finally {
        c.saving = false
      }
    },
    [doc, storage],
  )
  useEffect(() => {
    let active = true
    void fetchImages(scene, storage, initial.designProjectId, images.current)
      .then(() => {
        if (active) render((n) => n + 1)
      })
      .catch(() => {
        if (active) problem('An image could not load. Check access and try again.')
      })
    return () => {
      active = false
    }
  }, [scene, storage, initial.designProjectId])

  useEffect(() => {
    const c = control.current
    const interval = setInterval(() => {
      if (c.saved === c.serial) {
        if (!document.hidden) void sync()
      } else if (Date.now() - c.lastEdit > 300) void sync()
    }, 2400)
    const visible = () => void sync(document.hidden)
    const before = (event: BeforeUnloadEvent) => {
      if (c.saved !== c.serial) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    const leave = (proceed: () => void) => {
      if (c.saved === c.serial) {
        proceed()
        return
      }
      async function flush() {
        await sync(true)
        for (let i = 0; i < 60 && c.saving; i++) await new Promise((r) => setTimeout(r, 50))
        if (c.serial === c.saved || window.confirm('Changes are still unsaved. Leave and discard them?'))
          proceed()
      }
      void flush()
    }
    guard.current = leave
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('beforeunload', before)
    return () => {
      clearInterval(interval)
      window.removeEventListener('beforeunload', before)
      document.removeEventListener('visibilitychange', visible)
      if (guard.current === leave) guard.current = null
    }
  }, [sync, guard])
  useEffect(() => {
    if (status !== 'Saving…') return
    const id = setTimeout(() => void sync(true), 420)
    return () => clearTimeout(id)
  }, [scene, status, sync])
  return { scene, edit, undo, info, images: images.current, loaded, status, failure, lost, sync }
}

export type Pointer = Point & { id: string; name: string; page: string }
export function usePresence(id: string, page: string, demo: boolean) {
  const cursor = useRef<Point | undefined>(undefined)
  const [peers, set] = useState<Pointer[]>([])
  useEffect(() => {
    if (demo) return
    let pending = false,
      live = true
    async function refresh() {
      if (!live || pending || document.hidden || !cursor.current) return
      pending = true
      try {
        const list = await request<Pointer[]>('design/files/' + id + '/presence', 'POST', {
          page,
          ...cursor.current,
        })
        if (live) set(list.filter((p) => p.page === page))
      } catch {
        if (live) set([])
      } finally {
        pending = false
      }
    }
    const timer = setInterval(() => void refresh(), 1200)
    return () => {
      clearInterval(timer)
      live = false
    }
  }, [demo, id, page])
  return { peers: peers.filter((p) => p.page === page), cursor }
}
