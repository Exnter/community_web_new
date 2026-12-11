import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchPlayerInfo, type RespPlayerInfoData } from '../network/api'
import { playerBannerUrl } from '../utils/formatters'

const STORAGE_BANNER_CACHE = 'malody_player_banners_v1'
const BANNER_CACHE_TTL_MS = 30 * 60_000
const BANNER_CACHE_MAX = 250

type PersistedBannerEntry = {
  url: string | null
  exp: number
}

const bannerCache = new Map<number, string | null>()
let storageHydrated = false

const hydrateBannerCache = () => {
  if (storageHydrated || typeof window === 'undefined') return
  storageHydrated = true
  try {
    const raw = sessionStorage.getItem(STORAGE_BANNER_CACHE)
    if (!raw) return
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    const now = Date.now()
    for (const [k, entry] of Object.entries(parsed as Record<string, PersistedBannerEntry>)) {
      const uid = Number(k)
      if (Number.isSafeInteger(uid) && uid > 0 && entry && typeof entry.exp === 'number' && entry.exp > now) {
        bannerCache.set(uid, typeof entry.url === 'string' ? entry.url : null)
      }
    }
  } catch {
    // Ignore storage errors
  }
}

const persistBannerEntry = (uid: number, url: string | null) => {
  bannerCache.set(uid, url)
  if (typeof window === 'undefined') return
  try {
    const now = Date.now()
    const raw = sessionStorage.getItem(STORAGE_BANNER_CACHE)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    const map: Record<string, PersistedBannerEntry> =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, PersistedBannerEntry>)
        : {}
    map[String(uid)] = { url, exp: now + BANNER_CACHE_TTL_MS }
    const entries = Object.entries(map).filter(([, v]) => v && typeof v.exp === 'number' && v.exp > now)
    const trimmed = entries.length > BANNER_CACHE_MAX ? entries.slice(-BANNER_CACHE_MAX) : entries
    sessionStorage.setItem(STORAGE_BANNER_CACHE, JSON.stringify(Object.fromEntries(trimmed)))
  } catch {
    // Ignore storage errors
  }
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
    const map = parsed as Record<string, PersistedBannerEntry>
    delete map[String(uid)]
    sessionStorage.setItem(STORAGE_BANNER_CACHE, JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

/**
 * Seed the banner cache from ranking / score responses carrying inline `banner`.
 *
 * Upstream Phase 1 returns `banner` on every row (empty string when unset), so
 * both "has banner" and "no banner" can be cached without a /player/info
 * round-trip. Rows from an older upstream (no `banner` key) are left alone so
 * the existing podium/hover fetch path still works. Inline values come straight
 * from the API on every load, so they only need the in-memory cache, not the
 * sessionStorage persistence used by the per-uid lookup fallback.
 */
export function seedPlayerBanners(rows: unknown): void {
  if (typeof window === 'undefined' || !Array.isArray(rows)) return
  hydrateBannerCache()
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    if (!('banner' in row)) continue
    const user = row.user as Record<string, unknown> | undefined
    const uid = Number(row.uid ?? row.user_id ?? user?.id)
    if (!Number.isSafeInteger(uid) || uid <= 0) continue
    const banner = typeof row.banner === 'string' ? row.banner : ''
    bannerCache.set(uid, playerBannerUrl(banner) ?? null)
  }
}

export function resolvePlayerBanner(uid: number, signal?: AbortSignal): Promise<string | null> {
  hydrateBannerCache()
  if (!uid || !Number.isFinite(uid)) return Promise.resolve(null)
  if (bannerCache.has(uid)) {
    return Promise.resolve(bannerCache.get(uid) ?? null)
  }

  return fetchPlayerInfo({ uid }, { priority: 'low', signal })
    .then((resp) => {
      if (resp.code !== 0) return null
      const raw = resp.data ?? (resp as unknown as RespPlayerInfoData)
      const url = playerBannerUrl(raw?.banner ?? raw?.banner_url ?? raw?.bannerUrl) ?? null
      persistBannerEntry(uid, url)
      return url
    })
    .catch(() => null)
}

export function usePlayerBanners(topUids: number[], hoverDelayMs = 220) {
  hydrateBannerCache()
  const [banners, setBanners] = useState<Record<number, string | null>>(() => {
    const initial: Record<number, string | null> = {}
    for (const uid of topUids) {
      if (bannerCache.has(uid)) initial[uid] = bannerCache.get(uid) ?? null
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
    setHoveredUid(null)
  }, [topKey])

  // Eagerly prefetch banners for the Top 3 podium rows (low priority + abortable)
  useEffect(() => {
    const uniqueTop = Array.from(new Set(topUids.filter((u) => Number.isFinite(u) && u > 0)))
    if (uniqueTop.length === 0) return

    let cancelled = false
    const controller = new AbortController()
    uniqueTop.forEach((uid) => {
      if (bannerCache.has(uid)) {
        const cached = bannerCache.get(uid) ?? null
        setBanners((prev) => (prev[uid] === cached ? prev : { ...prev, [uid]: cached }))
        return
      }
      resolvePlayerBanner(uid, controller.signal).then((url) => {
        if (cancelled || !mountedRef.current) return
        setBanners((prev) => (prev[uid] === url ? prev : { ...prev, [uid]: url }))
      })
    })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [topKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRowPointerEnter = useCallback(
    (uid: number, isTop3: boolean, pointerType?: string) => {
      if (pointerType === 'touch' || isTop3) return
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
        if (bannerCache.has(uid)) {
          const cached = bannerCache.get(uid) ?? null
          setBanners((prev) => (prev[uid] === cached ? prev : { ...prev, [uid]: cached }))
        } else {
          const controller = new AbortController()
          hoverAbortRef.current = controller
          resolvePlayerBanner(uid, controller.signal).then((url) => {
            if (!mountedRef.current || controller.signal.aborted) return
            setBanners((prev) => (prev[uid] === url ? prev : { ...prev, [uid]: url }))
          })
        }
      }, hoverDelayMs)
    },
    [hoverDelayMs]
  )

  const handleRowPointerLeave = useCallback((uid: number) => {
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

  return {
    getRowBannerState,
    handleRowPointerEnter,
    handleRowPointerLeave,
    markBannerLoaded,
    markBannerFailed,
  }
}

export default usePlayerBanners
