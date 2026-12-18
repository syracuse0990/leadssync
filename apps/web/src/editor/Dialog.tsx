import { useLayoutEffect, useRef, type ReactNode, type DOMAttributes } from 'react'

type Props = {
  title: string
  children: ReactNode
  onDismiss: () => void
  confirmation?: boolean
  fileHandlers?: Pick<
    DOMAttributes<HTMLDialogElement>,
    'onPaste' | 'onDragOver' | 'onDrop' | 'onDragLeave'
  >
}

export function Dialog({ title, children, onDismiss, confirmation, fileHandlers }: Props) {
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
      {...fileHandlers}
      className={confirmation ? 'te-editor te-dialog te-confirm' : 'te-editor te-dialog'}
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
