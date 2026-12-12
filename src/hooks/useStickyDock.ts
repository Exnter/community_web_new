import { useEffect, useRef, useState, type RefObject } from 'react'

export type StickyDockPhase = 'hidden' | 'visible' | 'hiding'

type UseStickyDockOptions = {
  /** Keep the floating dock visible while an interactive drawer inside it is open */
  pinned?: boolean
}

const getThresholds = () => {
  const isCompact = typeof window !== 'undefined' && window.innerWidth <= 860
  return {
    /** Cumulative upward scroll distance required before revealing the floating dock */
    upShowPx: isCompact ? 48 : 64,
    /** Cumulative downward scroll distance required before naturally dismissing the dock */
    downHidePx: isCompact ? 22 : 28,
    /** Original toolbar bottom edge threshold where floating dock fades out early before reaching static position */
    exitBottomPx: isCompact ? -20 : -24,
    /** Original toolbar bottom must be at least this far above viewport top to allow a fresh reveal */
    revealClearancePx: isCompact ? -72 : -80,
  }
}

const ACCUM_IDLE_RESET_MS = 900
/** Matches --dur-fast (220ms) + small buffer before resetting hiding -> hidden */
const HIDING_RESET_MS = 235

const isEditableFocusedInside = (container: HTMLElement | null): boolean => {
  if (!container || typeof document === 'undefined') return false
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !container.contains(active)) return false
  return (
    active.tagName === 'INPUT' ||
    active.tagName === 'TEXTAREA' ||
    active.tagName === 'SELECT' ||
    active.isContentEditable
  )
}

const blurFocusedDescendant = (container: HTMLElement | null) => {
  if (!container || typeof document === 'undefined') return
  const active = document.activeElement
  if (active instanceof HTMLElement && container.contains(active)) {
    active.blur()
  }
}

/**
 * Clean two-layer scroll-direction floating filter dock with early top fade-out.
 *
 * - In-flow original toolbar (`anchorRef`) stays completely untouched in document flow
 *   (0.00px layout shift).
 * - Unified frosted floating overlay (`dockRef`) operates across 3 simple states:
 *   - `hidden`: Parked invisibly above header (`transition: none`).
 *   - `visible`: Revealed after deliberate upward scroll deep in the list (pure translateY + opacity).
 *   - `hiding`: Dismissed smoothly upward either on resuming downward scroll OR early when
 *     scrolling back toward the top (`anchorRect.bottom >= exitBottomPx`), fading out cleanly
 *     before the original static toolbar scrolls back into view.
 */
export function useStickyDock(options?: UseStickyDockOptions): {
  anchorRef: RefObject<HTMLDivElement | null>
  dockRef: RefObject<HTMLDivElement | null>
  isVisible: boolean
  phase: StickyDockPhase
} {
  const pinned = Boolean(options?.pinned)
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)

  const [phase, setPhase] = useState<StickyDockPhase>('hidden')
  const phaseRef = useRef<StickyDockPhase>('hidden')
  const pinnedRef = useRef(pinned)
  pinnedRef.current = pinned

  const hideTimerRef = useRef<number | null>(null)

  const scrollRef = useRef({
    lastY: typeof window !== 'undefined' ? window.scrollY : 0,
    lastTime: typeof performance !== 'undefined' ? performance.now() : 0,
    upAccum: 0,
    downAccum: 0,
    nearBottomBounce: false,
  })

  useEffect(() => {
    if (typeof window === 'undefined') return

    let resizeRafId: number | null = null

    const clearHideTimer = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current)
        hideTimerRef.current = null
      }
    }

    const commitPhase = (next: StickyDockPhase) => {
      if (next === phaseRef.current) return
      if (phaseRef.current === 'visible' && next !== 'visible') {
        blurFocusedDescendant(dockRef.current)
      }
      phaseRef.current = next
      setPhase(next)
    }

    const startHiding = () => {
      clearHideTimer()
      commitPhase('hiding')
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null
        if (phaseRef.current === 'hiding') {
          commitPhase('hidden')
        }
      }, HIDING_RESET_MS)
    }

    const sync = () => {
      const anchor = anchorRef.current
      if (!anchor) return

      const { upShowPx, downHidePx, exitBottomPx, revealClearancePx } = getThresholds()
      const anchorRect = anchor.getBoundingClientRect()
      const curPhase = phaseRef.current
      const s = scrollRef.current

      if (curPhase === 'visible') {
        // 1. Fade out early before reaching the original static toolbar's position
        //    (always takes precedence over pinned/focus so top area stays clean).
        if (anchorRect.bottom >= exitBottomPx) {
          s.upAccum = 0
          s.downAccum = 0
          startHiding()
          return
        }

        // 2. Keep visible mid-page while an interactive drawer or input inside it is active.
        if (pinnedRef.current || isEditableFocusedInside(dockRef.current)) {
          s.downAccum = 0
          return
        }

        // 3. Resuming downward scroll dismisses the floating bar smoothly upward.
        if (s.downAccum >= downHidePx) {
          s.upAccum = 0
          s.downAccum = 0
          startHiding()
        }
        return
      }

      // Never reveal when approaching or inside the original toolbar's static region.
      if (anchorRect.bottom > revealClearancePx) {
        s.upAccum = 0
        s.downAccum = 0
        return
      }

      // Deep in list: reveal after deliberate upward scroll (excluding bottom bounce).
      if (s.upAccum >= upShowPx && !s.nearBottomBounce) {
        clearHideTimer()
        s.upAccum = 0
        s.downAccum = 0
        commitPhase('visible')
      }
    }

    const onScroll = () => {
      const now = performance.now()
      const curY = window.scrollY
      const s = scrollRef.current
      const idleMs = now - s.lastTime
      const dy = curY - s.lastY

      if (dy !== 0) {
        const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
        s.nearBottomBounce =
          dy < 0 &&
          (s.lastY > maxScrollY + 1 || (curY >= maxScrollY - 12 && Math.abs(dy) < 120))

        if (idleMs > ACCUM_IDLE_RESET_MS) {
          s.upAccum = 0
          s.downAccum = 0
        }

        if (dy < 0) {
          s.downAccum = 0
          if (!s.nearBottomBounce) {
            s.upAccum += Math.abs(dy)
          }
        } else {
          s.upAccum = 0
          s.downAccum += dy
        }

        s.lastY = curY
        s.lastTime = now
      }

      sync()
    }

    const onResize = () => {
      if (resizeRafId !== null) return
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null
        sync()
      })
    }

    scrollRef.current.lastY = window.scrollY
    scrollRef.current.lastTime = performance.now()
    sync()

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scrollend', sync, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    return () => {
      clearHideTimer()
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('scrollend', sync)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return {
    anchorRef,
    dockRef,
    isVisible: phase === 'visible',
    phase,
  }
}
