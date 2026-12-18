import { ChevronDown, Flag, FolderClosed, Tag } from 'lucide-react'
import { Avatar, priorities } from '../shared'
import { projectStatuses } from '../workflow'
import type { Member, Project, Task, TaskInput } from '../types'
import type { ReactNode } from 'react'

type Props = {
  project: Project
  draft: TaskInput
  members: Member[]
  parents: Task[]
  movingSubtasks: boolean
  onChange: (fields: Partial<TaskInput>) => void
}

const suggestedTags = ['Design', 'Development', 'Research', 'Marketing', 'Content', 'Planning', 'Bug']

interface ChoiceProps<T extends string> {
  label: string
  value: T
  onChange: (next: T) => void
  options: Record<T, { label: string }>
  icon: ReactNode
}

// The native select supplies keyboard navigation and mobile pickers.
function Choice<T extends string>({ label, value, onChange, options, icon }: ChoiceProps<T>) {
  return (
    <label className="te-property">
      {label}
      <span className="te-control te-choice" title={options[value]?.label}>
        <span className="te-value" aria-hidden="true">
          {icon}
          <span className="te-value-label">{options[value]?.label}</span>
          <ChevronDown size={14} />
        </span>
        <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
          {(Object.keys(options) as T[]).map((key) => (
            <option key={key} value={key}>
              {options[key].label}
            </option>
          ))}
        </select>
      </span>
    </label>
  )
}

export function TaskProperties({ draft, members, parents, project, onChange, movingSubtasks }: Props) {
  const assignee = members.find((member) => member.id === draft.assigneeId)
  const assignees = Object.fromEntries(members.map(({ id, name }) => [id, { label: name }]))
  const statuses = Object.fromEntries(
    projectStatuses(project).map(({ id, name, color }) => [id, { label: name, color }]),
  )

  return (
    <aside className="te-aside" aria-label="Task details">
      <div className="te-properties">
        <h2>Details</h2>
        <Choice
          label="Module"
          value={draft.moduleId}
          options={Object.fromEntries(project.modules.map((m) => [m.id, { label: m.name }]))}
          icon={<FolderClosed size={15} />}
          onChange={(moduleId) => onChange({ moduleId, parentId: null })}
        />
        {movingSubtasks && (
          <p className="te-branch-hint" role="status">
            Subtasks will move with this task.
          </p>
        )}
        <Choice
          label="Status"
          value={draft.status}
          options={statuses}
          icon={<span className="te-dot" style={{ backgroundColor: statuses[draft.status]?.color }} />}
          onChange={(status) => onChange({ status })}
        />
        <Choice
          label="Assignee"
          value={draft.assigneeId ?? ''}
          options={{ '': { label: 'Unassigned' }, ...assignees }}
          icon={<Avatar member={assignee} size={22} />}
          onChange={(value) => onChange({ assigneeId: value || null })}
        />
        <Choice
          label="Priority"
          value={draft.priority}
          options={priorities}
          icon={<Flag size={15} color={priorities[draft.priority].color} />}
          onChange={(priority) => onChange({ priority })}
        />
        <label className="te-property">
          Start date
          <input
            type="date"
            className="te-control"
            min="0001-01-01"
            max={draft.dueDate || '9999-12-31'}
            value={draft.startDate ?? ''}
            onChange={(event) => onChange({ startDate: event.target.value || null })}
          />
        </label>
        <label className="te-property">
          Due date
          <input
            type="date"
            className="te-control"
            min={draft.startDate || '0001-01-01'}
            max="9999-12-31"
            value={draft.dueDate ?? ''}
            onChange={(event) => onChange({ dueDate: event.target.value || null })}
          />
        </label>
        <label className="te-property">
          Tag
          <span className="te-control te-tag">
            <Tag size={14} />
            <input
              placeholder="Add tag"
              maxLength={40}
              list="te-tags"
              autoComplete="off"
              value={draft.tag}
              onChange={(event) => onChange({ tag: event.target.value })}
            />
            <datalist id="te-tags">
              {suggestedTags.map((name) => (
                <option value={name} key={name} />
              ))}
            </datalist>
          </span>
        </label>
        {!!parents.length && (
          <Choice
            label="Parent"
            value={draft.parentId ?? ''}
            options={{
              '': { label: 'Top-level task' },
              ...Object.fromEntries(
                parents.map((t) => [t.id, { label: '#' + t.number + ' ' + t.title }]),
              ),
            }}
            icon={null}
            onChange={(value) => onChange({ parentId: value || null })}
          />
        )}
        <div className="te-covers" role="group" aria-label="Card cover">
          <span>Card cover</span>
          <div>
            {([null, 'landscape', 'palette', 'pricing'] as const).map((cover) => (
              <button
                type="button"
                key={cover ?? 'none'}
                title={cover ? 'Use ' + cover + ' cover' : 'Remove cover'}
                aria-pressed={draft.cover === cover}
                onClick={() => onChange({ cover })}
              >
                {cover ? <img src={'/' + cover + '.svg'} alt={cover + ' cover'} /> : 'None'}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  )
}
