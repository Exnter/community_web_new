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
const SWIPE_DISMISS_DISTANCE_PX = 72
const SWIPE_DISMISS_VELOCITY = 0.5
const SWIPE_SLOP_PX = 8
const SWIPE_HANDLE_ZONE_PX = 44

let openDialogCount = 0
const dialogCountListeners = new Set<(count: number) => void>()

const notifyOpenDialogCount = () => {
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    if (openDialogCount > 0) {
      document.documentElement.dataset.dialogOpen = '1'
    } else {
      delete document.documentElement.dataset.dialogOpen
    }
  }
  dialogCountListeners.forEach((fn) => fn(openDialogCount))
}

export const getOpenDialogCount = () => openDialogCount

export const subscribeOpenDialogCount = (fn: (count: number) => void) => {
  dialogCountListeners.add(fn)
  return () => {
    dialogCountListeners.delete(fn)
  }
}

const isCoarseTouchDevice = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: none), (pointer: coarse)').matches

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

const clearDragInlineStyles = (dlg: HTMLDialogElement) => {
  dlg.style.transform = ''
  dlg.style.transition = ''
  dlg.style.willChange = ''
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
  const snapTimerRef = useRef<number | null>(null)
  const pointerDownOutsideRef = useRef(false)
  const openRef = useRef(open)
  const onCloseRef = useRef(onClose)
  const onAfterOpenRef = useRef(onAfterOpen)
  const onExitedRef = useRef(onExited)

  useEffect(() => {
    openRef.current = open
    onCloseRef.current = onClose
    onAfterOpenRef.current = onAfterOpen
    onExitedRef.current = onExited
  }, [open, onClose, onAfterOpen, onExited])

  // Broadcast modal presence so fixed mobile bottom chrome can clear out cleanly
  useEffect(() => {
    if (!open) return
    openDialogCount += 1
    notifyOpenDialogCount()
    return () => {
      openDialogCount = Math.max(0, openDialogCount - 1)
      notifyOpenDialogCount()
    }
  }, [open])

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
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current)
        snapTimerRef.current = null
      }
    }

    if (open) {
      clearPending()
      clearDragInlineStyles(dlg)
      // Ensure top-layer modal presentation even if the dialog was previously opened non-modally
      if (dlg.open && !dlg.matches(':modal')) {
        dlg.close()
      }
      if (!dlg.open) {
        dlg.dataset.state = 'opening'
        dlg.showModal()
        // Suppress automatic browser focus ring on buttons when opening sheets on touch devices
        if (isCoarseTouchDevice()) {
          const active = document.activeElement
          if (
            active instanceof HTMLElement &&
            dlg.contains(active) &&
            !(active instanceof HTMLInputElement) &&
            !(active instanceof HTMLTextAreaElement) &&
            !(active instanceof HTMLSelectElement)
          ) {
            active.blur()
          }
        }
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
          clearDragInlineStyles(dlg)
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

  // Lightweight mobile bottom-sheet swipe-down-to-dismiss on `.dlg-head` / top grab handle
  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return

    let tracking = false
    let dragging = false
    let startX = 0
    let startY = 0
    let lastY = 0
    let lastTime = 0
    let velocity = 0

    const onTouchStart = (ev: TouchEvent) => {
      if (!openRef.current || window.innerWidth > 768 || ev.touches.length !== 1) return
      const touch = ev.touches[0]
      const target = ev.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [role="slider"]')) return

      const rect = dlg.getBoundingClientRect()
      const inGrabZone = touch.clientY - rect.top <= SWIPE_HANDLE_ZONE_PX
      const inHead = Boolean(target?.closest('.dlg-head'))
      if (!inGrabZone && !inHead) return

      const body = dlg.querySelector<HTMLElement>('.dlg-body')
      if (body && body.scrollTop > 0) return

      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current)
        snapTimerRef.current = null
      }

      tracking = true
      dragging = false
      startX = touch.clientX
      startY = touch.clientY
      lastY = touch.clientY
      lastTime = ev.timeStamp || performance.now()
      velocity = 0
    }

    const onTouchMove = (ev: TouchEvent) => {
      if (!tracking || ev.touches.length !== 1) return
      const touch = ev.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (!dragging) {
        if (Math.abs(dx) < SWIPE_SLOP_PX && Math.abs(dy) < SWIPE_SLOP_PX) return
        // Cancel gesture if user scrolls horizontally or upward
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          tracking = false
          return
        }
        dragging = true
        dlg.style.transition = 'none'
        dlg.style.willChange = 'transform'
      }

      if (ev.cancelable) ev.preventDefault()

      const now = ev.timeStamp || performance.now()
      const dt = Math.max(1, now - lastTime)
      velocity = (touch.clientY - lastY) / dt
      lastY = touch.clientY
      lastTime = now

      const visualY =
        dy >= 0
          ? dy <= 96
            ? dy
            : 96 + (dy - 96) * 0.45
          : Math.max(-14, dy * 0.15)
      dlg.style.transform = `translate3d(0, ${visualY.toFixed(1)}px, 0)`
    }

    const onTouchEnd = (ev: TouchEvent) => {
      if (!tracking) return
      const wasDragging = dragging
      tracking = false
      dragging = false
      if (!wasDragging) return

      const dy = lastY - startY
      const shouldDismiss =
        ev.type !== 'touchcancel' &&
        (dy > SWIPE_DISMISS_DISTANCE_PX || (dy > 24 && velocity > SWIPE_DISMISS_VELOCITY))

      if (shouldDismiss && openRef.current) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!reduced) {
          dlg.style.transition =
            'transform 220ms var(--ease-apple-flyout), opacity 180ms var(--ease-apple-globalnav)'
          dlg.style.transform = `translate3d(0, ${Math.max(dy + 48, 120).toFixed(0)}px, 0)`
        } else {
          clearDragInlineStyles(dlg)
        }
        onCloseRef.current()
        return
      }

      dlg.style.transition = 'transform 280ms var(--ease-apple-sheet)'
      dlg.style.transform = 'translate3d(0, 0, 0)'
      snapTimerRef.current = window.setTimeout(() => {
        snapTimerRef.current = null
        clearDragInlineStyles(dlg)
      }, 290)
    }

    dlg.addEventListener('touchstart', onTouchStart, { passive: true })
    dlg.addEventListener('touchmove', onTouchMove, { passive: false })
    dlg.addEventListener('touchend', onTouchEnd, { passive: true })
    dlg.addEventListener('touchcancel', onTouchEnd, { passive: true })

    return () => {
      dlg.removeEventListener('touchstart', onTouchStart)
      dlg.removeEventListener('touchmove', onTouchMove)
      dlg.removeEventListener('touchend', onTouchEnd)
      dlg.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current)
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
