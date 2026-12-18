import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

interface PopoverProps {
  label: string
  trigger: ReactNode
  className?: string
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  width?: number
}

export function Popover({
  label,
  trigger,
  children,
  className = 'icon-btn',
  align = 'right',
  width = 200,
}: PopoverProps) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  function close() {
    setOpen(false)
    button.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    const anchor = button.current!
    const menu = panel.current!
    function place() {
      const pos = anchor.getBoundingClientRect()
      const { width, height } = menu.getBoundingClientRect()
      const below = pos.bottom + 6
      const top = below + height < innerHeight - 8 ? below : Math.max(8, pos.top - 6 - height)
      const left = align === 'left' ? pos.left : pos.right - width
      menu.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px'
      menu.style.top = top + 'px'
    }
    function dismiss(e: Event) {
      if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) setOpen(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    place()
    menu.focus({ preventScroll: true })
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open, align])
  return (
    <>
      <button
        ref={button}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={className}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="popover"
            style={{ width }}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  )
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const down = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'modal' + (wide ? ' wide' : '')}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onPointerDown={(e) => {
        down.current = e.target === ref.current
      }}
      onClick={(e) => {
        if (down.current && e.target === ref.current) onClose()
      }}
    >
      <div className="modal-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function useLocalState<T>(key: string, initial: T) {
  const [state, set] = useState<T>(() => {
    try {
      const value = localStorage.getItem(key)
      if (value !== null) return JSON.parse(value)
    } catch {
      /* Default to initial preferences if unavailable. */
    }
    return initial
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state))
    } catch {
      /* Preferences stay in memory. */
    }
  }, [state, key])
  return [state, set] as const
}
