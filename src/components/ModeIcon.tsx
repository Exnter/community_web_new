import type { CSSProperties } from 'react'

export type ModeKey =
  | 'key'
  | 'step'
  | 'catch'
  | 'pad'
  | 'taiko'
  | 'ring'
  | 'slide'
  | 'live'
  | 'cube'

const NUMBER_TO_MODE: Record<number, ModeKey> = {
  0: 'key',
  1: 'step',
  3: 'catch',
  4: 'pad',
  5: 'taiko',
  6: 'ring',
  7: 'slide',
  8: 'live',
  9: 'cube',
}

const STRING_TO_MODE: Record<string, ModeKey> = {
  key: 'key',
  step: 'step',
  setp: 'step',
  catch: 'catch',
  pad: 'pad',
  taiko: 'taiko',
  ring: 'ring',
  slide: 'slide',
  live: 'live',
  ll: 'live',
  cube: 'cube',
}

export function resolveModeKey(mode?: number | string | null): ModeKey | undefined {
  if (mode === undefined || mode === null) return undefined
  if (typeof mode === 'number') return NUMBER_TO_MODE[mode]
  const trimmed = mode.trim().toLowerCase()
  if (!trimmed) return undefined
  if (trimmed in STRING_TO_MODE) return STRING_TO_MODE[trimmed]
  const num = Number(trimmed)
  if (Number.isFinite(num)) return NUMBER_TO_MODE[num]
  return undefined
}

type ModeIconProps = {
  mode?: number | string | null
  size?: number
  className?: string
  style?: CSSProperties
}

/**
 * Monochrome Clarity SVG icon set faithfully redrawn from the official
 * Malody V tag icons (`样式参考/模式圖標.psd`). Uses `currentColor` so size
 * and color adapt freely across light/dark themes and active/inactive pills.
 */
export function ModeIcon({ mode, size = 14, className, style }: ModeIconProps) {
  const key = resolveModeKey(mode)
  if (!key) return null

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className ? `mode-icon ${className}` : 'mode-icon'}
      style={style}
    >
      {key === 'key' && (
        <>
          {/* Left lane: top note + tall hold bar */}
          <rect x="3.2" y="2.6" width="4.2" height="3.6" rx="1" fill="currentColor" />
          <rect x="3.2" y="8.2" width="4.2" height="13.2" rx="1" fill="currentColor" />
          {/* Middle lane: mid note + bottom note */}
          <rect x="9.9" y="9.4" width="4.2" height="3.6" rx="1" fill="currentColor" />
          <rect x="9.9" y="17.8" width="4.2" height="3.6" rx="1" fill="currentColor" />
          {/* Right lane: tall hold bar + bottom note */}
          <rect x="16.6" y="2.6" width="4.2" height="13.2" rx="1" fill="currentColor" />
          <rect x="16.6" y="17.8" width="4.2" height="3.6" rx="1" fill="currentColor" />
        </>
      )}

      {key === 'catch' && (
        <>
          {/* Left falling stem + fruit ring */}
          <rect x="6.7" y="2.8" width="2.2" height="5.2" rx="1.1" fill="currentColor" />
          <circle cx="7.8" cy="13.4" r="2.7" stroke="currentColor" strokeWidth="2.1" />
          {/* Right fruit ring + falling stem */}
          <circle cx="16.2" cy="6.2" r="2.7" stroke="currentColor" strokeWidth="2.1" />
          <rect x="15.1" y="11.4" width="2.2" height="5.2" rx="1.1" fill="currentColor" />
          {/* Bottom catcher bar */}
          <rect x="3.2" y="18.6" width="17.6" height="2.6" rx="1.3" fill="currentColor" />
        </>
      )}

      {key === 'pad' && (
        <>
          {/* 2x2 rounded pad grid with diagonal hollow/filled contrast */}
          <rect x="3.4" y="3.4" width="6.4" height="6.4" rx="1.2" stroke="currentColor" strokeWidth="2" />
          <rect x="13.2" y="2.4" width="8.4" height="8.4" rx="1.8" fill="currentColor" />
          <rect x="2.4" y="13.2" width="8.4" height="8.4" rx="1.8" fill="currentColor" />
          <rect x="14.2" y="14.2" width="6.4" height="6.4" rx="1.2" stroke="currentColor" strokeWidth="2" />
        </>
      )}

      {key === 'taiko' && (
        <>
          {/* Drum rim + vertical Don/Ka split + inner arcs */}
          <circle cx="12" cy="12" r="9.1" stroke="currentColor" strokeWidth="2.1" />
          <line x1="12" y1="2.9" x2="12" y2="21.1" stroke="currentColor" strokeWidth="2" />
          <path
            d="M 9.1 6.9 A 5.6 5.6 0 0 0 9.1 17.1"
            stroke="currentColor"
            strokeOpacity="0.46"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M 14.9 6.9 A 5.6 5.6 0 0 1 14.9 17.1"
            stroke="currentColor"
            strokeOpacity="0.46"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </>
      )}

      {key === 'ring' && (
        <>
          {/* Outer ring arc interrupted around overlapping top-right orb */}
          <path
            d="M 10.0 6.4 A 7.3 7.3 0 1 0 17.6 13.9"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M 9.6 9.7 A 4.1 4.1 0 1 0 14.3 14.4"
            stroke="currentColor"
            strokeOpacity="0.46"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="16.4" cy="7.6" r="4.5" stroke="currentColor" strokeWidth="2.1" />
        </>
      )}

      {key === 'slide' && (
        <>
          {/* Bold chevron rail + 3 horizontal guide dashes */}
          <path
            d="M 6.0 3.6 L 15.2 12 L 6.0 20.4"
            stroke="currentColor"
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line x1="3.4" y1="12" x2="8.8" y2="12" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          <line x1="15.0" y1="4.0" x2="20.2" y2="4.0" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          <line x1="15.0" y1="20.0" x2="20.2" y2="20.0" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        </>
      )}

      {key === 'live' && (
        <>
          {/* Tapered hold beam leading to hollow tip target (evenodd ring cutout) */}
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M 10.1 3.7 L 19.3 6.2 A 2.85 2.85 0 1 1 16.8 11.4 L 8.9 6.6 A 1.55 1.55 0 0 1 10.1 3.7 Z M 18.2 7.45 A 1.45 1.45 0 1 0 18.2 10.35 A 1.45 1.45 0 1 0 18.2 7.45 Z"
            fill="currentColor"
          />
          {/* 3 arc touch targets */}
          <circle cx="4.8" cy="12.4" r="2.45" fill="currentColor" />
          <circle cx="7.4" cy="18.5" r="2.45" stroke="currentColor" strokeWidth="1.95" />
          <circle cx="14.5" cy="17.2" r="2.45" stroke="currentColor" strokeWidth="1.95" />
        </>
      )}

      {key === 'cube' && (
        <>
          {/* Regular upright hexagon + inner left-pointing core + 2 bevel ticks */}
          <path
            d="M 12 2.6 L 20.1 7.3 L 20.1 16.7 L 12 21.4 L 3.9 16.7 L 3.9 7.3 Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M 11.4 12 L 17.2 8.4 L 17.2 15.6 Z" fill="currentColor" />
          <line x1="7.1" y1="9.6" x2="10.7" y2="7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="7.1" y1="14.4" x2="10.7" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </>
      )}

      {key === 'step' && (
        <>
          {/* 4-direction rounded dance pads */}
          <rect x="9.1" y="2.6" width="5.8" height="5.8" rx="1.6" fill="currentColor" />
          <rect x="9.1" y="15.6" width="5.8" height="5.8" rx="1.6" fill="currentColor" />
          <rect x="2.6" y="9.1" width="5.8" height="5.8" rx="1.6" fill="currentColor" />
          <rect x="15.6" y="9.1" width="5.8" height="5.8" rx="1.6" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

export default ModeIcon
