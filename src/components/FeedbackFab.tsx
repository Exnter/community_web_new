import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n'
import { isFeedbackInspectFrame } from '../utils/feedbackTarget'
import { normalizeDecodedPathname } from '../utils/security'
import { vt } from '../utils/v3Text'

const OFFICIAL_QQ_GROUP = '397756023'
const OFFICIAL_DISCORD_URL = 'https://discord.gg/Ya4A8zsQ8d'
const OFFICIAL_DISCORD_DISPLAY = 'discord.gg/Ya4A8zsQ8d'
const HOVER_CLOSE_DELAY_MS = 180

const HIDDEN_FAB_PREFIXES = [
  '/feedback',
  '/accounts/password_reset',
  '/accounts/activate',
  '/accounts/confirm_email',
]

const canUseDesktopHover = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', 'true')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    ta.style.pointerEvents = 'none'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export function FeedbackFab() {
  const { pathname, search, hash } = useLocation()
  const { lang } = useI18n()
  const { toast } = useToast()

  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [qqCopied, setQqCopied] = useState(false)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const copiedTimerRef = useRef<number | null>(null)
  const hoverOpenedAtRef = useRef(0)

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      clearCloseTimer()
      if (
        typeof document !== 'undefined' &&
        rootRef.current?.contains(document.activeElement) &&
        document.activeElement !== triggerRef.current
      ) {
        if (restoreFocus) {
          triggerRef.current?.focus()
        } else if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
      }
      setOpen(false)
      setPinned(false)
    },
    [clearCloseTimer],
  )

  useEffect(() => {
    closeMenu()
  }, [pathname, search, hash, closeMenu])

  useEffect(() => {
    return () => {
      clearCloseTimer()
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
    }
  }, [clearCloseTimer])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (ev: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      if (ev.target instanceof Node && root.contains(ev.target)) return
      closeMenu()
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') closeMenu(true)
    }
    const onFocusOut = (ev: FocusEvent) => {
      const root = rootRef.current
      if (!root) return
      const nextTarget = ev.relatedTarget
      if (nextTarget instanceof Node && root.contains(nextTarget)) return
      if (nextTarget !== null) closeMenu(false)
    }
    const root = rootRef.current
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    root?.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      root?.removeEventListener('focusout', onFocusOut)
    }
  }, [open, closeMenu])

  if (isFeedbackInspectFrame()) return null
  const normalizedPath = normalizeDecodedPathname(pathname)
  if (
    HIDDEN_FAB_PREFIXES.some(
      (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
    )
  ) {
    return null
  }

  const currentUrl = `${pathname}${search}${hash}`
  const targetHref = `/feedback?url=${encodeURIComponent(currentUrl)}`
  const label = vt(lang, 'feedbackFab.label')
  const title = vt(lang, 'feedbackFab.title')

  const handlePointerEnter = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType === 'touch' || !canUseDesktopHover()) return
    clearCloseTimer()
    if (!open) {
      hoverOpenedAtRef.current = performance.now()
      setOpen(true)
    }
  }

  const handlePointerLeave = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType === 'touch' || !canUseDesktopHover()) return
    if (pinned) return
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      closeMenu(false)
    }, HOVER_CLOSE_DELAY_MS)
  }

  const handleTriggerClick = () => {
    clearCloseTimer()
    if (open) {
      if (!pinned && performance.now() - hoverOpenedAtRef.current < 360) {
        setPinned(true)
        return
      }
      closeMenu()
    } else {
      hoverOpenedAtRef.current = 0
      setOpen(true)
      setPinned(true)
    }
  }

  const handleCopyQq = async () => {
    const ok = await copyTextToClipboard(OFFICIAL_QQ_GROUP)
    if (!ok) {
      toast(vt(lang, 'common.copyFailed'), 'error')
      return
    }
    setQqCopied(true)
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current)
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null
      setQqCopied(false)
    }, 1800)
    toast(vt(lang, 'feedbackFab.qqCopyToast', { id: OFFICIAL_QQ_GROUP }), 'success')
  }

  return (
    <div
      ref={rootRef}
      className={`feedback-fab-root${open ? ' is-open' : ''}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <div
        className={`feedback-fab-menu${open ? ' is-open' : ''}`}
        role="menu"
        aria-label={title}
        aria-hidden={!open}
        inert={!open}
      >
        <button
          type="button"
          role="menuitem"
          className="feedback-fab-item"
          tabIndex={open ? 0 : -1}
          onClick={handleCopyQq}
        >
          <span className="feedback-fab-item-icon is-qq" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <span className="feedback-fab-item-body">
            <span className="feedback-fab-item-title">{vt(lang, 'feedbackFab.qqTitle')}</span>
            <span className="feedback-fab-item-sub mono num">{OFFICIAL_QQ_GROUP}</span>
          </span>
          <span className={`feedback-fab-item-trail${qqCopied ? ' is-copied' : ''}`} aria-hidden="true">
            {qqCopied ? (
              vt(lang, 'feedbackFab.qqCopied')
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
          </span>
        </button>

        <a
          href={OFFICIAL_DISCORD_URL}
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          className="feedback-fab-item"
          tabIndex={open ? 0 : -1}
          onClick={() => closeMenu(false)}
        >
          <span className="feedback-fab-item-icon is-discord" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
            </svg>
          </span>
          <span className="feedback-fab-item-body">
            <span className="feedback-fab-item-title">{vt(lang, 'feedbackFab.discordTitle')}</span>
            <span className="feedback-fab-item-sub mono">{OFFICIAL_DISCORD_DISPLAY}</span>
          </span>
          <span className="feedback-fab-item-trail" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 17 17 7" />
              <path d="M7 7h10v10" />
            </svg>
          </span>
        </a>

        <span className="feedback-fab-divider" role="separator" />

        <a
          href={targetHref}
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          className="feedback-fab-item is-primary"
          tabIndex={open ? 0 : -1}
          onClick={() => closeMenu(false)}
        >
          <span className="feedback-fab-item-icon is-site" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M12 8v4" />
              <path d="M12 15h.01" />
            </svg>
          </span>
          <span className="feedback-fab-item-body">
            <span className="feedback-fab-item-title">{vt(lang, 'feedbackFab.siteTitle')}</span>
            <span className="feedback-fab-item-sub">{vt(lang, 'feedbackFab.siteSub')}</span>
          </span>
          <span className="feedback-fab-item-trail" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 17 17 7" />
              <path d="M7 7h10v10" />
            </svg>
          </span>
        </a>
      </div>

      <button
        ref={triggerRef}
        type="button"
        className="feedback-fab"
        aria-label={title}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={handleTriggerClick}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="feedback-fab-icon"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <path d="M12 8v4" />
          <path d="M12 15h.01" />
        </svg>
        <span className="feedback-fab-label">{label}</span>
      </button>
    </div>
  )
}

export default FeedbackFab
