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

  it('ignores unrelated parameters and keeps normal workspace history intact', () => {
    expect(at('/login?token=unrelated').token).toBeUndefined()
    const view = { section: 'Projects', projectId: 'first' } as const
    expect(readRoute(new URL('https://example.test/app'), view).view).toEqual(view)
  })
})
