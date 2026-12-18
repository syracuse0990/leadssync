import { addDays, format } from 'date-fns'
import type { Activity, Member, Priority, Project, Snapshot, Status, Task } from './types'
import { projectSlug } from './modules/slugs'
import { legacyStars } from './modules/order'

export const demoKey = 'leadssync.demo.v1'
export const demoId = 'preview'

export function generalModule(id: string) {
  return { id: 'general-' + id, name: 'General', slug: 'general' }
}

// Deterministic IDs keep old browser-local tasks linked before the next save.
export function upgradeDemo(data: Snapshot) {
  data.starredProjects ??=
    legacyStars(demoId, data.projects) ?? data.projects.filter((p) => p.id === 'web').map((p) => p.id)
  for (const project of data.projects) {
    project.slug ||= projectSlug(data.projects, project.name)
    if (!project.modules?.length) project.modules = [generalModule(project.id)]
  }
  for (const task of data.tasks) task.moduleId ||= generalModule(task.projectId).id
  return data
}

export function sampleWorkspace(): Snapshot {
  const members: Member[] = [
    'Alex Morgan',
    'Mia Chen',
    'Evan Brooks',
    'Olivia Parker',
    'Leo Kim',
    'Zoe Bennett',
    'Grace Taylor',
  ].map((name, i) => ({ id: 'person-' + i, name, avatar: '/people/' + i + '.webp' }))
  const projects: Project[] = [
    {
      id: 'web',
      name: 'Website Redesign',
      key: 'WEB',
      color: '#7761e7',
      description: 'Launch our new responsive marketing website.',
    },
    {
      id: 'app',
      name: 'Mobile App',
      key: 'APP',
      color: '#3491ee',
      description: 'Build the companion iOS and Android experience.',
    },
    {
      id: 'brand',
      name: 'Brand Identity',
      key: 'BRD',
      color: '#f08b41',
      description: 'Shape our brand across digital and print.',
    },
    {
      id: 'launch',
      name: 'Marketing Q4',
      key: 'MKT',
      color: '#2bb58c',
      description: 'Plan the launch campaign and editorial calendar.',
    },
  ].map((p) => ({ ...p, slug: projectSlug([], p.name), modules: [generalModule(p.id)] }))
  const now = new Date()
  const day = (i: number) => format(addDays(now, i), 'yyyy-MM-dd')
  const ago = (i: number) => new Date(now.valueOf() - i * 3600000).toISOString()
  const tasks: Task[] = []
  const comments: Activity[] = []
  const activities: Activity[] = []
  function add(
    number: number,
    status: Status,
    tag: string,
    title: string,
    description: string,
    assignee: number,
    due: number,
    priority: Priority,
    notes: string[] = [],
    items: string[] = [],
    checked = 0,
    projectId = 'web',
  ) {
    const id = projectId + '-' + number
    const authorId = members[assignee].id
    const builtIns: Record<string, Task['cover']> = {
      'web-18': 'landscape',
      'web-13': 'palette',
      'web-10': 'pricing',
    }
    tasks.push({
      rank: tasks.length + 1,
      cover: builtIns[id] ?? null,
      id,
      title,
      description,
      number,
      projectId,
      moduleId: generalModule(projectId).id,
      status,
      tag,
      priority,
      assigneeId: authorId,
      createdBy: authorId,
      startDate: day(due - 4 - (number % 4)),
      dueDate: day(due),
      checklist: items.map((text, i) => ({ id: String(i), text, done: i < checked })),
      version: 1,
      createdAt: ago(number * 8 + 80),
      updatedAt: ago(tasks.length + 2),
    })
    notes.forEach((text, i) =>
      comments.push({
        id: id + 'c' + i,
        taskId: id,
        authorId: members[(assignee + i + 1) % members.length].id,
        text,
        createdAt: ago(number + notes.length - i),
      }),
    )
    activities.push({
      id: id + 'a',
      taskId: id,
      authorId,
      text: 'created this task',
      createdAt: ago(number * 8 + 80),
    })
  }
  add(18, 'todo', 'Design', 'Homepage hero concepts', '', 1, 4, 'high', [
    'I like the idea of trying a landscape in the first concept.',
    'Can we also see a mobile crop?',
    'Yes, I’ll add both sizes to the review.',
  ])
  add(
    17,
    'todo',
    'Content',
    'Write product page copy',
    'Draft headlines and descriptions for the new feature pages.',
    3,
    6,
    'medium',
    ['Let’s lead with customer outcomes.'],
  )
  add(
    16,
    'todo',
    'Development',
    'Set up analytics tracking',
    '',
    4,
    8,
    'low',
    [],
    ['Create event map', 'Add consent checks', 'Test on staging'],
  )
  add(
    15,
    'todo',
    'Research',
    'Benchmark page speed',
    'Collect baseline timings on desktop and mobile.',
    0,
    9,
    'medium',
  )
  add(
    14,
    'progress',
    'Development',
    'Build navigation menu',
    'Implement responsive navigation with a mobile drawer.',
    2,
    2,
    'high',
    ['Use the compact logo on mobile.', 'The desktop version is ready for QA.'],
    [
      'Create links',
      'Build desktop header',
      'Add dropdowns',
      'Implement mobile drawer',
      'Test keyboard navigation',
    ],
    3,
  )
  add(13, 'progress', 'Design', 'Design system updates', '', 5, 3, 'medium', [
    'The updated color tokens look good.',
    'Please include disabled states.',
    'I’ll document button sizes too.',
    'Let’s use this for the forms.',
  ])
  add(
    12,
    'progress',
    'Content',
    'Prepare case studies',
    'Gather quotes and final metrics from our launch partners.',
    0,
    5,
    'medium',
    ['Waiting on one quote.'],
  )
  add(
    11,
    'review',
    'Research',
    'User testing insights',
    'Summarize key findings from the first round of usability tests.',
    0,
    1,
    'medium',
    [
      'The sign-up flow was the biggest issue.',
      'I’ve added two supporting quotes.',
      'Is there a recording of session 3?',
      'Yes, I will share it in the review.',
      'Thanks!',
    ],
  )
  add(10, 'review', 'Design', 'Pricing page mockups', '', 1, 3, 'high', [
    'Let’s highlight the most popular plan.',
    'Looks good to me.',
  ])
  add(
    9,
    'review',
    'Development',
    'Review contact form',
    'Check validation and feedback on each field.',
    2,
    4,
    'low',
    [],
    ['Email validation', 'Keyboard focus', 'Error messages'],
    2,
  )
  add(
    8,
    'done',
    'Planning',
    'Project kickoff',
    'Align on scope, milestones, and responsibilities.',
    0,
    -1,
    'medium',
    ['I added the launch milestones.', 'Approved.'],
  )
  add(
    7,
    'done',
    'Research',
    'Competitor analysis',
    '',
    3,
    -2,
    'low',
    ['I compared the pricing tables too.'],
    ['Choose benchmarks', 'Collect examples', 'Share notes'],
    3,
  )
  add(
    6,
    'done',
    'Design',
    'Create sitemap',
    'Map out the new site structure and page hierarchy.',
    5,
    -3,
    'medium',
    ['All key sections accounted for.', 'Looks good!'],
  )
  add(5, 'done', 'Development', 'Set up staging site', '', 4, -4, 'high')
  add(1, 'todo', 'Development', 'Build the onboarding flow', '', 2, 6, 'high', [], [], 0, 'app')
  add(2, 'progress', 'Design', 'Prototype account settings', '', 0, 3, 'medium', [], [], 0, 'app')
  add(1, 'review', 'Branding', 'Choose the wordmark', '', 1, 2, 'high', [], [], 0, 'brand')
  add(2, 'done', 'Research', 'Run a brand workshop', '', 5, -2, 'medium', [], [], 0, 'brand')
  add(1, 'todo', 'Marketing', 'Plan the launch newsletter', '', 0, 8, 'medium', [], [], 0, 'launch')
  return {
    workspace: { id: demoId, name: 'Orbit Studio', kind: 'group', logoVersion: 0 },
    user: {
      ...members[0],
      role: 'owner',
      verified: true,
      verificationRequired: false,
      email: 'alex@example.com',
    },
    projects,
    starredProjects: ['web'],
    tasks,
    comments,
    activities,
    members,
  }
}

export function readDemo(): Snapshot {
  try {
    const raw = localStorage.getItem(demoKey)
    if (raw) return upgradeDemo(JSON.parse(raw))
    const data = sampleWorkspace()
    data.starredProjects = legacyStars(demoId, data.projects) ?? data.starredProjects
    if (location.pathname === '/demo') localStorage.setItem(demoKey, JSON.stringify(data))
    return data
  } catch {
    return sampleWorkspace()
  }
}
