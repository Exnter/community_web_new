import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'

type FloatingPageRailProps = {
  /** 1-based page number currently in view */
  currentPage: number
  /** Total available pages */
  totalPages: number
  /** Whether a page jump/load is currently in flight */
  loading?: boolean
  /** Scroll threshold (px) before the back-to-top button appears (default 360) */
  showTopAfter?: number
  /** Triggered when the user submits a target page number */
  onJumpToPage: (targetPage: number) => void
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
 * Outer bottom-right floating navigation rail for auto-loading paginated boards
 * (e.g. ScorePage): stacks a Back-to-Top circular button above a click-to-jump
 * page indicator pill that expands leftward into an inline numeric jump form.
 */
export function FloatingPageRail({
  currentPage,
  totalPages,
  loading = false,
  showTopAfter = 360,
  onJumpToPage,
}: FloatingPageRailProps) {
  const { lang } = useI18n()
  const [showTop, setShowTop] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const showTopRef = useRef(false)
  const topBtnRef = useRef<HTMLButtonElement | null>(null)
  const pillRef = useRef<HTMLButtonElement | null>(null)
  const editorRef = useRef<HTMLFormElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const hideBefore = Math.max(0, showTopAfter - 60)

    const sync = () => {
      const y = readViewportScrollY()
      const next = showTopRef.current ? y >= hideBefore : y >= showTopAfter
      if (next !== showTopRef.current) {
        if (!next && document.activeElement === topBtnRef.current) {
          topBtnRef.current?.blur()
        }
        showTopRef.current = next
        setShowTop(next)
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
  }, [showTopAfter])

  useEffect(() => {
    if (!editing) return
    const handleOutside = (ev: PointerEvent) => {
      if (editorRef.current && !editorRef.current.contains(ev.target as Node)) {
        setEditing(false)
      }
    }
    const handleGlobalKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        setEditing(false)
        window.requestAnimationFrame(() => pillRef.current?.focus())
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('keydown', handleGlobalKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('keydown', handleGlobalKeyDown)
    }
  }, [editing])

  const openEditor = () => {
    if (totalPages <= 1) return
    setDraft(String(Math.max(1, Math.min(totalPages, currentPage))))
    setEditing(true)
    window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault()
    if (loading) return
    const trimmed = draft.trim()
    setEditing(false)
    window.requestAnimationFrame(() => pillRef.current?.focus())
    if (!trimmed) return
    const parsed = Number.parseInt(trimmed, 10)
    if (!Number.isFinite(parsed)) return
    const clamped = Math.max(1, Math.min(totalPages, parsed))
    onJumpToPage(clamped)
  }

  const handleKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      setEditing(false)
      window.requestAnimationFrame(() => pillRef.current?.focus())
    }
  }

  const handleBackToTop = () => {
    if (typeof window === 'undefined') return
    setEditing(false)
    topBtnRef.current?.blur()
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }

  const backToTopLabel = ct(lang, 'common.backToTop')
  const jumpLabel = ct(lang, 'score.pageJump.label')
  const jumpHint = ct(lang, 'score.pageJump.hint')
  const showPager = totalPages > 1

  // Mirror rail state onto `:root` data attributes for universal browser clearance
  // without depending solely on `:root:has(...)` dynamic invalidation.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement?.dataset) return
    if (showTop) {
      document.documentElement.dataset.pageRailTop = '1'
    } else {
      delete document.documentElement.dataset.pageRailTop
    }
  }, [showTop])

  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement?.dataset) return
    if (showPager) {
      document.documentElement.dataset.pageRailPager = '1'
    } else {
      delete document.documentElement.dataset.pageRailPager
    }
  }, [showPager])

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && document.documentElement?.dataset) {
        delete document.documentElement.dataset.pageRailTop
        delete document.documentElement.dataset.pageRailPager
      }
    }
  }, [])

  return (
    <aside
      className={`floating-page-rail${editing ? ' is-editing' : ''}`}
      aria-label={jumpLabel}
    >
      <button
        ref={topBtnRef}
        type="button"
        className={`floating-rail-top-btn${showTop ? ' is-visible' : ''}`}
        aria-label={backToTopLabel}
        title={backToTopLabel}
        aria-hidden={!showTop || undefined}
        tabIndex={showTop ? 0 : -1}
        onClick={handleBackToTop}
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

      {showPager &&
        (editing ? (
          <form
            ref={editorRef}
            className="floating-page-editor"
            onSubmit={handleSubmit}
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="go"
              autoComplete="off"
              autoFocus
              className="floating-page-input mono num"
              value={draft}
              aria-label={jumpLabel}
              placeholder={String(currentPage)}
              size={Math.max(2, String(totalPages).length + 1)}
              maxLength={String(totalPages).length + 1}
              onChange={(ev) => setDraft(ev.target.value.replace(/[^\d]/g, ''))}
              onKeyDown={handleKeyDown}
            />
            <span className="floating-page-slash num" aria-hidden="true">
              / {totalPages}
            </span>
            <button
              type="submit"
              className="floating-page-go"
              disabled={loading}
              aria-label={jumpLabel}
              title={jumpLabel}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </button>
          </form>
        ) : (
          <button
            ref={pillRef}
            type="button"
            className="floating-page-pill"
            title={jumpHint}
            aria-label={`${jumpLabel}: ${currentPage} / ${totalPages}`}
            onClick={openEditor}
          >
            <span className="floating-page-cur num">{currentPage}</span>
            <span className="floating-page-sep" aria-hidden="true" />
            <span className="floating-page-total num">{totalPages}</span>
          </button>
        ))}
    </aside>
  )
}

export default FloatingPageRail
