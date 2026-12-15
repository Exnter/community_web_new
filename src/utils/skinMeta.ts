import { asArray, num } from './data'
import { coverUrl } from './formatters'

export type SkinStatusValue = 0 | 1 | 2
export type SkinStatusFilter = 0 | 1 | 2

export type SkinStatusBadgeInfo = {
  status: SkinStatusValue
  label: string
  className: string
}

export type SkinPlatformDef = {
  index: number
  bit: number
  v3Key: string
}

export const SKIN_PLATFORMS: readonly SkinPlatformDef[] = [
  { index: 0, bit: 1, v3Key: 'skin.platform.pc' },
  { index: 1, bit: 2, v3Key: 'skin.platform.padH' },
  { index: 2, bit: 4, v3Key: 'skin.platform.padV' },
  { index: 3, bit: 8, v3Key: 'skin.platform.phoneH' },
  { index: 4, bit: 16, v3Key: 'skin.platform.phoneV' },
]

export const SKIN_STATUS_FILTERS: readonly SkinStatusFilter[] = [2, 1, 0]

export const SKIN_LIST_PAGE_SIZE = 20

const LEGACY_IMG_HOSTS = new Set(['cni.machart.top', 'cdn1.machart.top'])

export const skinStatusBadge = (status?: number | null): SkinStatusBadgeInfo | undefined => {
  if (status === 2) {
    return { status: 2, label: 'Stable', className: 'pill-tag type-stable' }
  }
  if (status === 1) {
    return { status: 1, label: 'Beta', className: 'pill-tag type-beta' }
  }
  if (status === 0) {
    return { status: 0, label: 'Alpha', className: 'pill-tag type-alpha' }
  }
  return undefined
}

export const parseOptionalSkinStatus = (raw: unknown): SkinStatusValue | undefined => {
  if (raw === undefined || raw === null || raw === '') return undefined
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (n === 0 || n === 1 || n === 2) return n
  return undefined
}

/**
 * `/api/store/skin/list` currently omits per-row `status`.
 * - Prefer the row's own `status` whenever backend includes it.
 * - Otherwise infer Stable (2) / Beta (1) only when the active filter guarantees it.
 * - Under "All" (0) or "Owned" (`showBuy`), never fabricate a guessed status.
 */
export const resolveSkinCardStatus = (
  itemStatus: SkinStatusValue | undefined,
  filterStatus: SkinStatusFilter,
  showBuy = false,
): SkinStatusValue | undefined => {
  if (itemStatus !== undefined) return itemStatus
  if (showBuy) return undefined
  if (filterStatus === 2) return 2
  if (filterStatus === 1) return 1
  return undefined
}

export const skinModeIdToBit = (modeId: number): number | undefined => {
  if (!Number.isInteger(modeId) || modeId < 0 || modeId > 9) return undefined
  return 1 << modeId
}

export const skinPlatformIndicesFromMask = (mask?: number): number[] => {
  if (!mask || !Number.isFinite(mask) || mask <= 0) return []
  return SKIN_PLATFORMS.filter((p) => (mask & p.bit) !== 0).map((p) => p.index)
}

export const skinModeIdsFromMask = (mask?: number): number[] => {
  if (!mask || !Number.isFinite(mask) || mask <= 0) return []
  const ids: number[] = []
  for (const modeId of [0, 3, 4, 5, 6, 7, 8, 9]) {
    if ((mask & (1 << modeId)) !== 0) ids.push(modeId)
  }
  return ids
}

export const normalizeSkinCoverUrl = (cover?: string, fallbackCoverUrl?: string): string => {
  const primary = cover?.trim()
  if (primary) return coverUrl(primary)
  const fallback = fallbackCoverUrl?.trim()
  if (!fallback) return coverUrl('')
  try {
    const normalized = fallback.startsWith('//') ? `https:${fallback}` : fallback
    const parsed = new URL(normalized)
    if (LEGACY_IMG_HOSTS.has(parsed.hostname.toLowerCase())) {
      return `https://cni.mugzone.net${parsed.pathname}${parsed.search}${parsed.hash}`
    }
  } catch {
    // Fall back to coverUrl handling below
  }
  return coverUrl(fallback)
}

export type StoreSkinListItem = {
  id: number
  name: string
  price: number
  sales?: string
  mav: boolean
  modes: number[]
  platforms: number[]
  authorId?: number
  authorName?: string
  cover?: string
  status?: SkinStatusValue
  boughtAt?: string
}

export type StoreSkinListParsed = {
  items: StoreSkinListItem[]
  total: number
}

const normalizeIntArray = (raw: unknown): number[] =>
  asArray<unknown>(raw)
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v >= 0)

export const parseStoreSkinList = (resp: unknown): StoreSkinListParsed => {
  const root = (resp && typeof resp === 'object' ? resp : {}) as Record<string, unknown>
  const d = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>
  const rawList = asArray<Record<string, unknown>>(d.list ?? d.skins ?? (Array.isArray(d) ? d : []))
  const items: StoreSkinListItem[] = []
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue
    const id = num(row.id, 0)
    if (id <= 0) continue
    const authorId = num(row.author_id ?? row.uid, 0)
    const authorName = String(row.author_name ?? row.creator ?? '').trim()
    const modesArr = normalizeIntArray(row.modes ?? row.mode_arr)
    const modes = modesArr.length > 0 ? modesArr : skinModeIdsFromMask(num(row.mode, 0))
    const platArr = normalizeIntArray(row.platforms ?? row.plat_arr)
    const platforms = platArr.length > 0 ? platArr : skinPlatformIndicesFromMask(num(row.platform, 0))
    const salesRaw = row.sales ?? row.hot
    const sales =
      salesRaw !== undefined && salesRaw !== null && String(salesRaw).trim() !== ''
        ? String(salesRaw).trim()
        : undefined
    const boughtAt = typeof row.bought_at === 'string' && row.bought_at.trim() ? row.bought_at.trim() : undefined
    items.push({
      id,
      name: String(row.name ?? `#${id}`),
      price: Math.max(0, num(row.price, 0)),
      sales,
      mav: Boolean(row.mav),
      modes,
      platforms,
      authorId: authorId > 0 ? authorId : undefined,
      authorName: authorName || undefined,
      cover: typeof row.cover === 'string' ? row.cover : undefined,
      status: parseOptionalSkinStatus(row.status),
      boughtAt,
    })
  }
  const total = Math.max(0, num(d.total, items.length))
  return { items, total }
}

export type StoreSkinDetailData = {
  id: number
  name: string
  status?: SkinStatusValue
  price: number
  mav: boolean
  cover?: string
  coverUrl?: string
  authorId?: number
  authorName?: string
  modes: number[]
  platforms: number[]
  previews: string[]
  thumbParam: string
  version?: string
  updateStr?: string
  clientMin?: string
  clientMax?: string
  desc?: string
  wikiKey: string
  canEdit: boolean
  canDelete: boolean
  hasLink: boolean
  needLogin: boolean
  purchased: boolean
  notEnoughCredit: boolean
  downUrl?: string
  downName?: string
}

export const parseStoreSkinDetail = (resp: unknown): StoreSkinDetailData | undefined => {
  const root = (resp && typeof resp === 'object' ? resp : {}) as Record<string, unknown>
  const d = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>
  const skinObj =
    d.skin && typeof d.skin === 'object' && Object.keys(d.skin as Record<string, unknown>).length > 0
      ? (d.skin as Record<string, unknown>)
      : d.info && typeof d.info === 'object' && Object.keys(d.info as Record<string, unknown>).length > 0
        ? (d.info as Record<string, unknown>)
        : d

  const id = num(d.id ?? skinObj.id, 0)
  if (id <= 0) return undefined

  const authorObj = (
    skinObj.author && typeof skinObj.author === 'object'
      ? skinObj.author
      : d.author && typeof d.author === 'object'
        ? d.author
        : {}
  ) as Record<string, unknown>
  const authorId = num(authorObj.id ?? d.author_id ?? skinObj.author_id ?? d.uid ?? skinObj.uid, 0)
  const authorName = String(
    authorObj.username ?? d.author_name ?? skinObj.author_name ?? d.creator ?? skinObj.creator ?? '',
  ).trim()

  const modesArr = normalizeIntArray(d.mode_arr ?? skinObj.mode_arr ?? d.modes ?? skinObj.modes)
  const modes = modesArr.length > 0 ? modesArr : skinModeIdsFromMask(num(d.mode ?? skinObj.mode, 0))
  const platArr = normalizeIntArray(d.plat_arr ?? skinObj.plat_arr ?? d.platforms ?? skinObj.platforms)
  const platforms =
    platArr.length > 0 ? platArr : skinPlatformIndicesFromMask(num(d.platform ?? skinObj.platform, 0))

  const rawPreviewArr = d.preview_arr ?? skinObj.preview_arr
  const rawPreviewStr = d.preview ?? skinObj.preview
  const previews = Array.isArray(rawPreviewArr)
    ? rawPreviewArr.map((v) => String(v ?? '').trim()).filter(Boolean)
    : typeof rawPreviewStr === 'string'
      ? rawPreviewStr
          .split('|')
          .map((v) => v.trim())
          .filter(Boolean)
      : []

  const rawVersion = d.version ?? skinObj.version
  const version =
    rawVersion !== undefined && rawVersion !== null && String(rawVersion).trim() !== ''
      ? String(rawVersion).trim()
      : undefined
  const updateStr = String(d.update_str ?? skinObj.update_str ?? '').trim() || undefined
  const clientMin = String(d.client ?? skinObj.client ?? '').trim() || undefined
  const clientMax = String(d.clientmax ?? skinObj.clientmax ?? '').trim() || undefined
  const desc = String(d.desc ?? skinObj.desc ?? '').trim() || undefined
  const downUrl = String(d.downUrl ?? skinObj.downUrl ?? '').trim() || undefined
  const downName = String(d.downName ?? skinObj.downName ?? '').trim() || undefined
  const link = String(d.link ?? skinObj.link ?? '').trim()
  const hasLink = Boolean(d.haslink ?? skinObj.haslink ?? (downUrl || link))

  return {
    id,
    name: String(d.name ?? skinObj.name ?? `#${id}`),
    status: parseOptionalSkinStatus(d.status ?? skinObj.status),
    price: Math.max(0, num(d.price ?? skinObj.price, 0)),
    mav: Boolean(d.mav ?? skinObj.mav),
    cover: typeof (d.cover ?? skinObj.cover) === 'string' ? String(d.cover ?? skinObj.cover) : undefined,
    coverUrl:
      typeof (d.cover_url ?? skinObj.cover_url) === 'string'
        ? String(d.cover_url ?? skinObj.cover_url)
        : undefined,
    authorId: authorId > 0 ? authorId : undefined,
    authorName: authorName || undefined,
    modes,
    platforms,
    previews,
    thumbParam: String(d.thumb_param ?? skinObj.thumb_param ?? '!small'),
    version,
    updateStr,
    clientMin,
    clientMax,
    desc,
    wikiKey: String(d.key ?? skinObj.key ?? `skin_${id}`),
    canEdit: Boolean(d.can_edit ?? skinObj.can_edit),
    canDelete: Boolean(d.can_delete ?? skinObj.can_delete),
    hasLink,
    needLogin: Boolean(d.need_login ?? skinObj.need_login),
    purchased: Boolean(d.purchased ?? skinObj.purchased),
    notEnoughCredit: Boolean(d.not_enough_credit ?? skinObj.not_enough_credit),
    downUrl,
    downName,
  }
}
