import {
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import type { OrderChange } from './order'

type Group = Exclude<OrderChange, { kind: 'star' }>
type Source = { id: string; group: Group }
type Target = { id: string; after: boolean }
type TouchStart = { pointerId: number; x: number; y: number; source: Source }

export function moveRow(ids: string[], from: string, target: Target) {
  if (!ids.includes(from) || !ids.includes(target.id) || from === target.id) return ids
  const next = ids.filter((id) => id !== from)
  next.splice(next.indexOf(target.id) + Number(target.after), 0, from)
  return next
}

function dropTarget(source: Source, element: Element | null, y: number): Target | undefined {
  const projects = source.group.kind === 'projects'
  const row = element?.closest<HTMLElement>(projects ? '[data-sort-project]' : '[data-sort-module]')
  const id = projects ? row?.dataset.sortProject : row?.dataset.sortModule
  if (!row || !id || id === source.id || !source.group.ids.includes(id)) return
  // Use the project heading as the midpoint even if it has expanded children.
  const box = (projects ? (row.firstElementChild ?? row) : row).getBoundingClientRect()
  const below = source.group.ids.indexOf(id) > source.group.ids.indexOf(source.id)
  const after = y - box.top >= box.height * (below ? 0.4 : 0.6)
  return { id, after }
}

export function useTreeSort(disabled: boolean, change: (next: OrderChange) => void) {
  const source = useRef<Source | null>(null)
  const touch = useRef<TouchStart | null>(null)
  const suppressClick = useRef(false)
  const [dragged, setDragged] = useState<string>()
  const [marker, mark] = useState<Target>()
  const [announcement, announce] = useState('')

  function start(item: Source) {
    source.current = item
    setDragged(item.id)
  }
  function clear() {
    source.current = null
    touch.current = null
    setDragged(undefined)
    mark(undefined)
  }
  function preview(target: Target | undefined) {
    mark((prev) => (prev?.id === target?.id && prev?.after === target?.after ? prev : target))
  }
  function move(item: Source, target: Target) {
    const { group, id } = item
    const ids = moveRow(group.ids, id, target)
    if (disabled || ids.indexOf(id) === group.ids.indexOf(id)) return
    change({ ...group, ids })
    announce('Moved to position ' + (ids.indexOf(id) + 1) + ' of ' + ids.length)
  }
  function release(element: Element | null, y: number) {
    const item = source.current
    if (!item) return
    const target = dropTarget(item, element, y)
    clear()
    if (target) move(item, target)
  }

  function sortable(id: string, group: Group) {
    const enabled = !disabled && group.ids.length > 1
    return {
      draggable: enabled,
      'aria-keyshortcuts': enabled ? 'Alt+ArrowUp Alt+ArrowDown' : undefined,
      onKeyDown(e: KeyboardEvent<HTMLElement>) {
        if (!e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
        e.preventDefault()
        if (!enabled) return
        const down = e.key === 'ArrowDown'
        const adjacent = group.ids[group.ids.indexOf(id) + (down ? 1 : -1)]
        if (adjacent) move({ id, group }, { id: adjacent, after: down })
      },
      onDragStart(e: DragEvent<HTMLElement>) {
        if (!enabled || touch.current) {
          e.preventDefault()
          return
        }
        e.stopPropagation()
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('application/x-leadssync-sort', id)
        start({ id, group })
      },
      onDragEnd: clear,
      // A small touch grip keeps vertical scrolling available over the label.
      onPointerDown(e: PointerEvent<HTMLElement>) {
        suppressClick.current = false
        if (
          !enabled ||
          !e.isPrimary ||
          e.pointerType === 'mouse' ||
          !(e.target as Element).closest('[data-grip]')
        )
          return
        touch.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, source: { id, group } }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const origin = touch.current
        if (!origin || origin.pointerId !== e.pointerId) return
        if (!source.current) {
          if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 6) return
          start(origin.source)
        }
        const sidebar = e.currentTarget.closest('.sidebar')
        if (sidebar) {
          const bounds = sidebar.getBoundingClientRect()
          if (e.clientY < bounds.top + 35) sidebar.scrollTop -= 12
          if (e.clientY > bounds.bottom - 35) sidebar.scrollTop += 12
        }
        preview(dropTarget(origin.source, document.elementFromPoint(e.clientX, e.clientY), e.clientY))
      },
      onPointerUp(e: PointerEvent<HTMLElement>) {
        if (touch.current?.pointerId !== e.pointerId) return
        touch.current = null
        if (!source.current) return
        suppressClick.current = true
        release(document.elementFromPoint(e.clientX, e.clientY), e.clientY)
      },
      onPointerCancel(e: PointerEvent<HTMLElement>) {
        if (touch.current?.pointerId === e.pointerId) clear()
      },
      onClickCapture(e: MouseEvent<HTMLElement>) {
        if (suppressClick.current && e.detail > 0) {
          e.preventDefault()
          e.stopPropagation()
          suppressClick.current = false
        }
      },
    }
  }
  return {
    sortable,
    announcement,
    indicator(id: string) {
      if (id === dragged) return 'dragging'
      return marker?.id === id ? (marker.after ? 'after' : 'before') : undefined
    },
    container: {
      onDragOver(e: DragEvent<HTMLElement>) {
        const item = source.current
        if (!item) return
        e.preventDefault()
        const target = dropTarget(item, e.target as Element, e.clientY)
        e.dataTransfer.dropEffect = target ? 'move' : 'none'
        preview(target)
      },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) preview(undefined)
      },
      onDrop(e: DragEvent<HTMLElement>) {
        if (!source.current) return
        e.preventDefault()
        release(e.target as Element, e.clientY)
      },
    },
  }
}
