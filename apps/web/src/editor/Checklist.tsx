import { useRef } from 'react'
import { Plus, X } from 'lucide-react'
import type { ChecklistItem } from '../types'

type Props = {
  items: ChecklistItem[]
  pending: string
  onType: (text: string) => void
  onChange: (items: ChecklistItem[]) => void
  onAdd: () => void
}

export function Checklist({ items, pending, onType, onChange, onAdd }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const completed = items.filter((item) => item.done).length

  function update(id: string, changes: Partial<ChecklistItem>) {
    onChange(items.map((item) => (item.id === id ? { ...item, ...changes } : item)))
  }

  return (
    <section className="te-list" aria-label="Checklist">
      <div className="te-section-heading">
        <h2>Checklist</h2>
        {items.length > 0 && (
          <>
            <progress aria-label="Completed checklist items" value={completed} max={items.length} />
            <span>
              {completed}/{items.length}
            </span>
          </>
        )}
      </div>
      {items.map(({ id, text, done }, index) => (
        <div className="te-check" key={id}>
          <input
            type="checkbox"
            checked={done}
            aria-label={text || 'Checklist item ' + (index + 1)}
            onChange={(event) => update(id, { done: event.target.checked })}
          />
          <input
            type="text"
            aria-label={'Checklist item ' + (index + 1)}
            required
            pattern=".*\S.*"
            title="Enter a description or remove this checklist item."
            maxLength={300}
            value={text}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                input.current?.focus()
              }
            }}
            onChange={(event) => update(id, { text: event.target.value })}
          />
          <button
            className="te-icon te-danger"
            type="button"
            aria-label={'Remove checklist item ' + (index + 1)}
            onClick={() => onChange(items.filter((item) => item.id !== id))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
      {items.length < 100 && (
        <div className="te-add-check">
          <Plus size={16} />
          <input
            type="text"
            ref={input}
            aria-label="New checklist item"
            placeholder="Add a checklist item"
            value={pending}
            maxLength={300}
            onChange={(event) => onType(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                onAdd()
              }
            }}
          />
          {pending.trim() && (
            <button
              type="button"
              onClick={() => {
                onAdd()
                input.current?.focus()
              }}
            >
              Add
            </button>
          )}
        </div>
      )}
    </section>
  )
}
