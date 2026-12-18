import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Member, Project, Task, TaskInput } from '../types'

export interface ViewProps {
  tasks: Task[]
  members: Member[]
  project: Project
  onOpen: (task: Task) => void
  onUpdate: (task: Task, patch: Partial<TaskInput>) => Promise<void>
  onCreate: (dueDate?: string) => void
}

interface DateNavigationProps {
  title: string
  unit: string
  onMove: (direction: -1 | 1) => void
  onToday: () => void
  children?: ReactNode
}

export function DateNavigation({ title, unit, onMove, onToday, children }: DateNavigationProps) {
  return (
    <div className="pv-nav">
      <h3 aria-live="polite">{title}</h3>
      <div className="pv-steppers">
        <button type="button" aria-label={`Previous ${unit}`} onClick={() => onMove(-1)}>
          <ChevronLeft size={16} />
        </button>
        <button type="button" onClick={onToday}>
          Today
        </button>
        <button type="button" aria-label={`Next ${unit}`} onClick={() => onMove(1)}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="pv-nav-extra">{children}</div>
    </div>
  )
}

export function AddTask({ onClick }: { onClick: () => void }) {
  return (
    <button className="pv-add" type="button" onClick={onClick}>
      <Plus size={16} /> Add task
    </button>
  )
}
