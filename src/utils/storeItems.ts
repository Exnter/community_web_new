import { num } from './data'

/** Store item IDs for special non-`/store/use` items. */
export const CUSTOM_BANNER_ITEM_ID = 1
export const REMOVE_SCORE_ITEM_ID = 2
export const CHANGE_NAME_ITEM_ID = 3
/** Store item ID for the passive Chart Slot expansion item (`Add one more chart slot`). */
export const CHART_SLOT_ITEM_ID = 6

/**
 * Base free chart slots before store purchases.
 * Kept at 0 until the backend base allowance is confirmed (or server returns an
 * explicit `chartSlot` / `slot` / `count_0` / `total` field, which takes priority).
 */
export const CHART_SLOT_BASE_COUNT = 0

export type StoreItemLike = {
  item?: {
    id?: number | string
    name?: string
    price?: number | string
    detail?: string
    type?: number | string
  }
  id?: number | string
  name?: string
  price?: number | string
  detail?: string
  type?: number | string
  buy?: {
    endtime_str?: string
    count?: number | string
  }
  endtime_str?: string
  count?: number | string
  used?: number | string
  occupied?: number | string
  total?: number | string
  max?: number | string
  slot_total?: number | string
}

export type PlayerSlotInfoLike = {
  unstableCharts?: number
  unstableCount?: number
  count_1?: number
  chartSlot?: number
  slot?: number
  count_0?: number
}

export type ChartSlotUsage = {
  occupied?: number
  total?: number
  extraBought: number
}

export const isPassiveChartSlotItem = (row: StoreItemLike): boolean => {
  const it = row.item ?? row
  return num(it.id, 0) === CHART_SLOT_ITEM_ID
}

const readNonNegInt = (val: unknown): number | undefined => {
  if (val === undefined || val === null || val === '') return undefined
  const n = Number(val)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined
}

const readPositiveInt = (val: unknown): number | undefined => {
  const n = readNonNegInt(val)
  return n !== undefined && n > 0 ? n : undefined
}

/**
 * Resolve chart slot usage (`occupied / total`) from `/api/player/info` and `/api/store/items`.
 * - `occupied`: unfinished (Alpha + Beta) charts (`unstableCharts` / `unstableCount` / `count_1`)
 *   or an explicit per-item `used`/`occupied` field if provided by backend.
 * - `total`: authoritative server slot limit (`total` / `max` / `slot_total` / `chartSlot` / `slot` / `count_0`),
 *   falling back to `CHART_SLOT_BASE_COUNT + item.count` when backend omits an explicit limit.
 */
export const resolveChartSlotUsage = (params: {
  playerInfo?: PlayerSlotInfoLike | null
  itemRow?: StoreItemLike | null
}): ChartSlotUsage => {
  const { playerInfo, itemRow } = params
  const occupied =
    readNonNegInt(itemRow?.used) ??
    readNonNegInt(itemRow?.occupied) ??
    readNonNegInt(playerInfo?.unstableCharts) ??
    readNonNegInt(playerInfo?.unstableCount) ??
    readNonNegInt(playerInfo?.count_1)

  const extraBought = Math.max(0, num(itemRow?.buy?.count ?? itemRow?.count, 0))

  const explicitTotal =
    readPositiveInt(itemRow?.total) ??
    readPositiveInt(itemRow?.max) ??
    readPositiveInt(itemRow?.slot_total) ??
    readPositiveInt(playerInfo?.chartSlot) ??
    readPositiveInt(playerInfo?.slot) ??
    readPositiveInt(playerInfo?.count_0)

  const total = explicitTotal ?? (itemRow ? CHART_SLOT_BASE_COUNT + extraBought : undefined)
  return { occupied, total, extraBought }
}

export type StoreItemStatus = {
  isPassive: boolean
  isTimed: boolean
  isOwned: boolean
  canActivelyUse: boolean
  expireStr: string
  leftCount: number
}

const EXPIRY_DATE_RE =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/

/**
 * Determine whether a timed store entitlement (e.g. Custom banner `endtime_str`)
 * is currently active (not empty and not already expired).
 */
export const isTimedEntitlementActive = (
  expireStr?: string | null,
  nowMs = Date.now(),
): boolean => {
  const trimmed = String(expireStr ?? '').trim()
  if (!trimmed) return false
  const m = trimmed.match(EXPIRY_DATE_RE)
  if (m) {
    const year = Number(m[1])
    const month = Number(m[2]) - 1
    const day = Number(m[3])
    const hasTime = m[4] !== undefined
    const hour = hasTime ? Number(m[4]) : 23
    const minute = hasTime ? Number(m[5]) : 59
    const second = hasTime ? Number(m[6] ?? 59) : 59
    const ts = new Date(year, month, day, hour, minute, second, 999).getTime()
    return Number.isFinite(ts) ? ts > nowMs : true
  }
  const parsed = Date.parse(trimmed.replace(' ', 'T'))
  return Number.isFinite(parsed) ? parsed > nowMs : false
}

export const resolveStoreItemStatus = (
  row: StoreItemLike,
  nowMs = Date.now(),
): StoreItemStatus => {
  const it = row.item ?? row
  const sid = num(it.id, 0)
  const type = num(it.type, 0)
  const isPassive = isPassiveChartSlotItem(row)
  const topExpire = String(row.endtime_str ?? '').trim()
  const expireStr = topExpire || String(row.buy?.endtime_str ?? '').trim()
  const leftCount = Math.max(0, num(row.buy?.count ?? row.count, 0))

  if (isPassive) {
    return {
      isPassive: true,
      isTimed: false,
      isOwned: true,
      canActivelyUse: false,
      expireStr,
      leftCount,
    }
  }

  const isTimed = type === 1 || sid === CUSTOM_BANNER_ITEM_ID
  if (isTimed) {
    const isOwned = isTimedEntitlementActive(expireStr, nowMs)
    return {
      isPassive: false,
      isTimed: true,
      isOwned,
      canActivelyUse: false,
      expireStr,
      leftCount,
    }
  }

  const isOwned = leftCount > 0
  const isIndirectItem = sid === REMOVE_SCORE_ITEM_ID || sid === CHANGE_NAME_ITEM_ID
  return {
    isPassive: false,
    isTimed: false,
    isOwned,
    canActivelyUse: isOwned && !isIndirectItem,
    expireStr,
    leftCount,
  }
}

export const findStoreItemById = (
  rows: readonly StoreItemLike[],
  targetId: number,
): StoreItemLike | undefined =>
  rows.find((row) => num((row.item ?? row).id, 0) === targetId)

export type BannerEntitlementInfo = {
  /** True once `/api/store/items` returned the Custom Banner item row. */
  known: boolean
  /** True when the timed Custom Banner entitlement is currently active (unexpired). */
  hasEntitlement: boolean
  /** Live Gold price of the Custom Banner item from `/api/store/items`, if known. */
  price?: number
  /** Active expiry date string from backend (empty if unowned/expired). */
  expireStr: string
  itemRow?: StoreItemLike
}

/**
 * Resolve whether the current player owns an active Custom Banner entitlement (item ID 1)
 * along with its live store price so profile/upload surfaces can guide or quick-buy.
 */
export const resolveBannerEntitlement = (
  rows: readonly StoreItemLike[],
  nowMs = Date.now(),
): BannerEntitlementInfo => {
  const row = findStoreItemById(rows, CUSTOM_BANNER_ITEM_ID)
  if (!row) {
    return { known: false, hasEntitlement: false, expireStr: '' }
  }
  const it = row.item ?? row
  const status = resolveStoreItemStatus(row, nowMs)
  const price = readPositiveInt(it.price ?? row.price)
  return {
    known: true,
    hasEntitlement: status.isOwned,
    price,
    expireStr: status.isOwned ? status.expireStr : '',
    itemRow: row,
  }
}

export type RenameCostInfo = {
  /** True once `/api/store/items` returned the Change Name item row (item ID 3). */
  known: boolean
  /** Live Gold cost to rename when no rename card is owned. */
  price?: number
  /** Number of owned rename cards (`id=3`), which are consumed before deducting Gold. */
  cardCount: number
  /** True when at least one rename card will cover this rename (0 Gold deducted). */
  willUseCard: boolean
  /** Actual Gold that will be spent if renaming now (`0` when using a card, `price` otherwise). */
  goldCost?: number
  /** Current player Gold balance, when known from `/api/player/info`. */
  currentGold?: number
  /** Projected remaining Gold after renaming (only when `currentGold` and `goldCost` are known). */
  goldAfter?: number
  /** Missing Gold when `currentGold < goldCost` (0 when sufficient). */
  goldShortfall?: number
  /** Whether player can cover the rename cost via card or Gold (undefined if unknown). */
  canAfford?: boolean
  itemRow?: StoreItemLike
}

/**
 * Resolve actual rename expenditure from `/api/store/items` (item ID 3) and player's Gold balance.
 * Backend (`MaApi-go PlayerSaveInfo`) consumes an owned Change Name card if present, otherwise
 * deducts the Change Name Gold price directly (returning code -1 when both are insufficient).
 */
export const resolveRenameCostInfo = (
  rows: readonly StoreItemLike[],
  currentGold?: number | null,
): RenameCostInfo => {
  const gold =
    typeof currentGold === 'number' && Number.isFinite(currentGold) && currentGold >= 0
      ? Math.floor(currentGold)
      : undefined
  const row = findStoreItemById(rows, CHANGE_NAME_ITEM_ID)
  if (!row) {
    return {
      known: false,
      cardCount: 0,
      willUseCard: false,
      currentGold: gold,
    }
  }
  const it = row.item ?? row
  const status = resolveStoreItemStatus(row)
  const price = readPositiveInt(it.price ?? row.price)
  const cardCount = status.leftCount
  const willUseCard = cardCount > 0

  if (willUseCard) {
    return {
      known: true,
      price,
      cardCount,
      willUseCard: true,
      goldCost: 0,
      currentGold: gold,
      goldAfter: gold,
      goldShortfall: 0,
      canAfford: true,
      itemRow: row,
    }
  }

  const goldCost = price
  const hasComparison = gold !== undefined && goldCost !== undefined
  const goldShortfall = hasComparison ? Math.max(0, goldCost - gold) : undefined
  const goldAfter = hasComparison ? Math.max(0, gold - goldCost) : undefined
  const canAfford = hasComparison ? gold >= goldCost : undefined

  return {
    known: true,
    price,
    cardCount: 0,
    willUseCard: false,
    goldCost,
    currentGold: gold,
    goldAfter,
    goldShortfall,
    canAfford,
    itemRow: row,
  }
}
