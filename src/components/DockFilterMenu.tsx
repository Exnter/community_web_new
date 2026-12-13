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
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null)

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

  // Position portaled popover relative to trigger with viewport clamping
  useLayoutEffect(() => {
    if (!portal || !open || typeof window === 'undefined') {
      setPortalStyle(null)
      return
    }

    const updatePos = () => {
      const btn = triggerRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const menuW = menuRef.current?.offsetWidth || 144
      const vw = document.documentElement.clientWidth
      const margin = 10
      const rawLeft = align === 'start' ? rect.left : rect.right - menuW
      const clampedLeft = Math.max(margin, Math.min(rawLeft, vw - menuW - margin))
      setPortalStyle({
        top: Math.round(rect.bottom + 8),
        left: Math.round(clampedLeft),
      })
    }

    updatePos()
    window.addEventListener('resize', updatePos, { passive: true })
    window.addEventListener('scroll', updatePos, { passive: true, capture: true })
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
    }
  }, [portal, open, align])

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !dockVisible) return
    clearLeaveTimer()
    if (!open) {
      hoverOpenedAtRef.current = performance.now()
      onOpen()
    }
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return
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

  const popoverClassName = `dock-filter-popover${layout === 'grid2' ? ' is-grid2' : ''}${align === 'start' ? ' is-align-start' : ''}${portal ? ' is-portaled' : ''}`

  const popoverNode = open ? (
    <div
      ref={menuRef}
      className={popoverClassName}
      style={portal ? (portalStyle ?? { visibility: 'hidden' }) : undefined}
      role="menu"
      aria-label={ariaLabel}
      onPointerEnter={portal ? handlePointerEnter : undefined}
      onPointerLeave={portal ? handlePointerLeave : undefined}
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

      {popoverNode && (portal && typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode)}
    </div>
  )
}

export default DockFilterMenu
