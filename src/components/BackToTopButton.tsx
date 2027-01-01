import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'

type BackToTopButtonProps = {
  /** Scroll distance (px) at which the button appears (default 420) */
  showAfter?: number
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const readViewportScrollY = () =>
  Math.max(
    window.scrollY || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0,
  )

/**
 * Floating back-to-top button placed in the outer bottom-right gutter beside
 * infinite-scroll list pages (ChartListPage, PlayerRankPage, SkinListPage).
 */
export function BackToTopButton({ showAfter = 420 }: BackToTopButtonProps) {
  const { lang } = useI18n()
  const [visible, setVisible] = useState(false)
  const visibleRef = useRef(false)
  const btnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const hideBefore = Math.max(0, showAfter - 60)

    const sync = () => {
      const y = readViewportScrollY()
      const next = visibleRef.current ? y >= hideBefore : y >= showAfter
      if (next !== visibleRef.current) {
        if (!next && document.activeElement === btnRef.current) {
          btnRef.current?.blur()
        }
        visibleRef.current = next
        setVisible(next)
      }
    }

    sync()
    const rafId = window.requestAnimationFrame(sync)
    window.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('scrollend', sync, { passive: true })
    window.addEventListener('resize', sync, { passive: true })
    window.addEventListener('orientationchange', sync, { passive: true })
    window.addEventListener('pageshow', sync, { passive: true })
    document.addEventListener('scroll', sync, { passive: true })
    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', sync)
      window.removeEventListener('scrollend', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      window.removeEventListener('pageshow', sync)
      document.removeEventListener('scroll', sync)
    }
  }, [showAfter])

  // Mirror visibility onto `:root[data-btt-visible]` so sibling floating controls
  // (e.g. FeedbackFab) always yield vertical space even on browsers with buggy
  // or unsupported `:root:has(.descendant.is-visible)` invalidation (WebKit/Safari, older engines).
  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement?.dataset) return
    if (visible) {
      document.documentElement.dataset.bttVisible = '1'
    } else {
      delete document.documentElement.dataset.bttVisible
    }
  }, [visible])

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && document.documentElement?.dataset) {
        delete document.documentElement.dataset.bttVisible
      }
    }
  }, [])

  const label = ct(lang, 'common.backToTop')

  const handleClick = () => {
    if (typeof window === 'undefined') return
    btnRef.current?.blur()
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }

  return (
    <button
      ref={btnRef}
      type="button"
      className={`clarity-list-top${visible ? ' is-visible' : ''}`}
      aria-label={label}
      title={label}
      aria-hidden={!visible || undefined}
      tabIndex={visible ? 0 : -1}
      onClick={handleClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 19V5" />
        <path d="M5.5 11.5L12 5l6.5 6.5" />
      </svg>
    </button>
  )
}

export default BackToTopButton
