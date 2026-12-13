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
      const y = window.scrollY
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
    window.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('scrollend', sync, { passive: true })
    return () => {
      window.removeEventListener('scroll', sync)
      window.removeEventListener('scrollend', sync)
    }
  }, [showAfter])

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
      className={`back-to-top-btn${visible ? ' is-visible' : ''}`}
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
