import type { Project, ProjectModule } from '../types'

// Mirror migration 0013 for the local demo and form previews. The server
// allocates signed-in slugs, including collisions with hidden projects.
export const maxModules = 100
export const reservedProjects = new Set([
  'api',
  'app',
  'demo',
  's',
  'assets',
  'people',
  'attendance',
  'maintenance',
  'users',
  'team',
  'default-statuses',
  'login',
  'signup',
  'forgot',
  'verify',
  'reset',
  'invite',
  'setup',
])

function base(name: string, fallback: string) {
  return (
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .toLowerCase()
      .replace(/^-/, '')
      .slice(0, 80)
      .replace(/-$/, '') || fallback
  )
}

function slug(name: string, siblings: ProjectModule[], current?: ProjectModule, project = false) {
  const kind = project ? 'project' : 'module'
  const stem = base(name, kind)
  if (current && stem === base(current.name, kind)) return current.slug
  const used = new Set(siblings.filter((s) => s.id !== current?.id).map((s) => s.slug))
  let value = stem
  for (let n = 2; used.has(value) || (project && reservedProjects.has(value)); n++) {
    const suffix = '-' + n
    value = stem.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
  }
  return value
}

export const projectSlug = (projects: Project[], name: string, current?: Project) =>
  slug(name, projects, current, true)

export const moduleSlug = (project: Project, name: string, current?: ProjectModule) =>
  slug(name, project.modules, current)
