import { describe, expect, it } from 'vitest'
import { readRoute, routePath } from './routes'

const at = (link: string) => readRoute(new URL(link, 'https://example.test'))

describe('application links', () => {
  it('round trips file previews and only accepts known modes and device frames', () => {
    const id = '97a07fec-aa90-4840-b116-769ceae48fe3'
    for (const preview of [
      { mode: 'mirror', page: id, frame: id, room: id, device: 'phone' },
      { mode: 'make', page: id },
    ] as const) {
      const design = { kind: 'files' as const, id, preview }
      for (const page of ['app/design', 'demo/app/design'] as const) {
        expect(at(routePath(page, undefined, undefined, design))).toMatchObject({ page, design })
      }
    }
    const path = '/app/design/files/' + id
    expect(at(path + '?preview=mirror&page=invalid').design?.preview).toBeUndefined()
    expect(at(path + '?preview=edit&page=' + id).design?.preview).toBeUndefined()
    expect(at(path + '?preview=mirror&device=camera&page=' + id).design?.preview?.device).toBeUndefined()
    expect(at('/app/design/projects/' + id + '?preview=make&page=' + id).design?.preview).toBeUndefined()
  })
  it('opens the design library and preserves project slugs and demo file links', () => {
    const id = '97a07fec-aa90-4840-b116-769ceae48fe3'
    for (const page of ['app/design', 'demo/app/design'] as const) {
      expect(at('/' + page).page).toBe(page)
      for (const kind of ['files', 'projects'] as const) {
        const design = { kind, id }
        const url = routePath(page, undefined, undefined, design)
        expect(url).toBe('/' + page + '/' + kind + '/' + id)
        expect(at(url)).toMatchObject({ page, design })
      }
    }
    expect(at('/design/').scope).toEqual({ projectSlug: 'design' })
    expect(at('/app/design/files/invalid%2Fid').design).toBeUndefined()
  })

  it('handles project overviews without swallowing modules or reserved pages', () => {
    const scope = { projectSlug: 'digisaka-mobile' }
    for (const page of ['app', 'demo'] as const) {
      const path = (page === 'demo' ? '/demo/' : '/') + 'digisaka-mobile/'
      expect(routePath(page, undefined, scope)).toBe(path)
      expect(at(path)).toMatchObject({ page, scope })
      expect(at(path.slice(0, -1))).toMatchObject({ page, scope })
      expect(at(path + 'overview/').scope?.moduleSlug).toBe('overview')
    }
    for (const path of ['/api', '/app/', '/demo', '/login', '/users', '/bad--slug/', '/demo/s'])
      expect(at(path).scope).toBeUndefined()
  })
  it('preserves clean module and task paths and keeps demo links separate', () => {
    const scope = { projectSlug: 'digisaka-mobile', moduleSlug: 'login-page' }
    const id = '97a07fec-aa90-4840-b116-769ceae48fe3'
    for (const page of ['app', 'demo'] as const) {
      const path = (page === 'demo' ? '/demo/' : '/') + 'digisaka-mobile/login-page/'
      expect(routePath(page, undefined, scope)).toBe(path)
      expect(at(path.slice(0, -1))).toMatchObject({ page, scope })
      expect(routePath(page, id, scope)).toBe(path + 'tasks/' + id)
      expect(at(path + 'tasks/' + id)).toMatchObject({ page, taskId: id, scope })
    }
  })

  it('does not treat protected namespaces or unsafe paths as project links', () => {
    for (const path of [
      '/api/workspace',
      '/s/token',
      '/demo/users',
      '/assets/static',
      '/app/unknown',
      '/example/%2F',
      '/project/bad--slug',
      '/demo/test/view/tasks/extra/id',
      '/test/view/tasks/a%2Fb',
    ]) {
      expect(at(path).scope).toBeUndefined()
    }
  })
  it('resolves old bookmarks, aliases and trailing slashes to a single path', () => {
    for (const link of [
      '/maintenance',
      '/maintenance/',
      '/default-statuses',
      '/#default-statuses',
      '/#maintenance',
    ]) {
      expect(routePath(at(link).page)).toBe('/maintenance')
    }
    expect(routePath(at('/#attendance').page)).toBe('/attendance')
    expect(routePath(at('/').page)).toBe('/')
  })

  it('accepts both generations of private links without including credentials in the route path', () => {
    const token = 'a'.repeat(64)
    for (const page of ['verify', 'reset', 'invite', 'setup']) {
      const next = at('/' + page + '?token=' + token)
      expect(next).toMatchObject({ page, token })
      expect(at('/#' + page + '=' + token)).toEqual(next)
      expect(routePath(next.page)).toBe('/' + page)
    }
  })

  it('keeps the Team directory on a clean URL distinct from the public demo', () => {
    for (const link of ['/users', '/users/', '/team', '/#team']) {
      expect(routePath(at(link).page)).toBe('/users')
    }
    expect(routePath(at('/demo/users').page)).toBe('/demo/users')
  })

  it('round-trips task links in the live workspace and demo with their originating view', () => {
    const view = { section: 'Projects', projectId: 'web' } as const
    for (const [page, taskId] of [
      ['demo', 'web-18'],
      ['demo', 'f238cbb5-cce5-4b8a-aee8-87daa1b7a3df'],
      ['app', '77c00d6f-4b6a-4012-bfb9-dc11ad2196ec'],
      ['app', 'Case_123-' + 'a'.repeat(55)],
    ] as const) {
      const path = '/' + page + '/tasks/' + taskId
      expect(routePath(page, taskId)).toBe(path)
      expect(at(path)).toMatchObject({ page, taskId })
      const url = new URL(path + '/?token=unrelated#ignored', 'https://example.test')
      const route = readRoute(url, view)
      expect(route).toEqual({ page, taskId, view })
      expect(routePath(route.page, route.taskId)).toBe(path)
    }
  })

  it('only accepts a single safe task ID on a workspace path', () => {
    for (const id of ['', 'x'.repeat(65), 'a/b', 'a%2Fb', 'a b', 't.html', 'a//']) {
      expect(routePath('app', id)).toBe('/app')
      expect(at('/demo/tasks/' + id).taskId).toBeUndefined()
    }
    for (const path of ['/users/tasks/one', '/tasks/one', '/#app/tasks/one', '/app?taskId=one']) {
      expect(at(path).taskId).toBeUndefined()
    }
    expect(routePath('users', 'web-18')).toBe('/users')
    expect(routePath('demo')).toBe('/demo')
  })

  it('ignores unrelated parameters and keeps normal workspace history intact', () => {
    expect(at('/login?token=unrelated').token).toBeUndefined()
    const view = { section: 'Projects', projectId: 'first' } as const
    expect(readRoute(new URL('https://example.test/app'), view).view).toEqual(view)
  })
})
