import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import { useI18n } from '../i18n'

export interface SubtabsBarProps {
  /** Active tab key; triggers animated underline glide whenever it changes after mount. */
  activeKey: string | number | boolean
  /** Optional extra layout dependency (e.g. dynamic tab count) that resyncs without animation. */
  layoutKey?: string | number
  /** Optional trailing content rendered inside `.subtabs-line` to the right of `.subtabs-row`. */
  extra?: ReactNode
  /** Optional accessible label for the `role="tablist"` container. */
  ariaLabel?: string
  /** Optional extra className on `.subtabs-line`. */
  className?: string
  /** Tab buttons or links (`role="tab"`, `className="subtab"`, `aria-selected={...}`). */
  children: ReactNode
}

export function SubtabsBar({
  activeKey,
  layoutKey,
  extra,
  ariaLabel,
  className,
  children,
}: SubtabsBarProps) {
  const { lang } = useI18n()
  const rowRef = useRef<HTMLDivElement>(null)
  const gliderRef = useRef<HTMLSpanElement>(null)
  const prevActiveRef = useRef<string | number | boolean | null>(null)

  const syncScrollShadows = useCallback(() => {
    const rowEl = rowRef.current
    if (!rowEl) return
    const hasLeft = rowEl.scrollLeft > 4
    const hasRight = rowEl.scrollLeft + rowEl.clientWidth < rowEl.scrollWidth - 4
    rowEl.classList.toggle('has-scroll-left', hasLeft)
    rowEl.classList.toggle('has-scroll-right', hasRight)
  }, [])

  const syncGlider = useCallback((animate: boolean, ensureVisible = false) => {
    const rowEl = rowRef.current
    const gliderEl = gliderRef.current
    if (!rowEl || !gliderEl) return
    const activeEl = rowEl.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!activeEl) {
      syncScrollShadows()
      return
    }
    const rowRect = rowEl.getBoundingClientRect()
    const tabRect = activeEl.getBoundingClientRect()
    if (!tabRect.width) {
      syncScrollShadows()
      return
    }
    const tabLeft = tabRect.left - rowRect.left + rowEl.scrollLeft
    rowEl.classList.toggle('subtab-glider-anim', animate)
    gliderEl.style.transform = `translateX(${tabLeft.toFixed(2)}px)`
    gliderEl.style.inlineSize = `${tabRect.width.toFixed(2)}px`
    rowEl.classList.add('has-subtab-glider')
    if (
      ensureVisible &&
      typeof window !== 'undefined' &&
      window.innerWidth <= 860 &&
      rowEl.scrollWidth > rowEl.clientWidth + 2
    ) {
      const maxScroll = Math.max(0, rowEl.scrollWidth - rowEl.clientWidth)
      const targetLeft = Math.max(
        0,
        Math.min(maxScroll, tabLeft - (rowEl.clientWidth - tabRect.width) / 2)
      )
      if (!animate) {
        // Set scrollLeft directly to center active tab on mount without touching vertical page scroll
        rowEl.scrollLeft = targetLeft
      } else {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        if (typeof rowEl.scrollTo === 'function') {
          rowEl.scrollTo({ left: targetLeft, behavior: reduced ? 'auto' : 'smooth' })
        } else {
          rowEl.scrollLeft = targetLeft
        }
      }
    }
    syncScrollShadows()
  }, [syncScrollShadows])

  useLayoutEffect(() => {
    const shouldAnimate = prevActiveRef.current !== null && prevActiveRef.current !== activeKey
    prevActiveRef.current = activeKey
    syncGlider(shouldAnimate, true)
  }, [activeKey, lang, layoutKey, syncGlider])

  useEffect(() => {
    let active = true
    const rowEl = rowRef.current
    const onResize = () => syncGlider(false, false)
    const onScroll = () => syncScrollShadows()
    window.addEventListener('resize', onResize, { passive: true })
    rowEl?.addEventListener('scroll', onScroll, { passive: true })
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) syncGlider(false, false)
      })
    }
    return () => {
      active = false
      window.removeEventListener('resize', onResize)
      rowEl?.removeEventListener('scroll', onScroll)
    }
  }, [syncGlider, syncScrollShadows])

  return (
    <div className={className ? `subtabs-line ${className}` : 'subtabs-line'}>
      <div className="subtabs-row" role="tablist" aria-label={ariaLabel} ref={rowRef}>
        <span className="subtab-glider" ref={gliderRef} aria-hidden="true" />
        {children}
      </div>
      {extra}
    </div>
  )
}
