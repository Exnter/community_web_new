import { useEffect, useRef, type RefObject } from 'react'

type OverlayScrollbarProps = {
  /** Optional scrollable container ref; omits to bind to main window viewport */
  targetRef?: RefObject<HTMLElement | null>
  /** Idle delay in ms before fading out after scroll stops */
  hideDelayMs?: number
  className?: string
}

const MIN_THUMB_PX = 36

export const SCROLLBAR_DRAG_END_EVENT = 'malody:scrollbar-drag-end'

let viewportDragCount = 0

/** True while the user is actively dragging the main viewport overlay scrollbar. */
export const isViewportScrollbarDragging = (): boolean => viewportDragCount > 0

const computeThumbMetrics = (
  trackHeight: number,
  clientHeight: number,
  scrollHeight: number,
  scrollTop: number,
  maxScroll: number,
) => {
  const ratio = clientHeight / Math.max(1, scrollHeight)
  const thumbHeight = Math.max(
    MIN_THUMB_PX,
    Math.min(trackHeight, Math.round(trackHeight * ratio)),
  )
  const maxThumbOffset = Math.max(0, trackHeight - thumbHeight)
  const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0
  const thumbY = progress * maxThumbOffset
  return { thumbHeight, maxThumbOffset, thumbY }
}

export function OverlayScrollbar({
  targetRef,
  hideDelayMs = 1100,
  className,
}: OverlayScrollbarProps) {
  const railRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const rail = railRef.current
    const thumb = thumbRef.current
    if (!rail || !thumb) return

    const isContainerMode = Boolean(targetRef)
    const getTarget = () => (isContainerMode ? targetRef?.current ?? null : document.documentElement)

    let hideTimer: number | null = null
    let rafId: number | null = null
    let isHovering = false
    let isDragging = false
    let activePointerId: number | null = null
    let grabOffset = 0
    let lastClientY = 0
    let lastMaxScroll = 0
    let scrollable = false

    const readMetrics = () => {
      const el = getTarget()
      if (!el) {
        return { scrollTop: 0, scrollHeight: 0, clientHeight: 0, maxScroll: 0 }
      }
      const scrollTop = isContainerMode
        ? el.scrollTop
        : window.scrollY || document.documentElement.scrollTop || 0
      const clientHeight = isContainerMode ? el.clientHeight : window.innerHeight
      const scrollHeight = el.scrollHeight
      const maxScroll = Math.max(0, scrollHeight - clientHeight)
      return { scrollTop, scrollHeight, clientHeight, maxScroll }
    }

    let lastScrollTop = readMetrics().scrollTop

    const clearHideTimer = () => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer)
        hideTimer = null
      }
    }

    const scheduleHide = () => {
      clearHideTimer()
      if (isHovering || isDragging) return
      hideTimer = window.setTimeout(() => {
        hideTimer = null
        if (!isHovering && !isDragging) {
          rail.classList.remove('is-visible')
        }
      }, hideDelayMs)
    }

    const paintThumb = (thumbHeight: number, thumbY: number) => {
      thumb.style.height = `${thumbHeight}px`
      thumb.style.transform = `translate3d(0, ${thumbY.toFixed(2)}px, 0)`
    }

    const syncThumb = () => {
      rafId = null
      const { scrollTop, scrollHeight, clientHeight, maxScroll } = readMetrics()
      scrollable = maxScroll > 2
      rail.classList.toggle('is-scrollable', scrollable)

      if (!scrollable) {
        rail.classList.remove('is-visible')
        clearHideTimer()
        return
      }

      const trackHeight = rail.clientHeight
      if (trackHeight <= 0) return

      const { thumbHeight, thumbY } = computeThumbMetrics(
        trackHeight,
        clientHeight,
        scrollHeight,
        scrollTop,
        maxScroll,
      )
      paintThumb(thumbHeight, thumbY)
    }

    const requestSync = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(syncThumb)
      }
    }

    const reveal = () => {
      if (!scrollable) {
        const { maxScroll } = readMetrics()
        if (maxScroll <= 2) return
        scrollable = true
        rail.classList.add('is-scrollable')
      }
      rail.classList.add('is-visible')
      scheduleHide()
    }

    const onScroll = () => {
      const { scrollTop } = readMetrics()
      const moved = Math.abs(scrollTop - lastScrollTop) > 0.5
      lastScrollTop = scrollTop
      if (!isDragging) {
        requestSync()
      }
      if (moved) reveal()
    }

    const onPointerEnter = () => {
      syncThumb()
      if (!scrollable) return
      isHovering = true
      rail.classList.add('is-hover')
      clearHideTimer()
      reveal()
    }

    const onPointerLeave = () => {
      isHovering = false
      rail.classList.remove('is-hover')
      if (!isDragging) scheduleHide()
    }

    const scrollToValue = (nextTop: number) => {
      if (isContainerMode) {
        const el = getTarget()
        if (el) el.scrollTop = nextTop
      } else {
        window.scrollTo({ top: nextTop, behavior: 'auto' })
      }
    }

    const setGlobalDragState = (dragging: boolean) => {
      if (dragging) {
        document.documentElement.classList.add('is-scrollbar-dragging')
        if (!isContainerMode) viewportDragCount += 1
      } else {
        if (!isContainerMode) viewportDragCount = Math.max(0, viewportDragCount - 1)
        if (viewportDragCount === 0) {
          document.documentElement.classList.remove('is-scrollbar-dragging')
        }
      }
    }

    const onRailPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      syncThumb()
      if (!scrollable) return

      e.preventDefault()
      e.stopPropagation()

      const metrics = readMetrics()
      const railRect = rail.getBoundingClientRect()
      const trackHeight = railRect.height
      if (trackHeight <= 0 || metrics.maxScroll <= 0) return

      const { thumbHeight, maxThumbOffset, thumbY } = computeThumbMetrics(
        trackHeight,
        metrics.clientHeight,
        metrics.scrollHeight,
        metrics.scrollTop,
        metrics.maxScroll,
      )

      const pointerInRailY = e.clientY - railRect.top
      const hitThumbVertically =
        pointerInRailY >= thumbY - 2 && pointerInRailY <= thumbY + thumbHeight + 2

      if (hitThumbVertically) {
        // Grabbed anywhere across the rail width at the thumb's vertical band: lock without jumping
        grabOffset = pointerInRailY - thumbY
      } else {
        // Clicked on track above/below thumb: center thumb on pointer and begin continuous drag
        grabOffset = thumbHeight / 2
        const targetThumbY = Math.min(
          maxThumbOffset,
          Math.max(0, pointerInRailY - grabOffset),
        )
        const nextTop =
          maxThumbOffset > 0 ? (targetThumbY / maxThumbOffset) * metrics.maxScroll : 0
        scrollToValue(nextTop)
        lastScrollTop = nextTop
        paintThumb(thumbHeight, targetThumbY)
      }

      isDragging = true
      activePointerId = e.pointerId
      lastClientY = e.clientY
      lastMaxScroll = metrics.maxScroll
      rail.classList.add('is-dragging', 'is-visible')
      setGlobalDragState(true)
      clearHideTimer()
      try {
        rail.setPointerCapture(e.pointerId)
      } catch {
        // Ignore capture errors on synthetic/unsupported pointers
      }
    }

    const onRailPointerMove = (e: PointerEvent) => {
      if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        finishDrag(e.pointerId)
        return
      }

      const { scrollTop, scrollHeight, clientHeight, maxScroll } = readMetrics()
      const railRect = rail.getBoundingClientRect()
      const trackHeight = railRect.height
      if (trackHeight <= 0 || maxScroll <= 0) return

      const { thumbHeight, maxThumbOffset, thumbY: curThumbY } = computeThumbMetrics(
        trackHeight,
        clientHeight,
        scrollHeight,
        scrollTop,
        maxScroll,
      )

      // If dynamic content (e.g. an already in-flight infinite-scroll batch) changed document
      // height mid-drag, re-anchor grabOffset to the live thumb position so movement stays
      // continuous with zero teleport and zero reverse-direction jump.
      if (Math.abs(maxScroll - lastMaxScroll) > 1) {
        grabOffset = lastClientY - (railRect.top + curThumbY)
        lastMaxScroll = maxScroll
      }

      const targetThumbY = Math.min(
        maxThumbOffset,
        Math.max(0, e.clientY - railRect.top - grabOffset),
      )
      const nextTop = maxThumbOffset > 0 ? (targetThumbY / maxThumbOffset) * maxScroll : 0
      lastClientY = e.clientY
      lastScrollTop = nextTop
      scrollToValue(nextTop)
      paintThumb(thumbHeight, targetThumbY)
    }

    const finishDrag = (pointerId?: number) => {
      if (!isDragging) return
      isDragging = false
      const releaseId = pointerId ?? activePointerId
      activePointerId = null
      rail.classList.remove('is-dragging')
      setGlobalDragState(false)
      if (releaseId !== null) {
        try {
          if (rail.hasPointerCapture(releaseId)) {
            rail.releasePointerCapture(releaseId)
          }
        } catch {
          // Ignore release errors
        }
      }
      syncThumb()
      scheduleHide()
      if (!isContainerMode) {
        window.dispatchEvent(new CustomEvent(SCROLLBAR_DRAG_END_EVENT))
      }
    }

    const onRailPointerUp = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return
      finishDrag(e.pointerId)
    }

    const onLostPointerCapture = () => {
      finishDrag()
    }

    const scrollTarget: EventTarget | null = isContainerMode ? targetRef?.current ?? null : window
    scrollTarget?.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', requestSync, { passive: true })

    rail.addEventListener('pointerenter', onPointerEnter)
    rail.addEventListener('pointerleave', onPointerLeave)
    rail.addEventListener('pointerdown', onRailPointerDown)
    rail.addEventListener('pointermove', onRailPointerMove)
    rail.addEventListener('pointerup', onRailPointerUp)
    rail.addEventListener('pointercancel', onRailPointerUp)
    rail.addEventListener('lostpointercapture', onLostPointerCapture)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(requestSync)
      const el = getTarget()
      if (el) ro.observe(el)
      if (!isContainerMode && document.body) ro.observe(document.body)
      ro.observe(rail)
    }

    let mo: MutationObserver | null = null
    if (isContainerMode && typeof MutationObserver !== 'undefined') {
      const el = getTarget()
      if (el) {
        mo = new MutationObserver(requestSync)
        mo.observe(el, { childList: true, subtree: true })
      }
    }

    // Initial silent metric sync (does NOT reveal at rest)
    syncThumb()

    return () => {
      if (isDragging) finishDrag()
      clearHideTimer()
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      scrollTarget?.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', requestSync)
      rail.removeEventListener('pointerenter', onPointerEnter)
      rail.removeEventListener('pointerleave', onPointerLeave)
      rail.removeEventListener('pointerdown', onRailPointerDown)
      rail.removeEventListener('pointermove', onRailPointerMove)
      rail.removeEventListener('pointerup', onRailPointerUp)
      rail.removeEventListener('pointercancel', onRailPointerUp)
      rail.removeEventListener('lostpointercapture', onLostPointerCapture)
      ro?.disconnect()
      mo?.disconnect()
    }
  }, [hideDelayMs, targetRef])

  return (
    <div
      ref={railRef}
      className={`overlay-scrollbar${targetRef ? ' is-contained' : ''}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      <div ref={thumbRef} className="overlay-scrollbar-thumb" />
    </div>
  )
}

export default OverlayScrollbar
