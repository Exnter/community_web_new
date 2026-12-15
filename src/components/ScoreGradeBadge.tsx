import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'

export type ScoreGradeBadgeProps = {
  hasTooltip: boolean
  pill: ReactNode
  tooltip?: ReactNode
  ariaLabel?: string
  className?: string
}

type BadgeOpenListener = (openedId: string) => void

const badgeOpenListeners = new Set<BadgeOpenListener>()

const broadcastBadgeOpen = (openedId: string) => {
  badgeOpenListeners.forEach((listener) => listener(openedId))
}

const SCROLL_DISMISS_THRESHOLD_PX = 12

export function ScoreGradeBadge({
  hasTooltip,
  pill,
  tooltip,
  ariaLabel,
  className,
}: ScoreGradeBadgeProps): ReactElement {
  const instanceId = useId()
  const tooltipId = `${instanceId}-tip`
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  const closeBadge = useCallback(() => {
    setOpen(false)
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      rootRef.current?.contains(document.activeElement)
    ) {
      document.activeElement.blur()
    }
  }, [])

  useEffect(() => {
    if (!open) return

    const onOtherOpen: BadgeOpenListener = (openedId) => {
      if (openedId !== instanceId) {
        closeBadge()
      }
    }
    badgeOpenListeners.add(onOtherOpen)

    const startWinY = window.scrollY
    const startWinX = window.scrollX
    const targetOrigins = new WeakMap<EventTarget, { x: number; y: number }>()

    const onScroll = (e: Event) => {
      if (
        Math.abs(window.scrollY - startWinY) > SCROLL_DISMISS_THRESHOLD_PX ||
        Math.abs(window.scrollX - startWinX) > SCROLL_DISMISS_THRESHOLD_PX
      ) {
        closeBadge()
        return
      }
      const target = e.target
      if (target instanceof HTMLElement) {
        const origin = targetOrigins.get(target)
        if (!origin) {
          targetOrigins.set(target, { x: target.scrollLeft, y: target.scrollTop })
        } else if (
          Math.abs(target.scrollTop - origin.y) > SCROLL_DISMISS_THRESHOLD_PX ||
          Math.abs(target.scrollLeft - origin.x) > SCROLL_DISMISS_THRESHOLD_PX
        ) {
          closeBadge()
        }
      }
    }

    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null
      if (target && rootRef.current?.contains(target)) return
      closeBadge()
    }

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeBadge()
      }
    }

    const onResize = () => closeBadge()

    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', onResize, { passive: true })

    return () => {
      badgeOpenListeners.delete(onOtherOpen)
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, instanceId, closeBadge])

  if (!hasTooltip || !tooltip) {
    return (
      <div className={`grade-cell${className ? ` ${className}` : ''}`}>
        {pill}
      </div>
    )
  }

  const handleToggle = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    setOpen((prev) => {
      const next = !prev
      if (next) {
        broadcastBadgeOpen(instanceId)
      } else {
        e.currentTarget.blur()
      }
      return next
    })
  }

  return (
    <div
      ref={rootRef}
      className={`grade-cell is-interactive${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
      data-stop-row-click="true"
    >
      <button
        type="button"
        className="grade-cell-trigger"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-describedby={tooltipId}
        data-stop-row-click="true"
        onClick={handleToggle}
      >
        {pill}
      </button>
      <div
        id={tooltipId}
        className="grade-tooltip mono"
        role="tooltip"
        data-stop-row-click="true"
        onClick={(e) => e.stopPropagation()}
      >
        {tooltip}
      </div>
    </div>
  )
}

export default ScoreGradeBadge
