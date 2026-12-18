import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  readRoute,
  routePath,
  type Route,
  type WorkspaceView,
  type ProjectPath,
  type DesignPath,
} from './routes'

export type LeaveGuard = RefObject<((proceed: () => void) => void) | null>

function currentRoute() {
  return readRoute(new URL(location.href), history.state?.view)
}

// Only routes pushed inside this app get a position. Browser history can then
// be restored while the user decides whether to leave an edited task.
const position = (): number => history.state?.position ?? 0

export function useAppRoute(authenticated: boolean) {
  const [current, setRoute] = useState(currentRoute)
  const route =
    authenticated && current.page === 'demo/app/design'
      ? { ...current, page: 'app/design' as const }
      : authenticated && current.page === 'demo/users'
        ? { ...current, page: 'users' as const }
        : authenticated && current.page === 'demo'
          ? { ...current, page: 'app' as const }
          : current
  const guard: LeaveGuard = useRef(null)
  const confirmed = useRef(false)

  function travel(delta: number) {
    confirmed.current = true
    history.go(delta)
  }

  useLayoutEffect(() => {
    const start = position()
    const path = routePath(route.page, route.taskId, route.scope, route.design)
    // Keep one-time credentials in memory only, never in history.state.
    if (location.pathname + location.search !== path || location.hash) {
      history.replaceState(history.state, '', path)
    }
    function pop() {
      const delta = position() - start
      if (!confirmed.current && guard.current && delta) {
        history.go(-delta)
        guard.current(() => travel(delta))
        return
      }
      confirmed.current = false
      if (delta || location.pathname + location.search !== path || location.hash)
        setRoute(currentRoute())
    }
    function legacyLink() {
      if (location.hash) pop()
    }
    window.addEventListener('hashchange', legacyLink)
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('hashchange', legacyLink)
      window.removeEventListener('popstate', pop)
    }
  }, [route.page, route.taskId, route.scope, route.design, current])

  function change(
    page: Route,
    replace = false,
    view?: WorkspaceView,
    taskId?: string,
    scope?: ProjectPath,
    design?: DesignPath,
  ) {
    const next = routePath(page, taskId, scope, design)
    const reuse = replace || !!route.token
    const state = {
      view,
      position: position() + (reuse ? 0 : 1),
      taskOrigin: !!taskId && (!reuse || !!history.state?.taskOrigin),
    }
    if (reuse) history.replaceState(state, '', next)
    else history.pushState(state, '', next)
    setRoute({ page, view, taskId, scope, design })
  }

  function closeTask(projectId?: string, moduleId?: string, scope?: ProjectPath) {
    if (history.state?.taskOrigin) travel(-1)
    else change(route.page, true, { section: 'Projects', projectId, moduleId }, undefined, scope)
  }

  return { route, change, guard, closeTask }
}
