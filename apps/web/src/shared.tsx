import { UserRound } from 'lucide-react'
import type { Member, Status, Priority } from './types'

export const statuses = {
  todo: { label: 'To do', color: '#8991a3' },
  progress: { label: 'In progress', color: '#4383ed' },
  review: { label: 'In review', color: '#ed9823' },
  done: { label: 'Done', color: '#22ab7c' },
} satisfies Record<Status, { label: string; color: string }>
export const priorities = {
  urgent: { label: 'Urgent', color: '#db334e' },
  high: { label: 'High', color: '#ed685e' },
  medium: { label: 'Medium', color: '#ea9923' },
  low: { label: 'Low', color: '#458ae5' },
} satisfies Record<Priority, { label: string; color: string }>

const tagColors: Record<string, [string, string]> = {
  design: ['#efe8ff', '#7a40cb'],
  development: ['#e3efff', '#2665bf'],
  research: ['#ffebd7', '#b65d19'],
  content: ['#fce5f0', '#bf417e'],
  planning: ['#e1f5ed', '#128264'],
  marketing: ['#fce8d8', '#b8581c'],
  bug: ['#ffe6e2', '#b6352f'],
  'ux research': ['#ffedd9', '#ad5d22'],
  seo: ['#ddf5f1', '#137c77'],
  testing: ['#fff1c7', '#936207'],
  strategy: ['#e3f4ea', '#18744d'],
  branding: ['#ffe6df', '#bf4f2f'],
}

export function Tag({ name }: { name: string }) {
  if (!name) return null
  const key = name.toLowerCase()
  const [background, color] = Object.hasOwn(tagColors, key) ? tagColors[key] : ['#efeff5', '#4f5366']
  return (
    <span className="ls-tag" style={{ background, color }} title={name}>
      {name}
    </span>
  )
}

export function Avatar({ member, size = 28 }: { member?: Member | null; size?: number }) {
  const initials = member?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) }
  if (member?.avatar)
    return (
      <img
        className="ls-avatar"
        style={style}
        src={member.avatar}
        alt={member.name}
        title={member.name}
      />
    )
  return (
    <span className="ls-avatar" style={style} title={member?.name || 'Unassigned'}>
      {initials || <UserRound size={size * 0.6} />}
    </span>
  )
}
