import { useEffect, useRef, type RefObject } from 'react'

type OverlayScrollbarProps = {
  /** Optional scrollable container ref; omits to bind to main window viewport */
  targetRef?: RefObject<HTMLElement | null>
  /** Idle delay in ms before fading out after scroll stops */
  hideDelayMs?: number
  className?: string
}

const MIN_THUMB_PX = 36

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
    let dragStartY = 0
    let dragStartScrollTop = 0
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

      const ratio = clientHeight / Math.max(1, scrollHeight)
      const thumbHeight = Math.max(MIN_THUMB_PX, Math.min(trackHeight, Math.round(trackHeight * ratio)))
      const maxThumbOffset = Math.max(0, trackHeight - thumbHeight)
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0
      const thumbY = progress * maxThumbOffset

      thumb.style.height = `${thumbHeight}px`
      thumb.style.transform = `translate3d(0, ${thumbY.toFixed(2)}px, 0)`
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
      requestSync()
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

    const onThumbPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !scrollable) return
      e.preventDefault()
      e.stopPropagation()
      isDragging = true
      dragStartY = e.clientY
      dragStartScrollTop = readMetrics().scrollTop
      rail.classList.add('is-dragging', 'is-visible')
      clearHideTimer()
      thumb.setPointerCapture(e.pointerId)
    }

    const onThumbPointerMove = (e: PointerEvent) => {
      if (!isDragging) return
      const { maxScroll } = readMetrics()
      const trackHeight = rail.clientHeight
      const thumbHeight = thumb.offsetHeight
      const maxThumbOffset = Math.max(1, trackHeight - thumbHeight)
      const deltaY = e.clientY - dragStartY
      const nextTop = Math.min(
        maxScroll,
        Math.max(0, dragStartScrollTop + (deltaY / maxThumbOffset) * maxScroll)
      )
      scrollToValue(nextTop)
    }

    const endDrag = (e: PointerEvent) => {
      if (!isDragging) return
      isDragging = false
      rail.classList.remove('is-dragging')
      if (thumb.hasPointerCapture(e.pointerId)) {
        thumb.releasePointerCapture(e.pointerId)
      }
      scheduleHide()
    }

    const onRailPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.target === thumb || !scrollable) return
      const rect = rail.getBoundingClientRect()
      const thumbHeight = thumb.offsetHeight
      const maxThumbOffset = Math.max(1, rect.height - thumbHeight)
      const clickOffset = Math.min(
        maxThumbOffset,
        Math.max(0, e.clientY - rect.top - thumbHeight / 2)
      )
      const { maxScroll } = readMetrics()
      scrollToValue((clickOffset / maxThumbOffset) * maxScroll)
      reveal()
    }

    const scrollTarget: EventTarget | null = isContainerMode ? targetRef?.current ?? null : window
    scrollTarget?.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', requestSync, { passive: true })

    rail.addEventListener('pointerenter', onPointerEnter)
    rail.addEventListener('pointerleave', onPointerLeave)
    rail.addEventListener('pointerdown', onRailPointerDown)
    thumb.addEventListener('pointerdown', onThumbPointerDown)
    thumb.addEventListener('pointermove', onThumbPointerMove)
    thumb.addEventListener('pointerup', endDrag)
    thumb.addEventListener('pointercancel', endDrag)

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
      clearHideTimer()
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      scrollTarget?.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', requestSync)
      rail.removeEventListener('pointerenter', onPointerEnter)
      rail.removeEventListener('pointerleave', onPointerLeave)
      rail.removeEventListener('pointerdown', onRailPointerDown)
      thumb.removeEventListener('pointerdown', onThumbPointerDown)
      thumb.removeEventListener('pointermove', onThumbPointerMove)
      thumb.removeEventListener('pointerup', endDrag)
      thumb.removeEventListener('pointercancel', endDrag)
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
