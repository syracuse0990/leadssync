import { useLayoutEffect, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  children: ReactNode
  onDismiss: () => void
  confirmation?: boolean
}

export function Dialog({ title, children, onDismiss, confirmation }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useRef(false)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true })
    return () => dialog.close()
  }, [])

  return (
    <dialog
      className={confirmation ? 'te-dialog te-confirm' : 'te-dialog'}
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onPointerDown={(event) => {
        backdrop.current = event.target === ref.current
      }}
      onClick={(event) => {
        if (backdrop.current && event.target === ref.current) onDismiss()
        backdrop.current = false
      }}
    >
      {children}
    </dialog>
  )
}
