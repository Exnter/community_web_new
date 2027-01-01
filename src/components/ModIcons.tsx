import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'

export type ModKey =
  | 'auto'
  | 'luck'
  | 'flip'
  | 'const'
  | 'dash'
  | 'rush'
  | 'hide'
  | 'origin'
  | 'slow'
  | 'death'
  | 'fair'
  | 'invert'

export type ModDefinition = {
  bit: number
  flag: number
  key: ModKey
  label: string
  i18nKey: string
  /** Official Malody V score multiplier (`null` = unranked / does not submit to standard leaderboard). */
  scoreMultiplier: number | null
}

export const MOD_DEFINITIONS: readonly ModDefinition[] = [
  { bit: 0, flag: 1 << 0, key: 'auto', label: 'Auto', i18nKey: 'chart.ranking.mod.auto', scoreMultiplier: null },
  { bit: 1, flag: 1 << 1, key: 'luck', label: 'Luck', i18nKey: 'chart.ranking.mod.luck', scoreMultiplier: 1.0 },
  { bit: 2, flag: 1 << 2, key: 'flip', label: 'Flip', i18nKey: 'chart.ranking.mod.flip', scoreMultiplier: 1.0 },
  { bit: 3, flag: 1 << 3, key: 'const', label: 'Const', i18nKey: 'chart.ranking.mod.const', scoreMultiplier: 0.95 },
  { bit: 4, flag: 1 << 4, key: 'dash', label: 'Dash', i18nKey: 'chart.ranking.mod.dash', scoreMultiplier: 1.05 },
  { bit: 5, flag: 1 << 5, key: 'rush', label: 'Rush', i18nKey: 'chart.ranking.mod.rush', scoreMultiplier: 1.12 },
  { bit: 6, flag: 1 << 6, key: 'hide', label: 'Hide', i18nKey: 'chart.ranking.mod.hide', scoreMultiplier: 1.0 },
  { bit: 7, flag: 1 << 7, key: 'origin', label: 'Origin', i18nKey: 'chart.ranking.mod.origin', scoreMultiplier: null },
  { bit: 8, flag: 1 << 8, key: 'slow', label: 'Slow', i18nKey: 'chart.ranking.mod.slow', scoreMultiplier: 0.55 },
  { bit: 9, flag: 1 << 9, key: 'death', label: 'Death', i18nKey: 'chart.ranking.mod.death', scoreMultiplier: 1.0 },
  { bit: 10, flag: 1 << 10, key: 'fair', label: 'Fair', i18nKey: 'chart.ranking.mod.fair', scoreMultiplier: null },
  { bit: 11, flag: 1 << 11, key: 'invert', label: 'Invert', i18nKey: 'chart.ranking.mod.invert', scoreMultiplier: 1.0 },
] as const

const MOD_DEF_BY_KEY: Record<ModKey, ModDefinition> = MOD_DEFINITIONS.reduce(
  (acc, item) => {
    acc[item.key] = item
    return acc
  },
  {} as Record<ModKey, ModDefinition>
)

const ALIAS_TO_MOD: Record<string, ModKey> = {
  auto: 'auto',
  自动: 'auto',
  自動: 'auto',
  luck: 'luck',
  random: 'luck',
  随机: 'luck',
  隨機: 'luck',
  flip: 'flip',
  mirror: 'flip',
  镜像: 'flip',
  鏡像: 'flip',
  const: 'const',
  constant: 'const',
  节奏: 'const',
  節奏: 'const',
  定速: 'const',
  dash: 'dash',
  medium: 'dash',
  中速: 'dash',
  rush: 'rush',
  fast: 'rush',
  高速: 'rush',
  hide: 'hide',
  hidden: 'hide',
  fade: 'hide',
  渐隐: 'hide',
  漸隱: 'hide',
  origin: 'origin',
  原始: 'origin',
  slow: 'slow',
  减速: 'slow',
  減速: 'slow',
  death: 'death',
  suddendeath: 'death',
  死亡: 'death',
  fair: 'fair',
  公正: 'fair',
  公平: 'fair',
  invert: 'invert',
  反转: 'invert',
  反轉: 'invert',
}

const NONE_TOKENS = new Set(['none', 'no mod', 'nomod', '无', '無', '无 mod', '無 mod', 'mod なし', '-', '—'])

export function isNoneModToken(mod?: string | null): boolean {
  if (!mod) return true
  const normalized = mod.trim().slice(0, 64).toLowerCase()
  return !normalized || NONE_TOKENS.has(normalized)
}

export function resolveModKey(mod?: number | string | null): ModKey | undefined {
  if (mod === undefined || mod === null) return undefined
  if (typeof mod === 'number') {
    const def = MOD_DEFINITIONS.find((d) => d.bit === mod || d.flag === mod)
    return def?.key
  }
  const normalized = mod.trim().slice(0, 64).toLowerCase()
  if (!normalized || NONE_TOKENS.has(normalized)) return undefined
  if (Object.prototype.hasOwnProperty.call(ALIAS_TO_MOD, normalized)) {
    return ALIAS_TO_MOD[normalized]
  }
  return undefined
}

/**
 * Decodes either a numeric Malody mod bitmask (e.g. `16`, `"20"`) or a
 * delimited mod string (e.g. `"Dash, Flip"`, `"Rush · Hide"`) into ordered `ModKey`s.
 */
export function decodeModKeys(value: unknown, depth = 0): ModKey[] {
  if (value === undefined || value === null || depth > 2) return []

  if (Array.isArray(value)) {
    const found = new Set<ModKey>()
    for (const entry of value.slice(0, 24)) {
      for (const k of decodeModKeys(entry, depth + 1)) found.add(k)
    }
    return MOD_DEFINITIONS.filter((d) => found.has(d.key)).map((d) => d.key)
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return []
    const mask = Math.trunc(value)
    return MOD_DEFINITIONS.filter((d) => (mask & d.flag) !== 0).map((d) => d.key)
  }

  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, 256)
    if (!trimmed) return []
    const lower = trimmed.toLowerCase()
    if (NONE_TOKENS.has(lower)) return []

    // Pure integer string -> treat as bitmask
    if (/^\d+$/.test(trimmed)) {
      const mask = Number(trimmed)
      if (!Number.isFinite(mask) || mask <= 0) return []
      return MOD_DEFINITIONS.filter((d) => (mask & d.flag) !== 0).map((d) => d.key)
    }

    const found = new Set<ModKey>()
    const tokens = lower.split(/[,/|·•+;\s]+/).filter(Boolean).slice(0, 32)
    for (const token of tokens) {
      if (NONE_TOKENS.has(token)) continue
      if (Object.prototype.hasOwnProperty.call(ALIAS_TO_MOD, token)) {
        found.add(ALIAS_TO_MOD[token])
      }
    }
    return MOD_DEFINITIONS.filter((d) => found.has(d.key)).map((d) => d.key)
  }

  return []
}

export function modLabelFor(key: ModKey, t?: (k: string) => string): string {
  const def = MOD_DEF_BY_KEY[key]
  if (!def) return key
  if (t) {
    const translated = t(def.i18nKey)
    if (translated && translated !== def.i18nKey) return translated
  }
  return def.label
}

export type ModScoreTone = 'up' | 'down' | 'neutral' | 'muted'

export function modScoreInfo(key: ModKey): {
  multiplier: number | null
  tone: ModScoreTone
  formatted?: string
} {
  const def = MOD_DEF_BY_KEY[key]
  const m = def ? def.scoreMultiplier : 1.0
  if (m === null) return { multiplier: null, tone: 'muted' }
  const formatted = `${m.toFixed(2)}×`
  if (m > 1) return { multiplier: m, tone: 'up', formatted }
  if (m < 1) return { multiplier: m, tone: 'down', formatted }
  return { multiplier: m, tone: 'neutral', formatted }
}

export type ModIconProps = {
  mod: ModKey
  size?: number
  className?: string
  style?: CSSProperties
  title?: string
}

/**
 * Monochrome two-tone Clarity SVG mod icon set faithfully redrawn from
 * the official Malody V mod artwork (11 official Malody mods + cohesive Invert).
 * Uses `currentColor` (primary 1.0 + structural frame 0.46) so icons adapt
 * seamlessly across light Clarity cards, tinted pills, and dark tooltips.
 */
export function ModIcon({ mod, size = 20, className, style, title }: ModIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
      className={className ? `mod-icon ${className}` : 'mod-icon'}
      style={style}
    >
      {title && <title>{title}</title>}

      {/* Bit 0 — Auto (icon 自动): 8-tooth rounded gear outline + crisp inner ring */}
      {mod === 'auto' && (
        <>
          <path
            d="M 10.76 5.21 L 10.98 2.76 L 13.02 2.76 L 13.24 5.21 L 15.92 6.32 L 17.81 4.74 L 19.26 6.19 L 17.68 8.08 L 18.79 10.76 L 21.24 10.98 L 21.24 13.02 L 18.79 13.24 L 17.68 15.92 L 19.26 17.81 L 17.81 19.26 L 15.92 17.68 L 13.24 18.79 L 13.02 21.24 L 10.98 21.24 L 10.76 18.79 L 8.08 17.68 L 6.19 19.26 L 4.74 17.81 L 6.32 15.92 L 5.21 13.24 L 2.76 13.02 L 2.76 10.98 L 5.21 10.76 L 6.32 8.08 L 4.74 6.19 L 6.19 4.74 L 8.08 6.32 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="3.6" stroke="currentColor" strokeWidth="2.15" />
        </>
      )}

      {/* Bit 1 — Luck (icon 随机): Isometric 3D cube die with 1 / 4 / 2 pips */}
      {mod === 'luck' && (
        <>
          <path
            d="M 12 2.7 L 20.1 7.35 V 16.65 L 12 21.3 L 3.9 16.65 V 7.35 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.85"
            strokeLinejoin="round"
          />
          <path
            d="M 4.1 7.5 L 12 12 L 19.9 7.5 M 12 12 V 21.1"
            stroke="currentColor"
            strokeOpacity="0.44"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Top face: 1 pip */}
          <ellipse cx="12" cy="7.2" rx="1.45" ry="0.95" fill="currentColor" />
          {/* Left face: 4 pips */}
          <circle cx="6.45" cy="11.2" r="1.05" fill="currentColor" />
          <circle cx="9.45" cy="12.9" r="1.05" fill="currentColor" />
          <circle cx="6.45" cy="14.9" r="1.05" fill="currentColor" />
          <circle cx="9.45" cy="16.6" r="1.05" fill="currentColor" />
          {/* Right face: 2 pips */}
          <circle cx="14.6" cy="15.8" r="1.15" fill="currentColor" />
          <circle cx="17.5" cy="12.1" r="1.15" fill="currentColor" />
        </>
      )}

      {/* Bit 2 — Flip (icon 镜像): Opposing mirrored triangles + vertical 3-dash axis */}
      {mod === 'flip' && (
        <>
          <path
            d="M 3.2 4.6 L 9.1 12 L 3.2 19.4 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          <path
            d="M 20.8 4.6 L 14.9 12 L 20.8 19.4 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          <line x1="12" y1="3.4" x2="12" y2="6.6" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
          <line x1="12" y1="10.2" x2="12" y2="13.8" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
          <line x1="12" y1="17.4" x2="12" y2="20.6" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
        </>
      )}

      {/* Bit 3 — Const (icon 节奏): Metronome trapezoid + tilted pendulum with hollow diamond weight */}
      {mod === 'const' && (
        <>
          <path
            d="M 10.6 4.8 C 10.8 3.9 11.5 3.4 12.4 3.4 H 15.0 C 15.9 3.4 16.6 3.9 16.8 4.8 L 19.4 18.8 C 19.6 19.8 18.8 20.6 17.8 20.6 H 9.6 C 8.6 20.6 7.8 19.8 8.0 18.8 L 9.0 13.4"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="13.7"
            y1="7.4"
            x2="13.7"
            y2="16.8"
            stroke="currentColor"
            strokeOpacity="0.3"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Pendulum lower rod, roomier hollow diamond weight, and upper tip */}
          <line x1="13.7" y1="20.5" x2="9.6" y2="12.9" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <path
            d="M 6.9 7.3 L 10.8 8.6 L 9.5 12.6 L 5.6 11.3 Z"
            stroke="currentColor"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          <line x1="6.9" y1="7.3" x2="5.4" y2="4.6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}

      {/* Bit 4 — Dash (icon 中速): Speedometer dome + upper-right needle + mid speed sweep arc */}
      {mod === 'dash' && (
        <>
          <path
            d="M 5.16 19.5 A 9.1 9.1 0 1 1 18.84 19.5 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          {/* Aerodynamic tapered speed sweep from ~9:00 up toward ~1:00 */}
          <path
            d="M 5.20 13.26 A 6.8 6.8 0 0 1 14.55 7.20 L 13.50 9.79 Q 8.8 8.0 5.20 13.26 Z"
            fill="currentColor"
          />
          {/* Exact tangent teardrop needle pointing upper-right (~1:30) */}
          <path
            d="M 13.36 15.34 L 16.68 9.98 L 11.21 13.11 A 1.6 1.6 0 1 0 13.36 15.34 Z"
            fill="currentColor"
          />
        </>
      )}

      {/* Bit 5 — Rush (icon 高速): Speedometer dome + overdrive lower-right needle + full sweep arc */}
      {mod === 'rush' && (
        <>
          <path
            d="M 5.16 19.5 A 9.1 9.1 0 1 1 18.84 19.5 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          {/* Wide high-speed crescent sweep from ~9:00 over top to ~2:45 */}
          <path
            d="M 5.20 13.26 A 6.8 6.8 0 0 1 18.70 12.32 L 15.55 12.87 A 5.3 5.3 0 0 0 5.20 13.26 Z"
            fill="currentColor"
          />
          {/* Exact tangent teardrop needle pushed far lower-right (~3:45) */}
          <path
            d="M 11.94 16.10 L 18.34 16.32 L 12.80 13.11 A 1.6 1.6 0 1 0 11.94 16.10 Z"
            fill="currentColor"
          />
        </>
      )}

      {/* Bit 6 — Hide (icon 渐隐): Crisp '?' above dashed hidden-note bar */}
      {mod === 'hide' && (
        <>
          <path
            d="M 9.1 6.7 C 9.1 4.85 10.55 3.6 12.45 3.6 C 14.3 3.6 15.6 4.75 15.6 6.4 C 15.6 7.8 14.6 8.65 13.25 9.25 C 12.35 9.65 12 10.2 12 11.2"
            stroke="currentColor"
            strokeWidth="2.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="14.1" r="1.2" fill="currentColor" />
          <rect
            x="3.8"
            y="17.1"
            width="16.4"
            height="3.5"
            rx="1.75"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.85"
            strokeDasharray="3.6 2.5"
            strokeLinecap="round"
          />
        </>
      )}

      {/* Bit 7 — Origin (icon 原始): 4 musical staff lines + crisp treble clef */}
      {mod === 'origin' && (
        <>
          <line x1="3.4" y1="6.4" x2="20.6" y2="6.4" stroke="currentColor" strokeOpacity="0.46" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="3.4" y1="10.2" x2="20.6" y2="10.2" stroke="currentColor" strokeOpacity="0.46" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="3.4" y1="14.0" x2="20.6" y2="14.0" stroke="currentColor" strokeOpacity="0.46" strokeWidth="1.65" strokeLinecap="round" />
          <line x1="3.4" y1="17.8" x2="20.6" y2="17.8" stroke="currentColor" strokeOpacity="0.46" strokeWidth="1.65" strokeLinecap="round" />
          <path
            d="M 11.7 13.6 C 11.0 12.6 11.8 11.3 13.1 11.4 C 14.6 11.5 15.2 13.0 14.6 14.5 C 13.9 16.2 11.5 16.9 9.7 15.8 C 7.9 14.6 7.8 11.8 9.6 10.0 L 13.2 6.8 C 14.3 5.7 14.3 3.7 12.9 3.4 C 11.6 3.1 11.0 4.5 11.2 6.4 L 12.1 18.6 C 12.2 20.1 10.9 21.0 9.6 20.5 C 8.7 20.1 8.5 19.0 9.2 18.5"
            stroke="currentColor"
            strokeWidth="2.0"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {/* Bit 8 — Slow (icon 减速): Speedometer dome + low-left needle, no speed trail */}
      {mod === 'slow' && (
        <>
          <path
            d="M 5.16 19.5 A 9.1 9.1 0 1 1 18.84 19.5 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
            strokeLinejoin="round"
          />
          <path
            d="M 11.06 13.21 L 5.88 16.97 L 12.22 16.08 A 1.6 1.6 0 1 0 11.06 13.21 Z"
            fill="currentColor"
          />
        </>
      )}

      {/* Bit 9 — Death (icon 死亡): Stylized rounded skull outline + crisp eyes & nose */}
      {mod === 'death' && (
        <>
          <path
            d="M 5.0 11.4 C 5.0 6.5 8.0 3.6 12 3.6 C 16.0 3.6 19.0 6.5 19.0 11.4 C 19.0 13.6 18.0 15.2 16.6 16.2 V 19.4 C 16.6 19.9 16.2 20.3 15.7 20.3 H 14.5 V 18.2 H 13.2 V 20.3 H 10.8 V 18.2 H 9.5 V 20.3 H 8.3 C 7.8 20.3 7.4 19.9 7.4 19.4 V 16.2 C 6.0 15.2 5.0 13.6 5.0 11.4 Z"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="9.1" cy="11.4" r="1.85" stroke="currentColor" strokeWidth="1.9" />
          <circle cx="14.9" cy="11.4" r="1.85" stroke="currentColor" strokeWidth="1.9" />
          <path d="M 12 13.5 L 10.95 15.55 H 13.05 Z" fill="currentColor" />
        </>
      )}

      {/* Bit 10 — Fair (icon 公正): Balance scale frame + two bright triangular pans */}
      {mod === 'fair' && (
        <>
          <path
            d="M 4.4 6.2 H 19.6 M 12 3.8 V 7.2 M 10.5 19.8 V 9.4 L 12 7.2 L 13.5 9.4 V 19.8 M 4.4 19.8 H 19.6"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 6.0 8.9 L 3.4 16.0 H 8.6 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M 18.0 8.9 L 15.4 16.0 H 20.6 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
        </>
      )}

      {/* Bit 11 — Invert: Cohesive two-tone polarity inversion circle */}
      {mod === 'invert' && (
        <>
          <circle
            cx="12"
            cy="12"
            r="8.7"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.95"
          />
          <path
            d="M 12 6.0 A 6.0 6.0 0 0 1 12 18.0 Z"
            fill="currentColor"
          />
          <line
            x1="12"
            y1="4.6"
            x2="12"
            y2="19.4"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  )
}

export type ModIconsProps = {
  dan?: boolean
  value: unknown
  size?: number
  none?: boolean
  noneLabel?: string
  showLabels?: boolean
  variant?: 'inline' | 'badge' | 'chip' | 'tooltip'
  className?: string
}

type HoverPopoverState = {
  key: ModKey
  anchorX: number
  x: number
  y: number
  placement: 'below' | 'above'
}

export function ModIcons({
  dan = false,
  value,
  size = 20,
  none = false,
  noneLabel,
  showLabels = false,
  variant = 'inline',
  className,
}: ModIconsProps) {
  const { lang, t } = useI18n()
  const keys =
    dan && Array.isArray(value)
      ? [...new Set(value.flatMap((v) => (typeof v === 'string' ? resolveModKey(v) ?? [] : [])))]
      : decodeModKeys(value)
  const labelFor = (key: ModKey) => (dan && key === 'luck' ? 'Random' : modLabelFor(key, t))
  const enablePopover = variant !== 'tooltip'
  const [hoverTip, setHoverTip] = useState<HoverPopoverState | null>(null)
  const rootRef = useRef<HTMLSpanElement>(null)
  const modal = dan && hoverTip ? rootRef.current?.closest('dialog[open]') : null
  const tipRef = useRef<HTMLDivElement>(null)
  const lastPointerTypeRef = useRef<string>('')
  const lastTouchDownAtRef = useRef<number>(0)

  const closeTip = useCallback(() => {
    setHoverTip(null)
  }, [])

  const openTip = useCallback(
    (key: ModKey, el: HTMLElement) => {
      if (!enablePopover || typeof window === 'undefined') return
      const rect = el.getBoundingClientRect()
      const anchorX = rect.left + rect.width / 2
      const viewportW = document.documentElement.clientWidth || window.innerWidth
      const estHalfWidth = viewportW <= 640 ? 128 : 98
      const x = Math.min(
        Math.max(anchorX, estHalfWidth + 12),
        Math.max(estHalfWidth + 12, viewportW - estHalfWidth - 12)
      )
      const flipAbove = rect.bottom + 54 > window.innerHeight && rect.top > 56
      const y = flipAbove ? rect.top - 8 : rect.bottom + 8
      setHoverTip({ key, anchorX, x, y, placement: flipAbove ? 'above' : 'below' })
    },
    [enablePopover]
  )

  useLayoutEffect(() => {
    if (!hoverTip || !tipRef.current || typeof window === 'undefined') return
    // A body portal alone sits behind a native top-layer <dialog>. Promote into its top layer.
    if (modal && tipRef.current.showPopover && !tipRef.current.matches(':popover-open')) {
      tipRef.current.showPopover?.()
    }
    const tipWidth = tipRef.current.offsetWidth
    if (!tipWidth) return
    const viewportW = document.documentElement.clientWidth || window.innerWidth
    const margin = 12
    const halfW = tipWidth / 2
    const minLeft = margin
    const maxLeft = Math.max(minLeft, viewportW - tipWidth - margin)
    const clampedLeft = Math.min(Math.max(hoverTip.anchorX - halfW, minLeft), maxLeft)
    const clampedCenterX = clampedLeft + halfW
    if (Math.abs(clampedCenterX - hoverTip.x) > 0.5) {
      setHoverTip((prev) =>
        prev && prev.key === hoverTip.key
          ? { ...prev, x: clampedCenterX }
          : prev
      )
    }
  }, [hoverTip])

  useEffect(() => {
    if (!hoverTip) return
    const scrollStartY = window.scrollY
    const scrollStartX = window.scrollX
    const targetOrigins = new WeakMap<EventTarget, { x: number; y: number }>()
    const onScroll = (e: Event) => {
      if (
        Math.abs(window.scrollY - scrollStartY) >= 10 ||
        Math.abs(window.scrollX - scrollStartX) >= 10
      ) {
        setHoverTip(null)
        return
      }
      const target = e.target
      if (target instanceof HTMLElement) {
        const origin = targetOrigins.get(target)
        if (!origin) {
          targetOrigins.set(target, { x: target.scrollLeft, y: target.scrollTop })
        } else if (
          Math.abs(target.scrollTop - origin.y) >= 10 ||
          Math.abs(target.scrollLeft - origin.x) >= 10
        ) {
          setHoverTip(null)
        }
      }
    }
    const dismiss = () => setHoverTip(null)
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null
      if (target && rootRef.current?.contains(target)) return
      setHoverTip(null)
    }
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setHoverTip(null)
    }
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', dismiss)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', dismiss)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [hoverTip])

  // Graceful fallback if API sends an unrecognized non-empty mod string
  if (keys.length === 0) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed && !/^\d+$/.test(trimmed) && !NONE_TOKENS.has(trimmed.toLowerCase())) {
        return <span className={className ? `mod-fallback-text ${className}` : 'mod-fallback-text'}>{trimmed}</span>
      }
    }
    if (!none) return null
    const fallbackNone = noneLabel ?? t('chart.ranking.mod.none')
    return (
      <span className={className ? `mod-none-text ${className}` : 'mod-none-text'}>
        {fallbackNone}
      </span>
    )
  }

  const withLabel = showLabels || variant === 'chip'
  const rootClass = [
    'mod-icon-group',
    `is-${variant}`,
    withLabel ? 'has-labels' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const activeLabel = hoverTip ? labelFor(hoverTip.key) : ''
  const activeScore = hoverTip ? modScoreInfo(hoverTip.key) : null
  const activeRateText = activeScore
    ? activeScore.formatted ?? ct(lang, 'mod.tooltip.unranked')
    : ''

  return (
    <>
      <span ref={rootRef} className={rootClass}>
        {keys.map((key) => {
          const label = labelFor(key)
          const score = modScoreInfo(key)
          const rateText = score.formatted ?? ct(lang, 'mod.tooltip.unranked')
          return (
            <span
              key={key}
              className="mod-icon-item"
              aria-label={`${label} (${ct(lang, 'mod.tooltip.scoreRate')} ${rateText})`}
              data-mod={key}
              onKeyDown={
                dan
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        openTip(key, e.currentTarget)
                      }
                    }
                  : undefined
              }
              data-stop-row-click={enablePopover ? 'true' : undefined}
              tabIndex={enablePopover ? 0 : undefined}
              onPointerDown={
                enablePopover
                  ? (e) => {
                      lastPointerTypeRef.current = e.pointerType
                      if (e.pointerType === 'touch') {
                        lastTouchDownAtRef.current = performance.now()
                      }
                    }
                  : undefined
              }
              onPointerEnter={
                enablePopover
                  ? (e) => {
                      if (e.pointerType === 'touch') return
                      openTip(key, e.currentTarget)
                    }
                  : undefined
              }
              onPointerLeave={
                enablePopover
                  ? (e) => {
                      if (e.pointerType === 'touch') return
                      closeTip()
                    }
                  : undefined
              }
              onFocus={
                enablePopover
                  ? (e) => {
                      const isRecentTouch =
                        lastPointerTypeRef.current === 'touch' &&
                        performance.now() - lastTouchDownAtRef.current < 800
                      if (isRecentTouch) return
                      openTip(key, e.currentTarget)
                    }
                  : undefined
              }
              onBlur={
                enablePopover
                  ? () => {
                      lastPointerTypeRef.current = ''
                      closeTip()
                    }
                  : undefined
              }
              onClick={
                enablePopover
                  ? (e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      lastPointerTypeRef.current = ''
                      if (hoverTip?.key === key) {
                        closeTip()
                      } else {
                        openTip(key, e.currentTarget)
                      }
                    }
                  : undefined
              }
            >
              <ModIcon mod={key} size={size} />
              {withLabel && <span className="mod-icon-label">{label}</span>}
            </span>
          )
        })}
      </span>

      {hoverTip &&
        activeScore &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            popover={modal ? 'manual' : undefined}
            role="tooltip"
            className={`mod-tooltip${hoverTip.placement === 'above' ? ' is-above' : ''}`}
            style={{
              left: `${hoverTip.x.toFixed(1)}px`,
              top: `${hoverTip.y.toFixed(1)}px`,
            }}
          >
            <span className="mod-tooltip-head">
              <ModIcon mod={hoverTip.key} size={15} className="mod-tooltip-icon" />
              <span className="mod-tooltip-name">{activeLabel}</span>
            </span>
            <span className="mod-tooltip-sep" aria-hidden="true" />
            <span className="mod-tooltip-meta">
              <span className="mod-tooltip-caption">{ct(lang, 'mod.tooltip.scoreRate')}</span>
              <span className={`mod-tooltip-rate mono num is-${activeScore.tone}`}>
                {activeRateText}
              </span>
            </span>
          </div>,
          modal ?? document.body
        )}
    </>
  )
}

export default ModIcons
