export type RegionMeta = {
  labelKey: string
  fallback: string
}

export const regionMap: Record<number, RegionMeta> = {
  0: { labelKey: 'player.region.unknown', fallback: '???' },
  1: { labelKey: 'player.region.1', fallback: 'Asia' },
  2: { labelKey: 'player.region.2', fallback: 'Africa' },
  3: { labelKey: 'player.region.3', fallback: 'North America' },
  4: { labelKey: 'player.region.4', fallback: 'South America' },
  5: { labelKey: 'player.region.5', fallback: 'Europe' },
  6: { labelKey: 'player.region.6', fallback: 'Australia' },
  7: { labelKey: 'player.region.7', fallback: 'Japan' },
  8: { labelKey: 'player.region.8', fallback: 'China' },
  9: { labelKey: 'player.region.9', fallback: 'United States' },
  10: { labelKey: 'player.region.10', fallback: 'Taiwan' },
  11: { labelKey: 'player.region.11', fallback: 'Korea' },
  12: { labelKey: 'player.region.12', fallback: 'Germany' },
  13: { labelKey: 'player.region.13', fallback: 'Russian Federation' },
  14: { labelKey: 'player.region.14', fallback: 'Poland' },
  15: { labelKey: 'player.region.15', fallback: 'France' },
  16: { labelKey: 'player.region.16', fallback: 'Hong Kong' },
  17: { labelKey: 'player.region.17', fallback: 'Canada' },
  18: { labelKey: 'player.region.18', fallback: 'Chile' },
  19: { labelKey: 'player.region.19', fallback: 'Indonesia' },
  20: { labelKey: 'player.region.20', fallback: 'Brazil' },
  21: { labelKey: 'player.region.21', fallback: 'Thailand' },
  22: { labelKey: 'player.region.22', fallback: 'Italy' },
  23: { labelKey: 'player.region.23', fallback: 'United Kingdom' },
  24: { labelKey: 'player.region.24', fallback: 'Argentina' },
  25: { labelKey: 'player.region.25', fallback: 'Philippines' },
  26: { labelKey: 'player.region.26', fallback: 'Finland' },
  27: { labelKey: 'player.region.27', fallback: 'Netherlands' },
  28: { labelKey: 'player.region.28', fallback: 'Malaysia' },
  29: { labelKey: 'player.region.29', fallback: 'Spain' },
  30: { labelKey: 'player.region.30', fallback: 'Mexico' },
  31: { labelKey: 'player.region.31', fallback: 'Sweden' },
  32: { labelKey: 'player.region.32', fallback: 'Singapore' },
  33: { labelKey: 'player.region.33', fallback: 'New Zealand' },
  34: { labelKey: 'player.region.34', fallback: 'Vietnam' },
  35: { labelKey: 'player.region.35', fallback: 'Belgium' },
  36: { labelKey: 'player.region.36', fallback: 'Switzerland' },
  37: { labelKey: 'player.region.37', fallback: 'Austria' },
  38: { labelKey: 'player.region.38', fallback: 'Bulgaria' },
  39: { labelKey: 'player.region.39', fallback: 'Macau' },
}

/** 权限角色胶囊的莫兰迪底色档位（低饱和、白字，明暗主题通用）。 */
const GROUP_TONES: Record<string, string> = {
  admin: 'admin',
  publisher: 'publisher',
  editor: 'editor',
  artist: 'artist',
  architect: 'architect',
  assistant: 'assistant',
  organization: 'organization',
  organizer: 'organization',
  org: 'organization',
  sponsor: 'sponsor',
}

export const groupBadgeTone = (label: string): string => {
  const key = label.trim().toLowerCase().replace(/[\s_-]+/g, '')
  return GROUP_TONES[key] ?? 'neutral'
}

/**
 * 个人主页「上架 / 未上架」按当前 mode 取值。
 * 上游提供 `stableChartsByMode`/`unstableChartsByMode` 时按模式拆分（缺失视为 0），
 * 旧后端只有汇总字段时保持原行为。
 */
export const chartStatsForMode = (
  info: Record<string, unknown> | undefined,
  mode: number | undefined,
): { stable: number; unstable: number } => {
  const asNum = (v: unknown): number => {
    const n = Number(v ?? 0)
    return Number.isFinite(n) && n >= 0 ? n : 0
  }
  const totalStable = asNum(info?.stableCharts ?? info?.stableCount ?? info?.count_2)
  const totalUnstable = asNum(info?.unstableCharts ?? info?.unstableCount ?? info?.count_1)
  const byModeStable = info?.stableChartsByMode as Record<string, number> | undefined
  const byModeUnstable = info?.unstableChartsByMode as Record<string, number> | undefined
  if (!byModeStable && !byModeUnstable) return { stable: totalStable, unstable: totalUnstable }
  if (mode === undefined) return { stable: totalStable, unstable: totalUnstable }
  const key = String(mode)
  return { stable: asNum(byModeStable?.[key]), unstable: asNum(byModeUnstable?.[key]) }
}

export const PLAYER_RED_NAME_COLOR = '#ef6666'

export const isRedName = (info: Record<string, unknown>): boolean => {
  if (info.red_name ?? info.redName) return true
  const active = Number(info.active ?? info.active_type ?? 0)
  return Number.isFinite(active) && active !== 0
}

export const resolvePlayerNameColor = (info: Record<string, unknown>): string | null => {
  const custom = info.nameColor ?? info.name_color
  if (typeof custom === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(custom.trim())) {
    return custom.trim()
  }
  return isRedName(info) ? PLAYER_RED_NAME_COLOR : null
}

export const formatBirthPayload = (value: string): string | undefined => {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed)
  if (!m) return undefined
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined
  if (d.getTime() > Date.now()) return undefined
  return `${year}-${month}-${day}`
}
