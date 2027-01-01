import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchPlayerInfo, type RespPlayerInfoData } from '../network/api'
import { playerBannerUrl } from '../utils/formatters'
import { resolvePlayerNameColor } from '../utils/profile'

const STORAGE_BANNER_CACHE = 'malody_player_banners_v2'
const STORAGE_NAME_COLOR_CACHE = 'malody_player_namecolors_v1'
const STORAGE_RING_CACHE = 'malody_player_rings_v1'
const CACHE_TTL_MS = 30 * 60_000
const CACHE_MAX = 250

type PersistedStringEntry = {
  val: string | null
  exp: number
}

type PersistedNumberEntry = {
  val: number
  exp: number
}

type LegacyPersistedBannerEntry = {
  url?: string | null
  val?: string | null
  exp: number
}

const bannerCache = new Map<number, string | null>()
const nameColorCache = new Map<number, string | null>()
const ringCache = new Map<number, number>()
const ringSubscribers = new Map<number, Set<() => void>>()
let storageHydrated = false

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/

const normalizeRingId = (raw: unknown): number => {
  if (typeof raw === 'boolean' || raw === null || raw === undefined || raw === '') return 0
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const notifyRingSubscribers = (uid: number) => {
  const set = ringSubscribers.get(uid)
  if (!set || set.size === 0) return
  set.forEach((cb) => {
    try {
      cb()
    } catch {
      // Ignore subscriber errors
    }
  })
}

const hydrateCaches = () => {
  if (storageHydrated || typeof window === 'undefined') return
  storageHydrated = true
  const now = Date.now()
  try {
    const raw = sessionStorage.getItem(STORAGE_BANNER_CACHE)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, entry] of Object.entries(parsed as Record<string, LegacyPersistedBannerEntry>)) {
          const uid = Number(k)
          if (Number.isSafeInteger(uid) && uid > 0 && entry && typeof entry.exp === 'number' && entry.exp > now) {
            const v = entry.url ?? entry.val
            bannerCache.set(uid, typeof v === 'string' ? (playerBannerUrl(v) ?? null) : null)
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_NAME_COLOR_CACHE)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, entry] of Object.entries(parsed as Record<string, PersistedStringEntry>)) {
          const uid = Number(k)
          if (Number.isSafeInteger(uid) && uid > 0 && entry && typeof entry.exp === 'number' && entry.exp > now) {
            const safeColor =
              typeof entry.val === 'string' && HEX_COLOR_RE.test(entry.val.trim())
                ? entry.val.trim()
                : null
            nameColorCache.set(uid, safeColor)
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_RING_CACHE)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, entry] of Object.entries(parsed as Record<string, PersistedNumberEntry>)) {
          const uid = Number(k)
          if (Number.isSafeInteger(uid) && uid > 0 && entry && typeof entry.exp === 'number' && entry.exp > now) {
            ringCache.set(uid, normalizeRingId(entry.val))
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

const persistRingValue = (uid: number, value: number) => {
  const prev = ringCache.get(uid)
  ringCache.set(uid, value)
  if (typeof window !== 'undefined') {
    try {
      const now = Date.now()
      const raw = sessionStorage.getItem(STORAGE_RING_CACHE)
      const parsed = raw ? (JSON.parse(raw) as unknown) : null
      const map: Record<string, PersistedNumberEntry> =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, PersistedNumberEntry>)
          : {}
      map[String(uid)] = { val: value, exp: now + CACHE_TTL_MS }
      const entries = Object.entries(map).filter(([, v]) => v && typeof v.exp === 'number' && v.exp > now)
      const trimmed = entries.length > CACHE_MAX ? entries.slice(-CACHE_MAX) : entries
      sessionStorage.setItem(STORAGE_RING_CACHE, JSON.stringify(Object.fromEntries(trimmed)))
    } catch {
      // Ignore storage errors
    }
  }
  if (prev !== value) {
    notifyRingSubscribers(uid)
  }
}

export function seedPlayerRing(uid: number | undefined, ring: unknown): void {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 1) return
  hydrateCaches()
  persistRingValue(uid, normalizeRingId(ring))
}

export function getCachedPlayerRing(uid: number | undefined): number | undefined {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 1) return undefined
  hydrateCaches()
  return ringCache.get(uid)
}

export function subscribePlayerRing(uid: number, listener: () => void): () => void {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 1) return () => {}
  let set = ringSubscribers.get(uid)
  if (!set) {
    set = new Set()
    ringSubscribers.set(uid, set)
  }
  set.add(listener)
  return () => {
    const cur = ringSubscribers.get(uid)
    if (!cur) return
    cur.delete(listener)
    if (cur.size === 0) ringSubscribers.delete(uid)
  }
}

const persistCacheValue = (storageKey: string, mapRef: Map<number, string | null>, uid: number, value: string | null) => {
  mapRef.set(uid, value)
  if (typeof window === 'undefined') return
  try {
    const now = Date.now()
    const raw = sessionStorage.getItem(storageKey)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    const map: Record<string, PersistedStringEntry> =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, PersistedStringEntry>)
        : {}
    map[String(uid)] = { val: value, exp: now + CACHE_TTL_MS }
    const entries = Object.entries(map).filter(([, v]) => v && typeof v.exp === 'number' && v.exp > now)
    const trimmed = entries.length > CACHE_MAX ? entries.slice(-CACHE_MAX) : entries
    sessionStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(trimmed)))
  } catch {
    // Ignore storage errors
  }
}

export function seedPlayerNameColor(uid: number | undefined, color: string | null): void {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 0) return
  hydrateCaches()
  persistCacheValue(STORAGE_NAME_COLOR_CACHE, nameColorCache, uid, color)
}

export function invalidatePlayerBanner(uid?: number) {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 0) return
  bannerCache.delete(uid)
  if (typeof window === 'undefined') return
  try {
    const raw = sessionStorage.getItem(STORAGE_BANNER_CACHE)
    if (!raw) return
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    const map = parsed as Record<string, LegacyPersistedBannerEntry>
    delete map[String(uid)]
    sessionStorage.setItem(STORAGE_BANNER_CACHE, JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

/**
 * Seed banner & name-color caches from ranking / score responses carrying inline fields.
 *
 * Upstream Phase 1 returns `banner` on every row (empty string when unset). If a row
 * also carries `active` / `active_type` / `red_name` / `name_color`, its name color is
 * seeded immediately without needing a `/player/info` round-trip.
 */
export function seedPlayerBanners(rows: unknown): void {
  if (typeof window === 'undefined' || !Array.isArray(rows)) return
  hydrateCaches()
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const user = row.user as Record<string, unknown> | undefined
    const uid = Number(row.uid ?? row.user_id ?? user?.id)
    if (!Number.isSafeInteger(uid) || uid <= 0) continue

    if ('banner' in row) {
      const banner = typeof row.banner === 'string' ? row.banner : ''
      bannerCache.set(uid, playerBannerUrl(banner) ?? null)
    }
    if (
      'active' in row ||
      'active_type' in row ||
      'red_name' in row ||
      'redName' in row ||
      'name_color' in row ||
      'nameColor' in row
    ) {
      nameColorCache.set(uid, resolvePlayerNameColor(row))
    }
    if ('ring' in row || (user && 'ring' in user)) {
      const ringVal = normalizeRingId('ring' in row ? row.ring : user?.ring)
      const prev = ringCache.get(uid)
      ringCache.set(uid, ringVal)
      if (prev !== ringVal) notifyRingSubscribers(uid)
    }
  }
}

type PlayerMetaResult = {
  banner: string | null
  nameColor: string | null
  ring: number
}

export function resolvePlayerMeta(uid: number, signal?: AbortSignal): Promise<PlayerMetaResult> {
  hydrateCaches()
  if (!uid || !Number.isFinite(uid) || uid <= 1) {
    return Promise.resolve({ banner: null, nameColor: null, ring: 0 })
  }
  if (bannerCache.has(uid) && nameColorCache.has(uid) && ringCache.has(uid)) {
    return Promise.resolve({
      banner: bannerCache.get(uid) ?? null,
      nameColor: nameColorCache.get(uid) ?? null,
      ring: ringCache.get(uid) ?? 0,
    })
  }

  return fetchPlayerInfo({ uid }, { priority: 'low', signal })
    .then((resp) => {
      if (resp.code !== 0) {
        return {
          banner: bannerCache.get(uid) ?? null,
          nameColor: nameColorCache.get(uid) ?? null,
          ring: ringCache.get(uid) ?? 0,
        }
      }
      const raw = (resp.data ?? resp) as unknown as RespPlayerInfoData & Record<string, unknown>
      const url = playerBannerUrl(raw?.banner ?? raw?.banner_url ?? raw?.bannerUrl) ?? null
      const color = resolvePlayerNameColor(raw)
      const ring = normalizeRingId(raw?.ring)
      persistCacheValue(STORAGE_BANNER_CACHE, bannerCache, uid, url)
      persistCacheValue(STORAGE_NAME_COLOR_CACHE, nameColorCache, uid, color)
      persistRingValue(uid, ring)
      return { banner: url, nameColor: color, ring }
    })
    .catch(() => ({
      banner: bannerCache.get(uid) ?? null,
      nameColor: nameColorCache.get(uid) ?? null,
      ring: ringCache.get(uid) ?? 0,
    }))
}

// Serialized, abortable background ring hydrator so visible avatar lists resolve rings
// smoothly without ever competing with high/normal page requests.
const RING_QUEUE_MAX_CONCURRENT = 1
type RingQueueEntry = {
  uid: number
  refs: number
  inFlight: boolean
  controller: AbortController | null
}
const ringQueueMap = new Map<number, RingQueueEntry>()
const ringQueueOrder: number[] = []
let activeRingFetches = 0

const drainRingQueue = () => {
  while (activeRingFetches < RING_QUEUE_MAX_CONCURRENT && ringQueueOrder.length > 0) {
    const uid = ringQueueOrder.shift()!
    const entry = ringQueueMap.get(uid)
    if (!entry || entry.refs <= 0) {
      ringQueueMap.delete(uid)
      continue
    }
    if (ringCache.has(uid)) {
      ringQueueMap.delete(uid)
      notifyRingSubscribers(uid)
      continue
    }
    entry.inFlight = true
    const controller = new AbortController()
    entry.controller = controller
    activeRingFetches += 1

    resolvePlayerMeta(uid, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        activeRingFetches = Math.max(0, activeRingFetches - 1)
        const cur = ringQueueMap.get(uid)
        if (cur === entry) {
          if (cur.refs > 0 && !ringCache.has(uid) && controller.signal.aborted) {
            cur.inFlight = false
            cur.controller = null
            ringQueueOrder.push(uid)
          } else {
            ringQueueMap.delete(uid)
          }
        }
        drainRingQueue()
      })
  }
}

export function requestPlayerRing(uid: number): () => void {
  if (!uid || !Number.isSafeInteger(uid) || uid <= 1 || typeof window === 'undefined') {
    return () => {}
  }
  hydrateCaches()
  if (ringCache.has(uid)) return () => {}

  let entry = ringQueueMap.get(uid)
  if (entry) {
    entry.refs += 1
  } else {
    entry = { uid, refs: 1, inFlight: false, controller: null }
    ringQueueMap.set(uid, entry)
    ringQueueOrder.push(uid)
    drainRingQueue()
  }

  const targetEntry = entry
  let released = false
  return () => {
    if (released) return
    released = true
    const cur = ringQueueMap.get(uid)
    if (!cur || cur !== targetEntry) return
    cur.refs -= 1
    if (cur.refs <= 0) {
      if (!cur.inFlight) {
        const idx = ringQueueOrder.indexOf(uid)
        if (idx >= 0) ringQueueOrder.splice(idx, 1)
        ringQueueMap.delete(uid)
      } else {
        cur.controller?.abort()
      }
    }
  }
}

export function resolvePlayerBanner(uid: number, signal?: AbortSignal): Promise<string | null> {
  return resolvePlayerMeta(uid, signal).then((meta) => meta.banner)
}

export function usePlayerBanners(topUids: number[], hoverDelayMs = 220) {
  hydrateCaches()
  const [banners, setBanners] = useState<Record<number, string | null>>(() => {
    const initial: Record<number, string | null> = {}
    for (const uid of topUids) {
      if (bannerCache.has(uid)) initial[uid] = bannerCache.get(uid) ?? null
    }
    return initial
  })
  const [nameColors, setNameColors] = useState<Record<number, string | null>>(() => {
    const initial: Record<number, string | null> = {}
    for (const uid of topUids) {
      if (nameColorCache.has(uid)) initial[uid] = nameColorCache.get(uid) ?? null
    }
    return initial
  })
  const [hoveredUid, setHoveredUid] = useState<number | null>(null)
  const [activatedUids, setActivatedUids] = useState<Record<number, boolean>>({})
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({})
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({})

  const hoverTimerRef = useRef<number | null>(null)
  const hoverAbortRef = useRef<AbortController | null>(null)
  const pendingUidRef = useRef<number | null>(null)

  const nameTimerRef = useRef<number | null>(null)
  const nameAbortRef = useRef<AbortController | null>(null)
  const pendingNameUidRef = useRef<number | null>(null)

  const mountedRef = useRef(true)

  const topKey = topUids.join(',')

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current)
        hoverTimerRef.current = null
      }
      hoverAbortRef.current?.abort()
      hoverAbortRef.current = null
      if (nameTimerRef.current !== null) {
        window.clearTimeout(nameTimerRef.current)
        nameTimerRef.current = null
      }
      nameAbortRef.current?.abort()
      nameAbortRef.current = null
    }
  }, [])

  // Reset hover state when the top list changes (e.g., mode/tab change)
  useEffect(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    hoverAbortRef.current?.abort()
    hoverAbortRef.current = null
    pendingUidRef.current = null
    if (nameTimerRef.current !== null) {
      window.clearTimeout(nameTimerRef.current)
      nameTimerRef.current = null
    }
    nameAbortRef.current?.abort()
    nameAbortRef.current = null
    pendingNameUidRef.current = null
    setHoveredUid(null)
  }, [topKey])

  // Eagerly prefetch banners + name colors for the Top 3 podium rows (low priority + abortable)
  useEffect(() => {
    const uniqueTop = Array.from(new Set(topUids.filter((u) => Number.isFinite(u) && u > 0)))
    if (uniqueTop.length === 0) return

    let cancelled = false
    const controller = new AbortController()
    uniqueTop.forEach((uid) => {
      if (bannerCache.has(uid) && nameColorCache.has(uid)) {
        const cachedBanner = bannerCache.get(uid) ?? null
        const cachedColor = nameColorCache.get(uid) ?? null
        setBanners((prev) => (prev[uid] === cachedBanner ? prev : { ...prev, [uid]: cachedBanner }))
        setNameColors((prev) => (prev[uid] === cachedColor ? prev : { ...prev, [uid]: cachedColor }))
        return
      }
      resolvePlayerMeta(uid, controller.signal).then((meta) => {
        if (cancelled || !mountedRef.current) return
        setBanners((prev) => (prev[uid] === meta.banner ? prev : { ...prev, [uid]: meta.banner }))
        setNameColors((prev) => (prev[uid] === meta.nameColor ? prev : { ...prev, [uid]: meta.nameColor }))
      })
    })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [topKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRowPointerEnter = useCallback(
    (uid: number, isTop3: boolean, pointerType?: string) => {
      if (pointerType === 'touch' || !uid || !Number.isFinite(uid)) return

      // Resolve special name color quickly on whole-row hover (60ms debounce) without early banner pop
      if (nameColorCache.has(uid)) {
        const cachedColor = nameColorCache.get(uid) ?? null
        setNameColors((prev) => (prev[uid] === cachedColor ? prev : { ...prev, [uid]: cachedColor }))
      } else {
        if (nameTimerRef.current !== null) {
          window.clearTimeout(nameTimerRef.current)
          nameTimerRef.current = null
        }
        nameAbortRef.current?.abort()
        nameAbortRef.current = null
        pendingNameUidRef.current = uid
        nameTimerRef.current = window.setTimeout(() => {
          nameTimerRef.current = null
          if (!mountedRef.current || pendingNameUidRef.current !== uid) return
          const controller = new AbortController()
          nameAbortRef.current = controller
          resolvePlayerMeta(uid, controller.signal).then((meta) => {
            if (!mountedRef.current || controller.signal.aborted) return
            setBanners((prev) => (prev[uid] === meta.banner ? prev : { ...prev, [uid]: meta.banner }))
            setNameColors((prev) => (prev[uid] === meta.nameColor ? prev : { ...prev, [uid]: meta.nameColor }))
          })
        }, 60)
      }

      if (isTop3) return
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current)
        hoverTimerRef.current = null
      }
      hoverAbortRef.current?.abort()
      hoverAbortRef.current = null
      pendingUidRef.current = uid
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null
        if (!mountedRef.current || pendingUidRef.current !== uid) return
        setHoveredUid(uid)
        setActivatedUids((prev) => (prev[uid] ? prev : { ...prev, [uid]: true }))
        if (bannerCache.has(uid) && nameColorCache.has(uid)) {
          const cachedBanner = bannerCache.get(uid) ?? null
          const cachedColor = nameColorCache.get(uid) ?? null
          setBanners((prev) => (prev[uid] === cachedBanner ? prev : { ...prev, [uid]: cachedBanner }))
          setNameColors((prev) => (prev[uid] === cachedColor ? prev : { ...prev, [uid]: cachedColor }))
        } else {
          const controller = new AbortController()
          hoverAbortRef.current = controller
          resolvePlayerMeta(uid, controller.signal).then((meta) => {
            if (!mountedRef.current || controller.signal.aborted) return
            setBanners((prev) => (prev[uid] === meta.banner ? prev : { ...prev, [uid]: meta.banner }))
            setNameColors((prev) => (prev[uid] === meta.nameColor ? prev : { ...prev, [uid]: meta.nameColor }))
          })
        }
      }, hoverDelayMs)
    },
    [hoverDelayMs]
  )

  const handleRowPointerLeave = useCallback((uid: number) => {
    if (pendingNameUidRef.current === uid) {
      pendingNameUidRef.current = null
      if (nameTimerRef.current !== null) {
        window.clearTimeout(nameTimerRef.current)
        nameTimerRef.current = null
      }
      nameAbortRef.current?.abort()
      nameAbortRef.current = null
    }
    if (pendingUidRef.current === uid) {
      pendingUidRef.current = null
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current)
        hoverTimerRef.current = null
      }
      hoverAbortRef.current?.abort()
      hoverAbortRef.current = null
    }
    setHoveredUid((prev) => (prev === uid ? null : prev))
  }, [])

  // Fast 55ms name-link hover resolution so name hover tint appears immediately without early banner pop
  const handleNamePointerEnter = useCallback((uid: number, pointerType?: string) => {
    if (pointerType === 'touch' || !uid || !Number.isFinite(uid)) return
    if (nameColorCache.has(uid)) {
      const cachedColor = nameColorCache.get(uid) ?? null
      setNameColors((prev) => (prev[uid] === cachedColor ? prev : { ...prev, [uid]: cachedColor }))
      return
    }
    if (nameTimerRef.current !== null) {
      window.clearTimeout(nameTimerRef.current)
      nameTimerRef.current = null
    }
    nameAbortRef.current?.abort()
    nameAbortRef.current = null
    pendingNameUidRef.current = uid
    nameTimerRef.current = window.setTimeout(() => {
      nameTimerRef.current = null
      if (!mountedRef.current || pendingNameUidRef.current !== uid) return
      const controller = new AbortController()
      nameAbortRef.current = controller
      resolvePlayerMeta(uid, controller.signal).then((meta) => {
        if (!mountedRef.current || controller.signal.aborted) return
        setBanners((prev) => (prev[uid] === meta.banner ? prev : { ...prev, [uid]: meta.banner }))
        setNameColors((prev) => (prev[uid] === meta.nameColor ? prev : { ...prev, [uid]: meta.nameColor }))
      })
    }, 55)
  }, [])

  const handleNamePointerLeave = useCallback((uid: number) => {
    if (pendingNameUidRef.current === uid) {
      pendingNameUidRef.current = null
      if (nameTimerRef.current !== null) {
        window.clearTimeout(nameTimerRef.current)
        nameTimerRef.current = null
      }
      nameAbortRef.current?.abort()
      nameAbortRef.current = null
    }
  }, [])

  const markBannerLoaded = useCallback((url: string) => {
    setLoadedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }))
  }, [])

  const markBannerFailed = useCallback((url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }))
  }, [])

  const getRowBannerState = useCallback(
    (uid: number, isTop3: boolean) => {
      if (!isTop3 && !activatedUids[uid]) {
        return { url: null as string | null, visible: false }
      }
      const url = banners[uid] ?? (bannerCache.get(uid) ?? null)
      if (!url || failedUrls[url]) {
        return { url: null as string | null, visible: false }
      }
      const shouldShow = isTop3 || hoveredUid === uid
      return {
        url,
        visible: Boolean(shouldShow && loadedUrls[url]),
      }
    },
    [activatedUids, banners, failedUrls, hoveredUid, loadedUrls]
  )

  const getPlayerNameColor = useCallback(
    (uid: number): string | null => {
      if (!uid || !Number.isFinite(uid)) return null
      if (uid in nameColors) return nameColors[uid] ?? null
      return nameColorCache.get(uid) ?? null
    },
    [nameColors]
  )

  return {
    getRowBannerState,
    getPlayerNameColor,
    handleRowPointerEnter,
    handleRowPointerLeave,
    handleNamePointerEnter,
    handleNamePointerLeave,
    markBannerLoaded,
    markBannerFailed,
  }
}

export default usePlayerBanners
