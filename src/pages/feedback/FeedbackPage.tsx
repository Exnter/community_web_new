import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import BackLink from '../../components/BackLink'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { saveTalk } from '../../network/pageAccount'
import {
  buildFeedbackThreadHref,
  buildFeedbackTopicKey,
  normalizeFeedbackTargetPath,
  serializeFeedbackPayload,
  type FeedbackPathValidation,
} from '../../utils/feedbackPayload'
import {
  resolveFeedbackTarget,
  type ResolvedFeedbackTarget,
} from '../../utils/feedbackTarget'
import { vt } from '../../utils/v3Text'
import './FeedbackPage.css'

type SelectedModuleItem = {
  instanceKey: string
  tag: string
  element: Element
}

type SubmittedResult = {
  threadHref: string
}

type InspectMode = 'mark' | 'interact'

const TOUCH_MOVE_SLOP_PX = 10
const SYNTHETIC_MOUSE_GUARD_MS = 450

const OPEN_OVERLAY_SELECTOR = [
  '.bm-charts-popover',
  '.song-chart-popover',
  '.dock-filter-popover',
  '.nav-flyout-curtain.is-open',
  '.clarity-dropdown',
  '.mod-tooltip',
  '[role="tooltip"]',
].join(', ')

const CSS_HOVER_TRIGGER_SELECTOR = '.first5-slot, .grade-cell'

const FREEZE_LEAVE_EVENTS = [
  'pointerleave',
  'pointerout',
  'mouseleave',
  'mouseout',
  'blur',
  'focusout',
] as const

const FREEZE_ENTER_EVENTS = [
  'pointerenter',
  'pointerover',
  'mouseenter',
  'mouseover',
] as const

const INTERACT_NAV_BLOCK_SELECTOR = [
  'a[href]',
  '.flyout-link-lg',
  '.flyout-link-sm',
  '.mobile-nav-tile',
  '.mobile-nav-links a',
  '.mobile-nav-links button',
  '.brand-pill',
  '.bm-pop-row',
].join(', ')

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return (target as HTMLElement).isContentEditable === true
}

const getUrlErrorMessage = (
  lang: string,
  reason: Extract<FeedbackPathValidation, { ok: false }>['reason'],
): string => {
  switch (reason) {
    case 'empty':
      return vt(lang, 'feedbackPage.urlErrEmpty')
    case 'cross-origin':
      return vt(lang, 'feedbackPage.urlErrCrossOrigin')
    case 'self':
      return vt(lang, 'feedbackPage.urlErrSelf')
    default:
      return vt(lang, 'feedbackPage.urlErrInvalid')
  }
}

const INSPECT_STYLE_CSS = `
html[data-fb-mode="mark"], html[data-fb-mode="mark"] body, html[data-fb-mode="mark"] body * {
  user-select: none !important;
  -webkit-user-select: none !important;
}
html[data-fb-frozen="1"] [data-fb-pin-hover="1"] .first5-popover {
  opacity: 1 !important;
  visibility: visible !important;
  transform: translateY(0) scale(1) !important;
  pointer-events: auto !important;
  transition: none !important;
}
html[data-fb-frozen="1"] [data-fb-pin-hover="1"] .grade-tooltip {
  opacity: 1 !important;
  visibility: visible !important;
  transform: translateX(-50%) translateY(0) scale(1) !important;
  pointer-events: auto !important;
  transition: none !important;
}
html[data-fb-frozen="1"] .mod-tooltip,
html[data-fb-frozen="1"] .first5-popover,
html[data-fb-frozen="1"] .grade-tooltip,
html[data-fb-frozen="1"] [role="tooltip"] {
  pointer-events: auto !important;
}
[data-fb-overlay-root="1"] {
  position: fixed !important;
  inset: 0 !important;
  pointer-events: none !important;
  z-index: 2147483647 !important;
  overflow: hidden !important;
}
[data-fb-overlay-root="1"] .fb-hover-box {
  position: fixed;
  box-sizing: border-box;
  border: 2px dashed #2B6CB0;
  border-radius: 10px;
  background: rgba(43, 108, 176, 0.04);
  pointer-events: none;
  transition: top 70ms ease-out, left 70ms ease-out, width 70ms ease-out, height 70ms ease-out;
}
[data-fb-overlay-root="1"] .fb-selected-box {
  position: fixed;
  box-sizing: border-box;
  border: 2px solid #2B6CB0;
  border-radius: 10px;
  background: rgba(43, 108, 176, 0.10);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.55) inset;
  pointer-events: none;
}
[data-fb-overlay-root="1"] .fb-selected-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  max-width: calc(100% - 8px);
  padding: 1px 6px;
  border-radius: 999px;
  background: #2B6CB0;
  color: #FFFFFF;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.45;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
[data-fb-overlay-root="1"] .fb-selected-badge.is-compact {
  top: -19px;
  left: 0;
  max-width: 180px;
}
`

export default function FeedbackPage() {
  const { lang } = useI18n()
  const { toast } = useToast()
  const { isLoggedIn, uid, openAuth } = useAuth()
  const [searchParams] = useSearchParams()

  const rawUrlParam = searchParams.get('url') ?? ''

  const initialState = useMemo(() => {
    const trimmed = rawUrlParam.trim()
    if (!trimmed) {
      return {
        input: '/',
        loaded: '/',
        errorReason: null as null | Extract<FeedbackPathValidation, { ok: false }>['reason'],
      }
    }
    const check = normalizeFeedbackTargetPath(trimmed)
    if (check.ok) {
      return { input: check.path, loaded: check.path, errorReason: null }
    }
    return { input: trimmed, loaded: '', errorReason: check.reason }
  }, [rawUrlParam])

  const [urlInput, setUrlInput] = useState(initialState.input)
  const [loadedPath, setLoadedPath] = useState(initialState.loaded)
  const [urlError, setUrlError] = useState(() =>
    initialState.errorReason ? getUrlErrorMessage(lang, initialState.errorReason) : '',
  )
  const [frameReloadKey, setFrameReloadKey] = useState(0)
  const [frameLoading, setFrameLoading] = useState(Boolean(initialState.loaded))

  const [inspectMode, setInspectMode] = useState<InspectMode>('mark')
  const [overlaysFrozen, setOverlaysFrozen] = useState(false)

  const [selectedItems, setSelectedItems] = useState<SelectedModuleItem[]>([])
  const [description, setDescription] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submittedResult, setSubmittedResult] = useState<SubmittedResult | null>(null)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const selectedItemsRef = useRef<SelectedModuleItem[]>(selectedItems)
  selectedItemsRef.current = selectedItems

  const inspectModeRef = useRef<InspectMode>(inspectMode)
  inspectModeRef.current = inspectMode

  const overlaysFrozenRef = useRef<boolean>(overlaysFrozen)
  overlaysFrozenRef.current = overlaysFrozen

  // When an overlay is already open at freeze time (or opens while frozen), block pointerenter/over
  // as well so moving the cursor across sibling cards cannot switch or dismiss it via React delegation.
  const freezeEnterLockedRef = useRef<boolean>(false)

  const attachedDocRef = useRef<Document | null>(null)
  const attachedWinRef = useRef<Window | null>(null)
  const inspectCleanupRef = useRef<(() => void) | null>(null)
  const renderOverlaysRef = useRef<(() => void) | null>(null)
  const clearHoverRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'feedbackPage.title')} · Malody V`
  }, [lang])

  // Re-sync if URL query param changes while staying on /feedback
  useEffect(() => {
    setUrlInput(initialState.input)
    setLoadedPath(initialState.loaded)
    setUrlError(initialState.errorReason ? getUrlErrorMessage(lang, initialState.errorReason) : '')
    setFrameLoading(Boolean(initialState.loaded))
    setSelectedItems([])
    setInspectMode('mark')
    setOverlaysFrozen(false)
    freezeEnterLockedRef.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialState.input, initialState.loaded, initialState.errorReason])

  const applyFreezeStateToDoc = useCallback((nextFrozen: boolean) => {
    const doc = attachedDocRef.current
    const win = attachedWinRef.current
    overlaysFrozenRef.current = nextFrozen
    if (!doc || !doc.documentElement) {
      freezeEnterLockedRef.current = false
      return
    }

    if (nextFrozen) {
      // Snapshot any currently hovered pure-CSS hover triggers (.first5-slot, .grade-cell)
      let pinnedCss = false
      try {
        const hoveredTriggers = doc.querySelectorAll(
          '.first5-slot:hover, .grade-cell:hover',
        )
        hoveredTriggers.forEach((el) => {
          el.setAttribute('data-fb-pin-hover', '1')
          pinnedCss = true
        })
      } catch {
        // Ignore selector errors on non-standard docs
      }

      doc.documentElement.setAttribute('data-fb-frozen', '1')

      // Lock enter/over immediately if an overlay is already visible; otherwise allow entering
      // a trigger and auto-lock the instant its overlay mounts.
      let hasOpen = pinnedCss
      if (!hasOpen) {
        try {
          hasOpen = Boolean(doc.querySelector(OPEN_OVERLAY_SELECTOR))
        } catch {
          hasOpen = false
        }
      }
      freezeEnterLockedRef.current = hasOpen
    } else {
      freezeEnterLockedRef.current = false
      doc.documentElement.removeAttribute('data-fb-frozen')
      try {
        doc.querySelectorAll('[data-fb-pin-hover="1"]').forEach((el) => {
          el.removeAttribute('data-fb-pin-hover')
        })
      } catch {
        // Ignore cleanup errors
      }
      // Close stale frozen hover overlays cleanly on release
      if (win) {
        try {
          const KbdEvent = (win as Window & typeof globalThis).KeyboardEvent ?? KeyboardEvent
          win.dispatchEvent(new KbdEvent('keydown', { key: 'Escape', bubbles: true }))
        } catch {
          // Ignore synthetic event errors
        }
      }
    }

    renderOverlaysRef.current?.()
  }, [])

  const toggleFreezeOverlays = useCallback(() => {
    setOverlaysFrozen((prev) => {
      const next = !prev
      applyFreezeStateToDoc(next)
      return next
    })
  }, [applyFreezeStateToDoc])

  const handleChangeInspectMode = useCallback((mode: InspectMode) => {
    setInspectMode(mode)
    inspectModeRef.current = mode
    const doc = attachedDocRef.current
    if (doc?.documentElement) {
      doc.documentElement.setAttribute('data-fb-mode', mode)
    }
    if (mode === 'interact') {
      clearHoverRef.current?.()
    }
  }, [])

  // Global hotkey `F` on outer window so user can freeze overlays even if iframe doesn't hold focus
  useEffect(() => {
    if (!loadedPath) return
    const onOuterKeyDown = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return
      if (ev.key !== 'f' && ev.key !== 'F') return
      if (isEditableTarget(ev.target)) return
      ev.preventDefault()
      toggleFreezeOverlays()
    }
    window.addEventListener('keydown', onOuterKeyDown)
    return () => window.removeEventListener('keydown', onOuterKeyDown)
  }, [loadedPath, toggleFreezeOverlays])

  const toggleSelection = useCallback((resolved: ResolvedFeedbackTarget) => {
    setSelectedItems((prev) => {
      const idx = prev.findIndex((item) => item.instanceKey === resolved.instanceKey)
      if (idx >= 0) {
        return prev.filter((_, i) => i !== idx)
      }
      return [
        ...prev,
        {
          instanceKey: resolved.instanceKey,
          tag: resolved.tag,
          element: resolved.element,
        },
      ]
    })
  }, [])

  const removeSelectedByKey = useCallback((instanceKey: string) => {
    setSelectedItems((prev) => prev.filter((item) => item.instanceKey !== instanceKey))
  }, [])

  const teardownInspect = useCallback(() => {
    if (inspectCleanupRef.current) {
      inspectCleanupRef.current()
      inspectCleanupRef.current = null
    }
    attachedDocRef.current = null
    attachedWinRef.current = null
    renderOverlaysRef.current = null
    clearHoverRef.current = null
    freezeEnterLockedRef.current = false
  }, [])

  const attachInspectSession = useCallback(() => {
    const iframe = iframeRef.current
    if (!iframe) return

    let doc: Document | null = null
    let win: Window | null = null
    try {
      doc = iframe.contentDocument
      win = iframe.contentWindow
    } catch {
      setFrameLoading(false)
      return
    }
    if (!doc || !win || !doc.documentElement) {
      setFrameLoading(false)
      return
    }
    if (doc.URL === 'about:blank') return
    if (attachedDocRef.current === doc) {
      setFrameLoading(false)
      return
    }

    teardownInspect()
    attachedDocRef.current = doc
    attachedWinRef.current = win
    setFrameLoading(false)

    doc.documentElement.setAttribute('data-fb-mode', inspectModeRef.current)
    if (overlaysFrozenRef.current) {
      doc.documentElement.setAttribute('data-fb-frozen', '1')
    }

    // 1. Inject inspection stylesheet (preserve :hover; disable text selection in mark mode;
    //    force pointer-events & visibility for pinned tooltips when frozen)
    let styleEl = doc.querySelector('style[data-fb-inspect-style="1"]') as HTMLStyleElement | null
    if (!styleEl) {
      styleEl = doc.createElement('style')
      styleEl.setAttribute('data-fb-inspect-style', '1')
      styleEl.textContent = INSPECT_STYLE_CSS
      ;(doc.head ?? doc.documentElement).appendChild(styleEl)
    }

    // 2. Create non-interactive overlay root inside documentElement (outside body)
    let overlayRoot = doc.querySelector('[data-fb-overlay-root="1"]') as HTMLDivElement | null
    if (!overlayRoot) {
      overlayRoot = doc.createElement('div')
      overlayRoot.setAttribute('data-fb-overlay-root', '1')
      doc.documentElement.appendChild(overlayRoot)
    }

    let hoverTarget: ResolvedFeedbackTarget | null = null
    let rafId: number | null = null
    let lastTouchAt = 0
    let lastTouchToggleAt = 0
    const touchState = {
      active: false,
      startX: 0,
      startY: 0,
      startScreenX: 0,
      startScreenY: 0,
      startOuterScrollX: 0,
      startOuterScrollY: 0,
      startInnerScrollX: 0,
      startInnerScrollY: 0,
      moved: false,
      target: null as EventTarget | null,
    }

    const hasScrolledSinceTouchStart = () => {
      const outerX = typeof window !== 'undefined' ? window.scrollX : 0
      const outerY = typeof window !== 'undefined' ? window.scrollY : 0
      return (
        Math.abs(outerX - touchState.startOuterScrollX) >= 4 ||
        Math.abs(outerY - touchState.startOuterScrollY) >= 4 ||
        Math.abs(win!.scrollX - touchState.startInnerScrollX) >= 4 ||
        Math.abs(win!.scrollY - touchState.startInnerScrollY) >= 4
      )
    }

    const renderOverlays = () => {
      if (!doc || !win || !overlayRoot) return
      const currentSelected = selectedItemsRef.current

      if (hoverTarget && !hoverTarget.element.isConnected) {
        hoverTarget = null
      }

      const vw = win.innerWidth || doc.documentElement.clientWidth || 0
      const vh = win.innerHeight || doc.documentElement.clientHeight || 0
      const frag = doc.createDocumentFragment()

      if (inspectModeRef.current === 'mark' && hoverTarget) {
        const rect = hoverTarget.element.getBoundingClientRect()
        if (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom >= 0 &&
          rect.top <= vh &&
          rect.right >= 0 &&
          rect.left <= vw
        ) {
          const hoverBox = doc.createElement('div')
          hoverBox.className = 'fb-hover-box'
          hoverBox.style.top = `${rect.top}px`
          hoverBox.style.left = `${rect.left}px`
          hoverBox.style.width = `${rect.width}px`
          hoverBox.style.height = `${rect.height}px`
          frag.appendChild(hoverBox)
        }
      }

      for (const item of currentSelected) {
        // Keep selections even when transient hover overlays unmount; automatically
        // re-attach highlight box if the same overlay opens again.
        let el: Element | null = item.element.isConnected ? item.element : null
        if (!el && item.instanceKey && doc.body) {
          try {
            el = doc.body.querySelector(`:scope > ${item.instanceKey}`)
          } catch {
            el = null
          }
        }
        if (!el || !el.isConnected) continue
        const rect = el.getBoundingClientRect()
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          rect.bottom < 0 ||
          rect.top > vh ||
          rect.right < 0 ||
          rect.left > vw
        ) {
          continue
        }
        const box = doc.createElement('div')
        box.className = 'fb-selected-box'
        box.style.top = `${rect.top}px`
        box.style.left = `${rect.left}px`
        box.style.width = `${rect.width}px`
        box.style.height = `${rect.height}px`

        const badge = doc.createElement('span')
        badge.className =
          rect.height < 26 && rect.top >= 20
            ? 'fb-selected-badge is-compact'
            : 'fb-selected-badge'
        badge.textContent = item.tag
        box.appendChild(badge)
        frag.appendChild(box)
      }

      overlayRoot.replaceChildren(frag)
    }

    const scheduleRender = () => {
      if (rafId !== null || !win) return
      rafId = win.requestAnimationFrame(() => {
        rafId = null
        renderOverlays()
      })
    }

    renderOverlaysRef.current = scheduleRender

    const blockEvent = (ev: Event) => {
      ev.preventDefault()
      ev.stopPropagation()
      ev.stopImmediatePropagation()
    }

    const onFreezeLeaveCapture = (ev: Event) => {
      if (!overlaysFrozenRef.current) return
      ev.stopImmediatePropagation()
    }

    const onFreezeEnterCapture = (ev: Event) => {
      if (!overlaysFrozenRef.current || !freezeEnterLockedRef.current) return
      ev.stopImmediatePropagation()
    }

    const onClickCapture = (ev: MouseEvent) => {
      if (inspectModeRef.current === 'interact') {
        const targetEl =
          ev.target instanceof Element
            ? ev.target
            : ((ev.target as Node | null)?.parentElement ?? null)
        if (targetEl?.closest(INTERACT_NAV_BLOCK_SELECTOR)) {
          blockEvent(ev)
        }
        return
      }
      blockEvent(ev)
      if (ev.button !== 0) return
      if (Date.now() - lastTouchToggleAt < SYNTHETIC_MOUSE_GUARD_MS) return
      const resolved = resolveFeedbackTarget(ev.target, doc!)
      if (resolved) {
        toggleSelection(resolved)
      }
    }

    const onBlockedInMarkMode = (ev: Event) => {
      if (inspectModeRef.current === 'interact') {
        if (ev.type === 'submit') {
          blockEvent(ev)
        }
        return
      }
      blockEvent(ev)
    }

    const onKeyDownCapture = (ev: KeyboardEvent) => {
      if (
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        !ev.repeat &&
        (ev.key === 'f' || ev.key === 'F') &&
        !isEditableTarget(ev.target)
      ) {
        blockEvent(ev)
        toggleFreezeOverlays()
        return
      }
      if (inspectModeRef.current === 'interact') return
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return
      const targetEl =
        ev.target instanceof Element
          ? ev.target
          : ((ev.target as Node | null)?.parentElement ?? null)
      if (
        targetEl &&
        targetEl.closest(
          'a, button, [role="button"], input, select, textarea, summary, [tabindex]',
        )
      ) {
        blockEvent(ev)
      }
    }

    const onHoverMove = (ev: MouseEvent | PointerEvent) => {
      if ('pointerType' in ev && ev.pointerType === 'touch') return
      if (Date.now() - lastTouchAt < SYNTHETIC_MOUSE_GUARD_MS) return

      // If user enabled Freeze Overlays before hovering, automatically pin pure-CSS hover triggers
      // (.first5-slot, .grade-cell) the moment the cursor enters them.
      if (overlaysFrozenRef.current && !freezeEnterLockedRef.current) {
        const rawEl =
          ev.target instanceof Element
            ? ev.target
            : ((ev.target as Node | null)?.parentElement ?? null)
        const cssTrigger = rawEl?.closest?.(CSS_HOVER_TRIGGER_SELECTOR)
        if (cssTrigger) {
          cssTrigger.setAttribute('data-fb-pin-hover', '1')
          freezeEnterLockedRef.current = true
        }
      }

      if (inspectModeRef.current !== 'mark') return

      const resolved = resolveFeedbackTarget(ev.target, doc!)
      const nextKey = resolved?.instanceKey ?? null
      const prevKey = hoverTarget?.instanceKey ?? null
      if (nextKey === prevKey) return
      hoverTarget = resolved
      scheduleRender()
    }

    const clearHover = () => {
      if (!hoverTarget) return
      hoverTarget = null
      scheduleRender()
    }

    clearHoverRef.current = clearHover

    const onTouchStart = (ev: TouchEvent) => {
      lastTouchAt = Date.now()
      if (inspectModeRef.current !== 'mark') return
      if (ev.touches.length !== 1) {
        touchState.active = false
        return
      }
      const touch = ev.touches[0]
      touchState.active = true
      touchState.startX = touch.clientX
      touchState.startY = touch.clientY
      touchState.startScreenX = touch.screenX
      touchState.startScreenY = touch.screenY
      touchState.startOuterScrollX = typeof window !== 'undefined' ? window.scrollX : 0
      touchState.startOuterScrollY = typeof window !== 'undefined' ? window.scrollY : 0
      touchState.startInnerScrollX = win!.scrollX
      touchState.startInnerScrollY = win!.scrollY
      touchState.moved = false
      touchState.target = ev.target
    }

    const onTouchMove = (ev: TouchEvent) => {
      lastTouchAt = Date.now()
      if (inspectModeRef.current !== 'mark' || !touchState.active) return
      if (ev.touches.length !== 1) {
        touchState.active = false
        return
      }
      const touch = ev.touches[0]
      if (
        Math.hypot(touch.clientX - touchState.startX, touch.clientY - touchState.startY) >=
          TOUCH_MOVE_SLOP_PX ||
        Math.hypot(
          touch.screenX - touchState.startScreenX,
          touch.screenY - touchState.startScreenY,
        ) >= TOUCH_MOVE_SLOP_PX ||
        hasScrolledSinceTouchStart()
      ) {
        touchState.moved = true
      }
    }

    const onTouchCancel = () => {
      lastTouchAt = Date.now()
      touchState.active = false
    }

    const onTouchEnd = (ev: TouchEvent) => {
      const now = Date.now()
      lastTouchAt = now
      if (inspectModeRef.current !== 'mark') {
        touchState.active = false
        return
      }
      const scrolled = touchState.active && hasScrolledSinceTouchStart()
      if (scrolled) {
        touchState.moved = true
      }
      if (touchState.active && !touchState.moved && ev.changedTouches.length === 1) {
        if (ev.cancelable) ev.preventDefault()
        ev.stopPropagation()
        ev.stopImmediatePropagation()
        lastTouchToggleAt = now
        hoverTarget = null
        const resolved = resolveFeedbackTarget(ev.target ?? touchState.target, doc!)
        if (resolved) {
          toggleSelection(resolved)
        } else {
          scheduleRender()
        }
      }
      touchState.active = false
    }

    const onInnerScroll = () => {
      if (touchState.active) touchState.moved = true
      scheduleRender()
    }

    const onOuterScroll = () => {
      if (touchState.active) touchState.moved = true
    }

    const OTHER_BLOCKED_EVENTS = [
      'auxclick',
      'dblclick',
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'contextmenu',
      'submit',
      'reset',
      'dragstart',
    ] as const

    FREEZE_LEAVE_EVENTS.forEach((evt) => {
      win!.addEventListener(evt, onFreezeLeaveCapture, { capture: true })
    })
    FREEZE_ENTER_EVENTS.forEach((evt) => {
      win!.addEventListener(evt, onFreezeEnterCapture, { capture: true })
    })
    win.addEventListener('click', onClickCapture as EventListener, { capture: true })
    OTHER_BLOCKED_EVENTS.forEach((evt) => {
      win!.addEventListener(evt, onBlockedInMarkMode, { capture: true })
    })
    win.addEventListener('keydown', onKeyDownCapture as EventListener, { capture: true })
    win.addEventListener('pointermove', onHoverMove as EventListener, {
      capture: true,
      passive: true,
    })
    win.addEventListener('mousemove', onHoverMove as EventListener, {
      capture: true,
      passive: true,
    })
    win.addEventListener('touchstart', onTouchStart as EventListener, {
      capture: true,
      passive: true,
    })
    win.addEventListener('touchmove', onTouchMove as EventListener, {
      capture: true,
      passive: true,
    })
    win.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true })
    win.addEventListener('touchend', onTouchEnd as EventListener, {
      capture: true,
      passive: false,
    })
    win.addEventListener('scroll', onInnerScroll, { capture: true, passive: true })
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', onOuterScroll, { capture: true, passive: true })
    }
    win.addEventListener('resize', scheduleRender, { passive: true })
    win.addEventListener('blur', clearHover)
    doc.documentElement.addEventListener('mouseleave', clearHover)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && doc.body) {
      resizeObserver = new ResizeObserver(scheduleRender)
      resizeObserver.observe(doc.body)
    }

    let mutationObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && doc.body) {
      mutationObserver = new MutationObserver(() => {
        // When user pre-enabled Freeze Overlays before hovering, lock enter/over the instant
        // a JS hover popover/tooltip/dropdown opens so moving onto it never dismisses it.
        if (overlaysFrozenRef.current && !freezeEnterLockedRef.current && doc) {
          try {
            if (doc.querySelector(OPEN_OVERLAY_SELECTOR)) {
              freezeEnterLockedRef.current = true
            }
          } catch {
            // Ignore selector errors
          }
        }
        scheduleRender()
      })
      mutationObserver.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      })
    }

    renderOverlays()

    inspectCleanupRef.current = () => {
      if (rafId !== null && win) {
        win.cancelAnimationFrame(rafId)
        rafId = null
      }
      FREEZE_LEAVE_EVENTS.forEach((evt) => {
        win?.removeEventListener(evt, onFreezeLeaveCapture, { capture: true })
      })
      FREEZE_ENTER_EVENTS.forEach((evt) => {
        win?.removeEventListener(evt, onFreezeEnterCapture, { capture: true })
      })
      win?.removeEventListener('click', onClickCapture as EventListener, { capture: true })
      OTHER_BLOCKED_EVENTS.forEach((evt) => {
        win?.removeEventListener(evt, onBlockedInMarkMode, { capture: true })
      })
      win?.removeEventListener('keydown', onKeyDownCapture as EventListener, { capture: true })
      win?.removeEventListener('pointermove', onHoverMove as EventListener, { capture: true })
      win?.removeEventListener('mousemove', onHoverMove as EventListener, { capture: true })
      win?.removeEventListener('touchstart', onTouchStart as EventListener, { capture: true })
      win?.removeEventListener('touchmove', onTouchMove as EventListener, { capture: true })
      win?.removeEventListener('touchcancel', onTouchCancel, { capture: true })
      win?.removeEventListener('touchend', onTouchEnd as EventListener, { capture: true })
      win?.removeEventListener('scroll', onInnerScroll, { capture: true })
      if (typeof window !== 'undefined') {
        window.removeEventListener('scroll', onOuterScroll, { capture: true })
      }
      win?.removeEventListener('resize', scheduleRender)
      win?.removeEventListener('blur', clearHover)
      doc?.documentElement?.removeEventListener('mouseleave', clearHover)
      doc?.documentElement?.removeAttribute('data-fb-frozen')
      doc?.documentElement?.removeAttribute('data-fb-mode')
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      overlayRoot?.remove()
      styleEl?.remove()
    }
  }, [teardownInspect, toggleSelection, toggleFreezeOverlays])

  // Attach immediately if already loaded (cached iframe), and clean up on reload/unmount
  useEffect(() => {
    if (!loadedPath) {
      teardownInspect()
      setFrameLoading(false)
      return
    }
    setFrameLoading(true)
    const iframe = iframeRef.current
    try {
      const doc = iframe?.contentDocument
      if (doc && doc.readyState === 'complete' && doc.URL !== 'about:blank') {
        attachInspectSession()
      }
    } catch {
      // Ignore cross-origin edge check
    }
    return () => {
      teardownInspect()
    }
  }, [loadedPath, frameReloadKey, attachInspectSession, teardownInspect])

  // Re-sync iframe overlays whenever React selection state changes
  useEffect(() => {
    renderOverlaysRef.current?.()
  }, [selectedItems])

  const uniqueModules = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of selectedItems) {
      if (!seen.has(item.tag)) {
        seen.add(item.tag)
        out.push(item.tag)
      }
    }
    return out
  }, [selectedItems])

  const handleLoadUrl = (ev: FormEvent) => {
    ev.preventDefault()
    const check = normalizeFeedbackTargetPath(urlInput)
    if (!check.ok) {
      setUrlError(getUrlErrorMessage(lang, check.reason))
      return
    }
    setUrlError('')
    setUrlInput(check.path)
    setSelectedItems([])
    setSubmittedResult(null)
    setInspectMode('mark')
    setOverlaysFrozen(false)
    freezeEnterLockedRef.current = false
    if (check.path === loadedPath) {
      setFrameReloadKey((k) => k + 1)
    } else {
      setLoadedPath(check.path)
    }
  }

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (submitting) return

    if (!isLoggedIn) {
      toast(vt(lang, 'feedbackPage.guestTitle'), 'warning')
      openAuth('signin')
      return
    }

    const activePath = loadedPath || urlInput
    const pathCheck = normalizeFeedbackTargetPath(activePath)
    if (!pathCheck.ok) {
      const msg = getUrlErrorMessage(lang, pathCheck.reason)
      setUrlError(msg)
      toast(msg, 'warning')
      return
    }

    if (!description.trim()) {
      const msg = vt(lang, 'feedbackPage.descRequired')
      setSubmitError(msg)
      toast(msg, 'warning')
      textareaRef.current?.focus()
      return
    }

    const serialized = serializeFeedbackPayload({
      url: pathCheck.path,
      modules: uniqueModules,
      description,
    })
    if (!serialized.ok) {
      const msg =
        serialized.reason === 'too-large'
          ? vt(lang, 'feedbackPage.tooLarge')
          : serialized.reason === 'empty-description'
            ? vt(lang, 'feedbackPage.descRequired')
            : vt(lang, 'feedbackPage.urlErrInvalid')
      setSubmitError(msg)
      toast(msg, 'error')
      return
    }

    setSubmitError('')
    setSubmitting(true)
    const targetUid = uid ?? 0
    if (targetUid <= 1) {
      setSubmitting(false)
      toast(vt(lang, 'feedbackPage.guestTitle'), 'warning')
      openAuth('signin')
      return
    }

    try {
      const resp = await saveTalk({
        key: buildFeedbackTopicKey(targetUid),
        content: serialized.content,
        hasOwner: 1,
      })

      if (resp && resp.code === 0) {
        setSubmittedResult({
          threadHref: buildFeedbackThreadHref(targetUid),
        })
        toast(vt(lang, 'feedbackPage.submitSuccess'), 'success')
      } else {
        const msg = vt(lang, 'feedbackPage.submitFailed')
        setSubmitError(msg)
        toast(msg, 'error')
      }
    } catch {
      const msg = vt(lang, 'feedbackPage.submitFailed')
      setSubmitError(msg)
      toast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSendAnother = () => {
    setSubmittedResult(null)
    setDescription('')
    setSelectedItems([])
    setSubmitError('')
  }

  return (
    <div className="feedback-page">
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/" fallbackLabel={vt(lang, 'error.goHome')} />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'feedbackPage.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'feedbackPage.sub')}</p>
          </div>
        </div>
      </section>

      {!isLoggedIn && (
        <div className="feedback-banner" role="region" aria-label={vt(lang, 'feedbackPage.guestTitle')}>
          <div className="feedback-banner-body">
            <p className="feedback-banner-title">{vt(lang, 'feedbackPage.guestTitle')}</p>
            <p className="feedback-banner-desc">{vt(lang, 'feedbackPage.guestHint')}</p>
          </div>
          <div className="feedback-banner-actions">
            <button
              type="button"
              className="btn-ink btn-sm"
              onClick={() => openAuth('signin')}
            >
              {vt(lang, 'feedbackPage.guestAction')}
            </button>
          </div>
        </div>
      )}

      {submittedResult && (
        <div className="feedback-banner is-success" role="status">
          <div className="feedback-banner-body">
            <p className="feedback-banner-title">
              {vt(lang, 'feedbackPage.submitSuccess')}
            </p>
          </div>
          <div className="feedback-banner-actions">
            <Link href={submittedResult.threadHref} className="btn-ink btn-sm">
              {vt(lang, 'feedbackPage.viewThread')}
            </Link>
            <button
              type="button"
              className="btn-white btn-sm"
              onClick={handleSendAnother}
            >
              {vt(lang, 'feedbackPage.sendAnother')}
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Same-Origin URL Input (Required) */}
      <section className="feedback-card">
        <div className="feedback-step-head">
          <h2 className="feedback-step-title">
            {vt(lang, 'feedbackPage.step1Title')}
            <span className="feedback-required-star" aria-hidden="true">*</span>
          </h2>
        </div>
        <p className="feedback-step-hint">{vt(lang, 'feedbackPage.step1Hint')}</p>

        <form className="feedback-url-form" onSubmit={handleLoadUrl}>
          <input
            type="text"
            className={`feedback-url-input${urlError ? ' is-invalid' : ''}`}
            value={urlInput}
            onChange={(ev) => {
              setUrlInput(ev.target.value)
              if (urlError) setUrlError('')
            }}
            placeholder={vt(lang, 'feedbackPage.urlPlaceholder')}
            aria-label={vt(lang, 'feedbackPage.step1Title')}
            aria-required="true"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button type="submit" className="btn-ink">
            {vt(lang, 'feedbackPage.loadBtn')}
          </button>
        </form>

        {urlError && (
          <p className="feedback-inline-err" role="alert">
            {urlError}
          </p>
        )}
      </section>

      {/* Step 2: Interactive Inspection Iframe */}
      <section className="feedback-card">
        <div className="feedback-step-head">
          <h2 className="feedback-step-title">{vt(lang, 'feedbackPage.step2Title')}</h2>
          {loadedPath && (
            <div className="feedback-frame-meta">
              <div
                className="feedback-mode-seg"
                role="group"
                aria-label={vt(lang, 'feedbackPage.step2Title')}
              >
                <button
                  type="button"
                  className={`feedback-mode-btn${inspectMode === 'mark' ? ' is-active' : ''}`}
                  aria-pressed={inspectMode === 'mark'}
                  onClick={() => handleChangeInspectMode('mark')}
                >
                  {vt(lang, 'feedbackPage.modeMark')}
                </button>
                <button
                  type="button"
                  className={`feedback-mode-btn${inspectMode === 'interact' ? ' is-active' : ''}`}
                  aria-pressed={inspectMode === 'interact'}
                  onClick={() => handleChangeInspectMode('interact')}
                >
                  {vt(lang, 'feedbackPage.modeInteract')}
                </button>
              </div>

              <button
                type="button"
                className={`feedback-freeze-btn${overlaysFrozen ? ' is-active' : ''}`}
                aria-pressed={overlaysFrozen}
                title={vt(lang, 'feedbackPage.freezeHint')}
                onClick={toggleFreezeOverlays}
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {overlaysFrozen ? (
                    <>
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </>
                  ) : (
                    <>
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 9.9-1" />
                    </>
                  )}
                </svg>
                <span>
                  {overlaysFrozen
                    ? vt(lang, 'feedbackPage.unfreezeBtn')
                    : vt(lang, 'feedbackPage.freezeBtn')}
                </span>
                <kbd className="feedback-kbd">F</kbd>
              </button>

              <span className="feedback-path-pill" title={loadedPath}>
                {vt(lang, 'feedbackPage.loadedPath', { path: loadedPath })}
              </span>
            </div>
          )}
        </div>
        <p className="feedback-step-hint">{vt(lang, 'feedbackPage.step2Hint')}</p>

        {loadedPath && inspectMode === 'interact' && (
          <div className="feedback-interact-notice" role="status">
            <span>{vt(lang, 'feedbackPage.interactBanner')}</span>
            <button
              type="button"
              className="feedback-interact-back-btn"
              onClick={() => handleChangeInspectMode('mark')}
            >
              {vt(lang, 'feedbackPage.modeMark')}
            </button>
          </div>
        )}

        {loadedPath ? (
          <div
            className={`feedback-inspect-stage${overlaysFrozen ? ' is-frozen' : ''}${inspectMode === 'interact' ? ' is-interact' : ''}`}
          >
            <iframe
              ref={iframeRef}
              key={`${loadedPath}::${frameReloadKey}`}
              data-feedback-inspect="1"
              name="malody-feedback-inspect"
              src={loadedPath}
              title={vt(lang, 'feedbackPage.loadedPath', { path: loadedPath })}
              className="feedback-inspect-frame"
              onLoad={attachInspectSession}
            />
            {frameLoading && (
              <div className="feedback-frame-loading" aria-live="polite">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{vt(lang, 'feedbackPage.loadingFrame')}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="feedback-step-hint">{vt(lang, 'feedbackPage.urlPlaceholder')}</p>
        )}
      </section>

      {/* Step 3: Detailed Input & Submit (Required) */}
      <section className="feedback-card">
        <div className="feedback-step-head">
          <h2 className="feedback-step-title">
            {vt(lang, 'feedbackPage.step3Title')}
            <span className="feedback-required-star" aria-hidden="true">*</span>
          </h2>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="feedback-composer-box">
            <div className="feedback-tag-strip">
              <div className="feedback-tag-strip-head">
                <span className="feedback-tag-strip-title">
                  {vt(lang, 'feedbackPage.selectedModules', { count: selectedItems.length })}
                </span>
                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    className="feedback-clear-btn"
                    onClick={() => setSelectedItems([])}
                  >
                    {vt(lang, 'feedbackPage.clearModules')}
                  </button>
                )}
              </div>

              {selectedItems.length > 0 ? (
                <div className="feedback-tag-pills">
                  {selectedItems.map((item) => (
                    <span key={item.instanceKey} className="feedback-module-pill">
                      <span className="feedback-module-hash" aria-hidden="true">
                        #
                      </span>
                      <span className="feedback-module-name">{item.tag}</span>
                      <button
                        type="button"
                        className="feedback-module-remove"
                        aria-label={vt(lang, 'feedbackPage.removeTag', { tag: item.tag })}
                        onClick={() => removeSelectedByKey(item.instanceKey)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="feedback-no-tags">
                  {vt(lang, 'feedbackPage.noModulesHint')}
                </span>
              )}
            </div>

            <textarea
              ref={textareaRef}
              className="feedback-textarea"
              value={description}
              onChange={(ev) => {
                setDescription(ev.target.value)
                if (submitError) setSubmitError('')
              }}
              placeholder={vt(lang, 'feedbackPage.descPlaceholder')}
              aria-label={vt(lang, 'feedbackPage.step3Title')}
              aria-required="true"
            />
          </div>

          {submitError && (
            <p className="feedback-inline-err" role="alert" style={{ marginTop: 12 }}>
              {submitError}
            </p>
          )}

          <div className="feedback-composer-foot" style={{ marginTop: 14 }}>
            <button
              type="submit"
              className="btn-ink"
              disabled={submitting}
            >
              {submitting && <span className="loading-spinner" aria-hidden="true" />}
              {submitting
                ? vt(lang, 'feedbackPage.submitting')
                : vt(lang, 'feedbackPage.submit')}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
