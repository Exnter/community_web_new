import { modeLabel } from './formatters'

export const KEY_MODE_ID = 0

/**
 * Official Malody Key-mode tag IDs (`tagOptions` with `type === 1` from `/api/community/chart/info?meta=1`):
 * 1: 4K, 2: 5K, 3: 6K, 4: 7K, 5: 8K, 6: 9K, 7: 10K
 */
export const KEY_COUNT_OPTIONS = [4, 5, 6, 7, 8, 9, 10] as const

const KEY_TAG_ID_TO_COUNT: Record<number, number> = {
  1: 4,
  2: 5,
  3: 6,
  4: 7,
  5: 8,
  6: 9,
  7: 10,
}

export type ChartModeLike = {
  mode?: number | null
  version?: string | null
  tags?: Array<number | string> | null
  tagOptions?: Array<{ id: number; name: string; type?: number }> | null
}

// Leading pattern: "4K Normal", "[6K] Easy", "4K-Anthrax", "7Key Hard", "10k"
const LEADING_KEY_RE = /^(?:\s*[[(【])?([1-9]|1[0-8])\s*k(?:ey)?(?=$|[\s\])】_\-/:.+!])/i
// Inline pattern: "Easy (6K)", "Lv.15 8K", "Normal 4Key", "HD_5K"
const INLINE_KEY_RE = /(?:^|[\s([【_\-/])([1-9]|1[0-8])\s*k(?:ey)?(?=$|[\s\])】_\-/:.+!])/i
// Tag option name pattern: "4K" .. "10K"
const TAG_NAME_KEY_RE = /^([1-9]|1[0-8])\s*k(?:ey)?$/i

const parseValidKeyNum = (raw: string | undefined): number | undefined => {
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isInteger(n) && n >= 1 && n <= 18 ? n : undefined
}

/**
 * Extract the key count (e.g. 4, 5, 6, 7, 8, 9, 10) for a Key-mode chart (`mode === 0`).
 * Always returns `undefined` for non-Key modes (Catch/Pad/Taiko/Ring/Slide/Live/Cube) so e.g.
 * Slide "RM 4K Hard" is never misclassified as 4 Key.
 */
export const extractKeyCount = (chart?: ChartModeLike | null): number | undefined => {
  if (!chart || chart.mode !== KEY_MODE_ID) return undefined

  // 1. Prefer official Malody Key-count tags when present
  if (Array.isArray(chart.tags) && chart.tags.length > 0) {
    if (Array.isArray(chart.tagOptions) && chart.tagOptions.length > 0) {
      const byId = new Map(chart.tagOptions.map((opt) => [opt.id, opt]))
      for (const rawTag of chart.tags) {
        const tagId = Number(rawTag)
        const opt = Number.isInteger(tagId) ? byId.get(tagId) : undefined
        if (opt && (opt.type === 1 || opt.type === undefined)) {
          const m = TAG_NAME_KEY_RE.exec(opt.name.trim())
          const parsed = parseValidKeyNum(m?.[1])
          if (parsed !== undefined) return parsed
        }
      }
    }
    for (const rawTag of chart.tags) {
      const tagId = Number(rawTag)
      if (Number.isInteger(tagId) && KEY_TAG_ID_TO_COUNT[tagId] !== undefined) {
        return KEY_TAG_ID_TO_COUNT[tagId]
      }
      if (typeof rawTag === 'string') {
        const m = TAG_NAME_KEY_RE.exec(rawTag.trim())
        const parsed = parseValidKeyNum(m?.[1])
        if (parsed !== undefined) return parsed
      }
    }
  }

  // 2. Fallback to chart version string (e.g., "4K Normal Lv.15", "6K Beginner", "4K-Anthrax")
  const ver = typeof chart.version === 'string' ? chart.version.trim() : ''
  if (!ver) return undefined

  const lead = LEADING_KEY_RE.exec(ver)
  const fromLead = parseValidKeyNum(lead?.[1])
  if (fromLead !== undefined) return fromLead

  const inline = INLINE_KEY_RE.exec(ver)
  return parseValidKeyNum(inline?.[1])
}

/**
 * Format display label for a standalone/individual chart's mode badge:
 * - Key mode with known key count -> "4 Key", "6 Key", "8 Key", ...
 * - Key mode without detectable key count -> "Key"
 * - Other modes -> standard modeLabel ("Slide", "Taiko", ...)
 */
export const formatChartModeLabel = (chart?: ChartModeLike | null): string => {
  if (!chart || chart.mode === undefined || chart.mode === null) return modeLabel(chart?.mode ?? undefined)
  if (chart.mode === KEY_MODE_ID) {
    const k = extractKeyCount(chart)
    return k !== undefined ? `${k} Key` : modeLabel(KEY_MODE_ID)
  }
  return modeLabel(chart.mode)
}

export type ChartModeCategory = {
  /** Stable category key: "0:4", "0:6", ..., "0:other", "3", "4", "7", ... */
  key: string
  /** Base numeric Malody mode ID (0 for all Key sub-modes) */
  mode: number
  /** Key count if this category is a specific Key count (e.g. 4, 6, 8) */
  keyCount?: number
  /** Human-readable label: "4 Key", "6 Key", "Key", "Slide", ... */
  label: string
  /** Natural sort rank: 4..18 for numbered Key, 99 for unnumbered Key, 100+mode for other modes */
  rank: number
}

/**
 * Classify a chart into its display/grouping mode category.
 * Splits Key mode (0) by key count so 4K / 5K / 6K / 7K / 8K / 9K / 10K act as distinct modes
 * in every expanded chart list and mode filter bar.
 */
export const getChartModeCategory = (chart?: ChartModeLike | null): ChartModeCategory => {
  const rawMode = chart?.mode
  const mode = typeof rawMode === 'number' && Number.isFinite(rawMode) ? rawMode : 99
  if (mode === KEY_MODE_ID) {
    const keyCount = extractKeyCount(chart)
    if (keyCount !== undefined) {
      return {
        key: `0:${keyCount}`,
        mode: KEY_MODE_ID,
        keyCount,
        label: `${keyCount} Key`,
        rank: keyCount,
      }
    }
    return {
      key: '0:other',
      mode: KEY_MODE_ID,
      label: modeLabel(KEY_MODE_ID),
      rank: 99,
    }
  }
  return {
    key: String(mode),
    mode,
    label: modeLabel(mode),
    rank: 100 + mode,
  }
}

/**
 * Compare two charts by status priority FIRST (Stable 2 -> Beta 1 -> Alpha 0),
 * then by mode category (with Key count split: 4 Key -> 5 Key -> ... -> Key -> Catch -> ...),
 * then by level ascending.
 */
export const compareChartsByModeCategory = (
  a: ChartModeLike & { type?: number; level?: number; cid?: number },
  b: ChartModeLike & { type?: number; level?: number; cid?: number },
): number => {
  const aType = a.type ?? -1
  const bType = b.type ?? -1
  if (aType !== bType) return bType - aType
  const catA = getChartModeCategory(a)
  const catB = getChartModeCategory(b)
  if (catA.rank !== catB.rank) return catA.rank - catB.rank
  const aLv = a.level ?? 0
  const bLv = b.level ?? 0
  if (aLv !== bLv) return aLv - bLv
  return (a.cid ?? 0) - (b.cid ?? 0)
}

/**
 * Extract unique sorted mode categories from a list of charts (for SongPage mode filter tabs).
 */
export const collectChartModeCategories = (charts: ChartModeLike[]): ChartModeCategory[] => {
  const map = new Map<string, ChartModeCategory>()
  for (const c of charts) {
    if (c.mode === undefined || c.mode === null) continue
    const cat = getChartModeCategory(c)
    if (!map.has(cat.key)) map.set(cat.key, cat)
  }
  return Array.from(map.values()).sort((a, b) => a.rank - b.rank)
}

/**
 * Check whether a song's inline `charts` list matches the selected Key counts (and optionally chart status types).
 */
export const songMatchesKeyCounts = (
  charts: Array<ChartModeLike & { type?: number }> | undefined,
  keyCounts: number[],
  allowedTypes?: number[],
): boolean => {
  if (keyCounts.length === 0) return true
  if (!Array.isArray(charts) || charts.length === 0) return false
  const targetKeys = new Set(keyCounts)
  const typeSet =
    Array.isArray(allowedTypes) && allowedTypes.length > 0 && allowedTypes.length < 3
      ? new Set(allowedTypes)
      : null
  return charts.some((c) => {
    if (c.mode !== KEY_MODE_ID) return false
    if (typeSet && c.type !== undefined && !typeSet.has(c.type)) return false
    const k = extractKeyCount(c)
    return k !== undefined && targetKeys.has(k)
  })
}
