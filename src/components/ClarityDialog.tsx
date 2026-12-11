import {
  useEffect,
  useRef,
  type PointerEvent,
  type ReactNode,
} from 'react'

export type ClarityDialogProps = {
  open: boolean
  onClose: () => void
  onAfterOpen?: () => void
  onExited?: () => void
  wide?: boolean
  className?: string
  ariaLabelledBy?: string
  ariaLabel?: string
  children: ReactNode
}

const EXIT_DURATION_MS = 290
const REDUCED_EXIT_DURATION_MS = 130

const isOutsideDialog = (
  ev: PointerEvent<HTMLDialogElement>,
  dlg: HTMLDialogElement
) => {
  const rect = dlg.getBoundingClientRect()
  return (
    ev.clientX < rect.left ||
    ev.clientX > rect.right ||
    ev.clientY < rect.top ||
    ev.clientY > rect.bottom
  )
}

export function ClarityDialog({
  open,
  onClose,
  onAfterOpen,
  onExited,
  wide = false,
  className,
  ariaLabelledBy,
  ariaLabel,
  children,
}: ClarityDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const rafRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const pointerDownOutsideRef = useRef(false)
  const onAfterOpenRef = useRef(onAfterOpen)
  const onExitedRef = useRef(onExited)

  useEffect(() => {
    onAfterOpenRef.current = onAfterOpen
    onExitedRef.current = onExited
  }, [onAfterOpen, onExited])

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return

    const clearPending = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }

    if (open) {
      clearPending()
      if (!dlg.open) {
        dlg.dataset.state = 'opening'
        dlg.showModal()
        // Flush starting styles for both dialog and ::backdrop before transitioning to open
        void window.getComputedStyle(dlg).opacity
        void window.getComputedStyle(dlg, '::backdrop').opacity
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null
          if (!dlg.open) return
          dlg.dataset.state = 'open'
          onAfterOpenRef.current?.()
        })
      } else {
        // Re-opened mid-exit: smoothly reverse transition back to open
        dlg.dataset.state = 'open'
        onAfterOpenRef.current?.()
      }
    } else if (dlg.open) {
      clearPending()
      dlg.dataset.state = 'closing'
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const delay = reduced ? REDUCED_EXIT_DURATION_MS : EXIT_DURATION_MS
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        if (dlg.open && dlg.dataset.state === 'closing') {
          dlg.close()
          dlg.removeAttribute('data-state')
          onExitedRef.current?.()
        }
      }, delay)
    }

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  const classes = [
    'clarity-dialog',
    wide ? 'is-wide' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <dialog
      ref={dialogRef}
      className={classes}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      onCancel={(ev) => {
        ev.preventDefault()
        if (open) onClose()
      }}
      onPointerDown={(ev) => {
        const dlg = dialogRef.current
        pointerDownOutsideRef.current = Boolean(
          dlg && ev.target === dlg && isOutsideDialog(ev, dlg)
        )
      }}
      onPointerUp={(ev) => {
        const dlg = dialogRef.current
        const shouldClose =
          pointerDownOutsideRef.current &&
          Boolean(dlg && ev.target === dlg && isOutsideDialog(ev, dlg))
        pointerDownOutsideRef.current = false
        if (shouldClose && open) onClose()
      }}
    >
      {children}
    </dialog>
  )
}

export default ClarityDialog
