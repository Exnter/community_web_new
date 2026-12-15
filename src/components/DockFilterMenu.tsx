import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

export type DockFilterOption<T extends string | number> = {
  value: T
  label: string
  icon?: ReactNode
  /** Span full width when rendered inside a 2-column menu grid (e.g. "All Modes") */
  fullWidth?: boolean
}

type DockFilterMenuProps<T extends string | number> = {
  /** Active option value */
  value: T
  /** Available menu options */
  options: Array<DockFilterOption<T>>
  /** Accessible label for the menu trigger and popover */
  ariaLabel: string
  /** Optional leading icon rendered inside the trigger capsule (e.g. ModeIcon or Sort icon) */
  triggerIcon?: ReactNode
  /** Visible trigger label (typically the active option label) */
  triggerLabel: string
  /** Whether the dropdown menu is currently open */
  open: boolean
  /** Whether the parent floating dock is visible (controls tabIndex) */
  dockVisible: boolean
  /** Grid column layout inside popover ('single' for Sort, 'grid2' for Game Mode) */
  layout?: 'single' | 'grid2'
  /** Horizontal popover alignment relative to trigger ('end' by default) */
  align?: 'start' | 'end'
  /** Render popover via document.body portal with fixed positioning (avoids overflow clipping) */
  portal?: boolean
  /** Automatically portal the popover on compact mobile viewports (<= 860px, default true) */
  autoPortalMobile?: boolean
  /** Optional extra class on wrapper */
  className?: string
  /** Request opening this menu */
  onOpen: () => void
  /** Request closing this menu */
  onClose: () => void
  /** Called when an option is selected */
  onSelect: (value: T) => void
}

const HOVER_LEAVE_DELAY_MS = 135
const HOVER_CLICK_GUARD_MS = 320

const canUseDesktopHover = () =>
  typeof window === 'undefined' ||
  window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches !== false

const swallowTouchGhostClick = (x: number, y: number) => {
  if (typeof window === 'undefined') return
  const onGhostClick = (ev: MouseEvent) => {
    if (Math.hypot(ev.clientX - x, ev.clientY - y) <= 32) {
      ev.preventDefault()
      ev.stopPropagation()
      ev.stopImmediatePropagation()
    }
    cleanup()
  }
  const timer = window.setTimeout(cleanup, 360)
  function cleanup() {
    window.clearTimeout(timer)
    window.removeEventListener('click', onGhostClick, true)
  }
  window.addEventListener('click', onGhostClick, true)
}

/**
 * Hover-expanded frosted dropdown capsule for single-row sticky search docks.
 *
 * - Desktop mouse/pen: opens immediately on hover, switches cleanly across sibling
 *   menus without overlap, and uses a small grace delay + invisible gap bridge so
 *   moving the pointer down into the menu never causes flicker.
 * - Touch & keyboard: taps/Enter/ArrowDown toggle cleanly without synthetic hover conflict.
 * - Active option inside the dropdown uses high-contrast monochrome black highlight.
 */
export function DockFilterMenu<T extends string | number>({
  value,
  options,
  ariaLabel,
  triggerIcon,
  triggerLabel,
  open,
  dockVisible,
  layout = 'single',
  align = 'end',
  portal = false,
  autoPortalMobile = true,
  className,
  onOpen,
  onClose,
  onSelect,
}: DockFilterMenuProps<T>) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const leaveTimerRef = useRef<number | null>(null)
  const hoverOpenedAtRef = useRef<number>(0)
  const onCloseRef = useRef(onClose)
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null)
  const [placedAbove, setPlacedAbove] = useState(false)
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 860px)').matches
      : false,
  )
  const [isTouchOrCompact, setIsTouchOrCompact] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 860px), (hover: none) and (pointer: coarse)').matches
      : false,
  )

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mqCompact = window.matchMedia('(max-width: 860px)')
    const mqTouch = window.matchMedia('(max-width: 860px), (hover: none) and (pointer: coarse)')
    const syncCompact = () => setIsCompactViewport(mqCompact.matches)
    const syncTouch = () => setIsTouchOrCompact(mqTouch.matches)
    syncCompact()
    syncTouch()
    mqCompact.addEventListener('change', syncCompact)
    mqTouch.addEventListener('change', syncTouch)
    return () => {
      mqCompact.removeEventListener('change', syncCompact)
      mqTouch.removeEventListener('change', syncTouch)
    }
  }, [])

  const effectivePortal = portal || (autoPortalMobile && isCompactViewport)

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }

  // Cancel any pending close timer if closed externally (e.g. sibling menu opened or dock hid)
  useEffect(() => {
    if (!open) {
      clearLeaveTimer()
    }
  }, [open])

  useEffect(() => () => clearLeaveTimer(), [])

  // Close on outside click or Escape while open
  useEffect(() => {
    if (!open) return

    const handlePointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node
      const insideTrigger = Boolean(wrapRef.current?.contains(target))
      const insideMenu = Boolean(menuRef.current?.contains(target))
      if (!insideTrigger && !insideMenu) {
        clearLeaveTimer()
        onClose()
      }
    }

    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearLeaveTimer()
        onClose()
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, onClose])

  // Position portaled popover relative to trigger with viewport clamping & mobile bottom-nav clearance
  useLayoutEffect(() => {
    if (!effectivePortal || !open || typeof window === 'undefined') {
      setPortalStyle(null)
      setPlacedAbove(false)
      return
    }

    const updatePos = () => {
      const btn = triggerRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const vw = document.documentElement.clientWidth || window.innerWidth
      const vh = window.innerHeight

      // Auto-close portaled menu if its trigger scrolls completely out of viewport
      if (rect.bottom < 56 || rect.top > vh) {
        clearLeaveTimer()
        onCloseRef.current()
        return
      }

      const isMobile = vw <= 860
      const marginX = isMobile ? 12 : 10
      const topClearance = isMobile ? 68 : 16
      const bottomClearance = isMobile ? 92 : 16
      const gap = 8

      const maxMenuW = Math.max(120, vw - marginX * 2)
      const measuredW = menuRef.current?.offsetWidth || (layout === 'grid2' ? 248 : 144)
      const menuW = Math.min(measuredW, maxMenuW)
      const rawLeft = align === 'start' ? rect.left : rect.right - menuW
      const clampedLeft = Math.max(marginX, Math.min(rawLeft, vw - menuW - marginX))

      const rowCount = layout === 'grid2' ? Math.ceil(options.length / 2) : options.length
      const estimatedH = Math.min(320, rowCount * 44 + 16)
      const measuredH = menuRef.current?.scrollHeight || menuRef.current?.offsetHeight || 0
      const desiredH = measuredH > 0 ? Math.min(measuredH, 360) : estimatedH

      const spaceBelow = Math.max(0, vh - bottomClearance - (rect.bottom + gap))
      const spaceAbove = Math.max(0, rect.top - gap - topClearance)
      const flipAbove = spaceBelow < desiredH && spaceAbove > spaceBelow

      const maxViewportH = Math.max(96, vh - topClearance - bottomClearance)
      const availableH = Math.max(
        96,
        Math.min(flipAbove ? spaceAbove : spaceBelow, maxViewportH),
      )
      const usedH = Math.min(desiredH, availableH)

      let top: number
      if (flipAbove) {
        top = Math.max(topClearance, rect.top - gap - usedH)
      } else {
        const idealTop = rect.bottom + gap
        const maxTop = Math.max(topClearance, vh - bottomClearance - usedH)
        top = Math.max(topClearance, Math.min(idealTop, maxTop))
      }

      setPlacedAbove(flipAbove)
      setPortalStyle({
        top: Math.round(top),
        left: Math.round(clampedLeft),
        maxHeight: Math.round(availableH),
        maxWidth: Math.round(maxMenuW),
        overflowY: desiredH > availableH ? 'auto' : undefined,
      })
    }

    const onScroll = (e: Event) => {
      if (menuRef.current && e.target === menuRef.current) return
      updatePos()
    }

    updatePos()
    window.addEventListener('resize', updatePos, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [effectivePortal, open, align, layout, options.length])

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !dockVisible || !canUseDesktopHover()) return
    clearLeaveTimer()
    if (!open) {
      hoverOpenedAtRef.current = performance.now()
      onOpen()
    }
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !canUseDesktopHover()) return
    clearLeaveTimer()
    if (!open) return
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      onClose()
    }, HOVER_LEAVE_DELAY_MS)
  }

  const handleTriggerClick = () => {
    clearLeaveTimer()
    if (open) {
      // Avoid accidental instant-close if desktop user hovered and immediately clicked
      if (performance.now() - hoverOpenedAtRef.current < HOVER_CLICK_GUARD_MS) {
        return
      }
      onClose()
    } else {
      hoverOpenedAtRef.current = 0
      onOpen()
    }
  }

  const focusOptionAt = (index: number) => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    if (!items || items.length === 0) return
    const wrapped = ((index % items.length) + items.length) % items.length
    items[wrapped]?.focus()
  }

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      clearLeaveTimer()
      if (!open) onOpen()
      const activeIdx = Math.max(
        0,
        options.findIndex((o) => o.value === value),
      )
      window.requestAnimationFrame(() => focusOptionAt(activeIdx))
    }
  }

  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    if (!items || items.length === 0) return
    const currentIdx = Array.from(items).findIndex((el) => el === document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault()
      focusOptionAt(currentIdx < 0 ? 0 : currentIdx + 1)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault()
      focusOptionAt(currentIdx <= 0 ? items.length - 1 : currentIdx - 1)
    } else if (e.key === 'Home') {
      e.preventDefault()
      focusOptionAt(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      focusOptionAt(items.length - 1)
    }
  }

  const handleOptionClick = (optValue: T) => {
    clearLeaveTimer()
    onClose()
    if (optValue !== value) {
      onSelect(optValue)
    }
  }

  const popoverClassName = `dock-filter-popover${layout === 'grid2' ? ' is-grid2' : ''}${align === 'start' ? ' is-align-start' : ''}${effectivePortal ? ' is-portaled' : ''}${placedAbove ? ' is-above' : ''}`

  const popoverNode = open ? (
    <>
      {effectivePortal && isTouchOrCompact && (
        <div
          className="clarity-pop-backdrop is-portal"
          aria-hidden="true"
          onPointerDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            clearLeaveTimer()
            if (e.pointerType === 'touch') {
              swallowTouchGhostClick(e.clientX, e.clientY)
            }
            onClose()
          }}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            clearLeaveTimer()
            onClose()
          }}
        />
      )}
      <div
        ref={menuRef}
        className={popoverClassName}
        style={effectivePortal ? (portalStyle ?? { visibility: 'hidden' }) : undefined}
        role="menu"
        aria-label={ariaLabel}
        onPointerEnter={effectivePortal ? handlePointerEnter : undefined}
        onPointerLeave={effectivePortal ? handlePointerLeave : undefined}
        onKeyDown={handleMenuKeyDown}
      >
        {options.map((opt) => {
          const isActive = opt.value === value
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="menuitemradio"
              aria-checked={isActive}
              className={`dock-filter-option${isActive ? ' is-active' : ''}${opt.fullWidth ? ' is-full' : ''}`}
              onClick={() => handleOptionClick(opt.value)}
            >
              {opt.icon && <span className="dock-filter-option-icon" aria-hidden="true">{opt.icon}</span>}
              <span className="dock-filter-option-label">{opt.label}</span>
            </button>
          )
        })}
      </div>
    </>
  ) : null

  return (
    <div
      ref={wrapRef}
      className={`dock-filter-menu${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <button
        ref={triggerRef}
        type="button"
        className="dock-filter-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${ariaLabel}: ${triggerLabel}`}
        tabIndex={dockVisible ? 0 : -1}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerIcon && <span className="dock-filter-trigger-icon" aria-hidden="true">{triggerIcon}</span>}
        <span className="dock-filter-trigger-label">{triggerLabel}</span>
        <svg
          className="dock-filter-chevron"
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 6.25 8 10.25 12 6.25"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {popoverNode && (effectivePortal && typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode)}
    </div>
  )
}

export default DockFilterMenu
