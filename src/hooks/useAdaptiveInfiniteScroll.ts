import { useCallback, useEffect, useRef, type RefObject } from 'react'
import {
  isViewportScrollbarDragging,
  SCROLLBAR_DRAG_END_EVENT,
} from '../components/OverlayScrollbar'

export type AdaptiveVelocityTier = 'slow' | 'medium' | 'fast'

export type AdaptiveLoadPlan = {
  /** Number of sequential cursor pages to fetch in this burst (1 / 2 / 3) */
  pages: number
  /** Target item count when endpoint supports dynamic `limit` */
  targetItems: number
  /** Smoothed downward scroll velocity at trigger time (px/s) */
  velocityPxPerSec: number
  /** Active velocity tier */
  tier: AdaptiveVelocityTier
}

type UseAdaptiveInfiniteScrollOptions = {
  /** Whether more items are available to fetch */
  hasMore: boolean
  /** True while initial reset load or incremental loadMore is in progress */
  loading: boolean
  /** Pause automatic triggers after an error until user explicitly retries or resets */
  paused?: boolean
  /** Base item count per page for `targetItems` calculation (e.g. 20 for charts, 40 for rankings) */
  baseBatchSize: number
  /** Max sequential pages allowed per burst (default 3) */
  maxPages?: number
  /** Trigger callback receiving the velocity-derived load plan */
  onLoadMore: (plan: AdaptiveLoadPlan) => void
  /** Change this key whenever list filters/sort reset so velocity & timers reset cleanly */
  resetKey?: string | number
}

const VELOCITY_MEDIUM_PX_S = 850
const VELOCITY_FAST_PX_S = 2200
const VELOCITY_DECAY_MS = 260
const LOOKAHEAD_SLOW_PX = 440
const LOOKAHEAD_MEDIUM_PX = 960
const LOOKAHEAD_FAST_PX = 1600

const computePlan = (
  velocityPxPerSec: number,
  baseBatchSize: number,
  maxPages: number,
): { plan: AdaptiveLoadPlan; lookaheadPx: number } => {
  const clampedMax = Math.max(1, Math.min(4, maxPages))
  let pages = 1
  let tier: AdaptiveVelocityTier = 'slow'
  let lookaheadPx = LOOKAHEAD_SLOW_PX

  if (velocityPxPerSec >= VELOCITY_FAST_PX_S && clampedMax >= 3) {
    pages = Math.min(3, clampedMax)
    tier = 'fast'
    lookaheadPx = LOOKAHEAD_FAST_PX
  } else if (velocityPxPerSec >= VELOCITY_MEDIUM_PX_S && clampedMax >= 2) {
    pages = Math.min(2, clampedMax)
    tier = 'medium'
    lookaheadPx = LOOKAHEAD_MEDIUM_PX
  }

  return {
    plan: {
      pages,
      targetItems: baseBatchSize * pages,
      velocityPxPerSec: Math.round(velocityPxPerSec),
      tier,
    },
    lookaheadPx,
  }
}

/**
 * Velocity-adaptive infinite scroll hook.
 *
 * Tracks downward scroll velocity (px/s) via an EMA filter without causing React
 * re-renders, dynamically expanding both the lookahead buffer distance and the
 * requested load size (1x / 2x / 3x) when the user scrolls briskly or flings.
 */
export function useAdaptiveInfiniteScroll({
  hasMore,
  loading,
  paused = false,
  baseBatchSize,
  maxPages = 3,
  onLoadMore,
  resetKey,
}: UseAdaptiveInfiniteScrollOptions): {
  sentinelRef: RefObject<HTMLDivElement | null>
  getCurrentPlan: () => AdaptiveLoadPlan
} {
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore

  const stateRef = useRef({
    hasMore,
    loading,
    paused,
    baseBatchSize,
    maxPages,
  })
  stateRef.current = { hasMore, loading, paused, baseBatchSize, maxPages }

  const velRef = useRef({
    lastY: typeof window !== 'undefined' ? window.scrollY : 0,
    lastTime: typeof performance !== 'undefined' ? performance.now() : 0,
    emaVelocity: 0,
    peakRecentVelocity: 0,
    peakAt: 0,
    lastTriggerAt: 0,
  })

  const getEffectiveVelocity = useCallback((now: number) => {
    const v = velRef.current
    const idleMs = now - v.lastTime
    // Exponentially decay velocity once scrolling pauses so slow browsing returns to 1x
    const decayedEma =
      idleMs > 120 ? v.emaVelocity * Math.exp(-(idleMs - 120) / VELOCITY_DECAY_MS) : v.emaVelocity
    const peakFresh =
      now - v.peakAt < 480
        ? v.peakRecentVelocity * Math.exp(-(now - v.peakAt) / 360)
        : 0
    return Math.max(decayedEma, peakFresh)
  }, [])

  const getCurrentPlan = useCallback((): AdaptiveLoadPlan => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const { baseBatchSize: bs, maxPages: mp } = stateRef.current
    return computePlan(getEffectiveVelocity(now), bs, mp).plan
  }, [getEffectiveVelocity])

  const maybeTrigger = useCallback(
    (forceFromObserver = false) => {
      const { hasMore: canMore, loading: busy, paused: isPaused, baseBatchSize: bs, maxPages: mp } =
        stateRef.current
      if (!canMore || busy || isPaused || isViewportScrollbarDragging()) return

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      if (now - velRef.current.lastTriggerAt < 90) return

      const velocity = getEffectiveVelocity(now)
      const { plan, lookaheadPx } = computePlan(velocity, bs, mp)

      if (!forceFromObserver) {
        const sentinel = sentinelRef.current
        if (sentinel) {
          const rect = sentinel.getBoundingClientRect()
          if (rect.top > window.innerHeight + lookaheadPx) return
        } else {
          const docH = document.documentElement.scrollHeight
          const distToBottom = docH - (window.scrollY + window.innerHeight)
          if (distToBottom > lookaheadPx) return
        }
      }

      velRef.current.lastTriggerAt = now
      onLoadMoreRef.current(plan)
    },
    [getEffectiveVelocity],
  )

  // Reset velocity memory whenever filter/sort changes
  useEffect(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    velRef.current.lastY = typeof window !== 'undefined' ? window.scrollY : 0
    velRef.current.lastTime = now
    velRef.current.emaVelocity = 0
    velRef.current.peakRecentVelocity = 0
    velRef.current.peakAt = 0
  }, [resetKey])

  // Passive scroll listener for real-time velocity estimation + dynamic lookahead
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onScroll = () => {
      const now = performance.now()
      const curY = window.scrollY
      const v = velRef.current
      const dt = Math.max(8, now - v.lastTime)
      const dy = curY - v.lastY

      // While dragging the custom viewport scrollbar, track position silently without spiking
      // velocity or firing mid-drag bursts that mutate scrollHeight under the cursor.
      if (isViewportScrollbarDragging()) {
        v.lastY = curY
        v.lastTime = now
        v.emaVelocity = 0
        v.peakRecentVelocity = 0
        return
      }

      if (dy > 0) {
        const instant = Math.min(12000, (dy / dt) * 1000)
        // Fast attack on downward acceleration, gentle smoothing on steady scroll
        const alpha = instant > v.emaVelocity ? 0.45 : 0.25
        v.emaVelocity = v.emaVelocity * (1 - alpha) + instant * alpha
        if (instant >= v.peakRecentVelocity || now - v.peakAt > 360) {
          v.peakRecentVelocity = instant
          v.peakAt = now
        }
      } else if (dy < -16) {
        // Scrolling back up quickly cools downward burst momentum
        v.emaVelocity *= 0.35
        v.peakRecentVelocity = 0
      }

      v.lastY = curY
      v.lastTime = now

      if (dy >= 0) {
        maybeTrigger(false)
      }
    }

    const onScrollbarDragEnd = () => {
      const v = velRef.current
      v.lastY = window.scrollY
      v.lastTime = performance.now()
      v.emaVelocity = 0
      v.peakRecentVelocity = 0
      maybeTrigger(false)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener(SCROLLBAR_DRAG_END_EVENT, onScrollbarDragEnd)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener(SCROLLBAR_DRAG_END_EVENT, onScrollbarDragEnd)
    }
  }, [maybeTrigger])

  // IntersectionObserver for base proximity + short-page auto-fill
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const el = sentinelRef.current
    if (!el || loading || !hasMore || paused) return

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          maybeTrigger(true)
        }
      },
      { rootMargin: `0px 0px ${LOOKAHEAD_SLOW_PX}px 0px` },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [loading, hasMore, paused, maybeTrigger, resetKey])

  // Re-evaluate immediately after a batch finishes in case user is still near bottom
  useEffect(() => {
    if (loading || !hasMore || paused) return
    const id = window.setTimeout(() => maybeTrigger(false), 60)
    return () => window.clearTimeout(id)
  }, [loading, hasMore, paused, maybeTrigger])

  return { sentinelRef, getCurrentPlan }
}
