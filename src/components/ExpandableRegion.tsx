import { useEffect, useRef, useState, type ReactNode } from 'react'

type ExpandableRegionProps = {
  /** Whether the tail region is expanded */
  expanded: boolean
  /**
   * Enable horizontal shadow bleed during animation and `overflow: visible`
   * once settled open (for card grids/lists with drop shadows or hover popovers).
   */
  bleed?: boolean
  /** Extra class on the outer `.expand-region` grid shell */
  className?: string
  /** Class applied to the inner content wrapper (e.g. grid/list class) */
  bodyClassName?: string
  /** Semantic tag for the inner content wrapper */
  as?: 'div' | 'ol' | 'ul'
  children: ReactNode
}

const SETTLE_FALLBACK_MS = 410

/**
 * Apple Curtain smooth `0fr <-> 1fr` disclosure wrapper for expandable list/grid tails.
 *
 * - Keeps zero layout shift & zero negative vertical margin twitch.
 * - Uses `inert` + `aria-hidden` while collapsed so hidden controls are not tab-reachable.
 * - When `bleed` is set, expands horizontal clip margins during transition and switches
 *   to `overflow: visible` once open & settled so card shadows and hover popovers never clip.
 */
export function ExpandableRegion({
  expanded,
  bleed = false,
  className,
  bodyClassName,
  as = 'div',
  children,
}: ExpandableRegionProps) {
  const shellRef = useRef<HTMLDivElement>(null)
  const [settled, setSettled] = useState(expanded)

  useEffect(() => {
    if (!expanded) {
      setSettled(false)
      return
    }
    if (typeof window === 'undefined') {
      setSettled(true)
      return
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setSettled(true)
      return
    }
    const el = shellRef.current
    if (!el) {
      setSettled(true)
      return
    }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      setSettled(true)
    }
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target === el && ev.propertyName === 'grid-template-rows') {
        finish()
      }
    }
    el.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, SETTLE_FALLBACK_MS)
    return () => {
      el.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
    }
  }, [expanded])

  const BodyTag = as
  const shellClasses = [
    'expand-region',
    expanded ? 'is-open' : '',
    bleed ? 'is-bleed' : '',
    expanded && settled ? 'is-settled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={shellRef}
      className={shellClasses}
      aria-hidden={!expanded || undefined}
      inert={!expanded ? true : undefined}
    >
      <div className="expand-region-inner">
        <BodyTag
          className={bodyClassName ? `expand-region-body ${bodyClassName}` : 'expand-region-body'}
        >
          {children}
        </BodyTag>
      </div>
    </div>
  )
}

/** Subtle rotating chevron matching `.adv-toggle-chevron` for expand/collapse triggers */
export function ExpandChevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      className={`expand-toggle-chevron${expanded ? ' is-open' : ''}`}
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 6.25 8 10.25 12 6.25"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default ExpandableRegion
