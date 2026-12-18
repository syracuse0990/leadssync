import { describe, expect, it } from 'vitest'
import { readRoute, routePath } from './routes'

const at = (link: string) => readRoute(new URL(link, 'https://example.test'))

describe('application links', () => {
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
