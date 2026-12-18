import { expect, it } from 'vitest'
import { sampleWorkspace, upgradeDemo } from '../demo'
import { moduleSlug, projectSlug } from './slugs'

it('normalizes names, avoids reserved paths and limits slug length', () => {
  const { projects } = sampleWorkspace()
  expect(projectSlug(projects, '  Digisáka / MÖBILE! ')).toBe('digisaka-mobile')
  expect(projectSlug(projects, 'API')).toBe('api-2')
  expect(projectSlug(projects, 'Website Redesign')).toBe('website-redesign-2')
  expect(projectSlug(projects, '🌄')).toBe('project')
  const project = projects[0]
  expect(moduleSlug(project, 'Login Page')).toBe('login-page')
  expect(moduleSlug(project, 'General')).toBe('general-2')
  const long = 'a'.repeat(80)
  project.modules.push({ id: 'long', name: long, slug: long })
  expect(moduleSlug(project, long)).toBe('a'.repeat(78) + '-2')
  expect(moduleSlug(project, 'general', { id: 'second', name: 'General', slug: 'general-3' })).toBe(
    'general-3',
  )
})

it('upgrades existing demo projects and task links without changing IDs or creating duplicate modules', () => {
  const data = sampleWorkspace()
  const legacy = JSON.parse(
    JSON.stringify(data, (key, value) =>
      ['modules', 'slug', 'moduleId'].includes(key) ? undefined : value,
    ),
  )
  expect(upgradeDemo(legacy)).toEqual(data)
  expect(upgradeDemo(legacy)).toEqual(data)
})
