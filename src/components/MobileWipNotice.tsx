import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'
import { isFeedbackInspectFrame } from '../utils/feedbackTarget'
import ClarityDialog from './ClarityDialog'

const STORAGE_KEY = 'malody.mobileWipNotice.dismissedAt'
/** Suppress re-showing the mobile notice for 12 hours after dismissal */
const COOLDOWN_MS = 12 * 60 * 60 * 1000
const MOBILE_MEDIA_QUERY = '(max-width: 860px)'
const FINE_POINTER_MEDIA_QUERY = '(hover: hover) and (pointer: fine)'

const isFinePointerDevice = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(FINE_POINTER_MEDIA_QUERY).matches

let memoryDismissedAt = 0

const readDismissedAt = (): number => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? Number(raw) : 0
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(parsed, memoryDismissedAt)
    }
  } catch {
    // Private browsing or blocked storage — fall back to in-memory cooldown
  }
  return memoryDismissedAt
}

const writeDismissedAt = (ts: number) => {
  memoryDismissedAt = ts
  try {
    window.localStorage.setItem(STORAGE_KEY, String(ts))
  } catch {
    // Ignore quota / storage access errors
  }
}

/**
 * Non-repeating mobile viewport notice dialog (<= 860px only).
 * Informs phone/small-tablet visitors that mobile adaptation is still in progress
 * and recommends desktop for the complete experience, with a 12-hour cooldown.
 */
export function MobileWipNotice() {
  const { lang } = useI18n()
  const [open, setOpen] = useState(false)
  const inspectFrame = isFeedbackInspectFrame()

  useEffect(() => {
    if (inspectFrame) return
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(MOBILE_MEDIA_QUERY)

    const evaluate = (matches: boolean) => {
      if (!matches) {
        setOpen(false)
        return
      }
      const lastDismissed = readDismissedAt()
      if (Date.now() - lastDismissed >= COOLDOWN_MS) {
        setOpen(true)
      }
    }

    evaluate(mq.matches)

    const onChange = (ev: MediaQueryListEvent) => evaluate(ev.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [inspectFrame])

  const handleDismiss = useCallback(() => {
    writeDismissedAt(Date.now())
    setOpen(false)
  }, [])

  if (inspectFrame) return null

  const allowAutoFocus = open && isFinePointerDevice()

  return (
    <ClarityDialog
      open={open}
      onClose={handleDismiss}
      className="mobile-wip-dialog"
      ariaLabelledBy="mobile-wip-notice-title"
    >
      <div className="dlg-head">
        <div className="mobile-wip-title-row">
          <span className="mobile-wip-icon" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M2 20h20" />
            </svg>
          </span>
          <h2 id="mobile-wip-notice-title">{ct(lang, 'mobile.wip.title')}</h2>
        </div>
        <button
          type="button"
          className="circle-pill dlg-close-btn"
          onClick={handleDismiss}
          aria-label={ct(lang, 'common.close')}
        >
          ✕
        </button>
      </div>
      <div className="dlg-body">
        <p className="mobile-wip-desc">{ct(lang, 'mobile.wip.desc')}</p>
      </div>
      <div className="dlg-foot">
        <button
          type="button"
          className="btn-ink mobile-wip-ok"
          onClick={handleDismiss}
          autoFocus={allowAutoFocus || undefined}
        >
          {ct(lang, 'mobile.wip.ok')}
        </button>
      </div>
    </ClarityDialog>
  )
}

export default MobileWipNotice
