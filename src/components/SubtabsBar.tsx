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

  const syncGlider = useCallback((animate: boolean) => {
    const rowEl = rowRef.current
    const gliderEl = gliderRef.current
    if (!rowEl || !gliderEl) return
    const activeEl = rowEl.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!activeEl) return
    const rowRect = rowEl.getBoundingClientRect()
    const tabRect = activeEl.getBoundingClientRect()
    if (!tabRect.width) return
    rowEl.classList.toggle('subtab-glider-anim', animate)
    gliderEl.style.transform = `translateX(${(tabRect.left - rowRect.left + rowEl.scrollLeft).toFixed(2)}px)`
    gliderEl.style.inlineSize = `${tabRect.width.toFixed(2)}px`
    rowEl.classList.add('has-subtab-glider')
    if (
      animate &&
      typeof window !== 'undefined' &&
      window.innerWidth <= 860 &&
      rowEl.scrollWidth > rowEl.clientWidth + 2
    ) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
    }
  }, [])

  useLayoutEffect(() => {
    const shouldAnimate = prevActiveRef.current !== null && prevActiveRef.current !== activeKey
    prevActiveRef.current = activeKey
    syncGlider(shouldAnimate)
  }, [activeKey, lang, layoutKey, syncGlider])

  useEffect(() => {
    let active = true
    const onResize = () => syncGlider(false)
    window.addEventListener('resize', onResize)
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) syncGlider(false)
      })
    }
    return () => {
      active = false
      window.removeEventListener('resize', onResize)
    }
  }, [syncGlider])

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
