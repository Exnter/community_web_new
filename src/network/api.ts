import {
  isSafeHistoryMid,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from '../utils/security'

const API_BASE = (import.meta.env.VITE_API_BASE ?? 'https://api.mugzone.net/api').replace(/\/$/, '')
const resolveApiOrigin = () => {
  if (typeof window === 'undefined') return undefined
  try {
    const url = new URL(API_BASE, window.location.origin)
    return url.origin
  } catch {
    return undefined
  }
}
const apiOrigin = resolveApiOrigin()
const canSendCustomHeaders = typeof window === 'undefined' || apiOrigin === window.location.origin

export type RequestPriority = 'high' | 'normal' | 'low'

export type RequestControls = {
  priority?: RequestPriority
  signal?: AbortSignal
}

export const isAbortError = (err: unknown) =>
  Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError')

type FetchOptions = {
  params?: Record<string, string | number | undefined>
  /** Defaults to true for non-/wt endpoints */
  auth?: boolean
  headers?: Record<string, string>
  priority?: RequestPriority
  signal?: AbortSignal
}

export type PackBase = {
  code: number
  message?: string
}

export type RespActivationCode = {
  code: number
}

export type RespImageUpload = {
  code: number
  url?: string
  meta?: Record<string, string>
}

export type AuthSession = {
  uid: number
  key: string
  storeKey?: string
  username?: string
  groups?: number[]
}

const STORAGE_KEY = 'auth_key'
const STORAGE_UID = 'auth_uid'
const STORAGE_STORE_KEY = 'auth_store_key'
const STORAGE_USERNAME = 'auth_username'
const STORAGE_GROUPS = 'auth_groups'
const STORAGE_RATE_TS = 'malody_api_rate_ts'

// Remote API limit: 20 req / 10s. Keep client strictly <= 16 req / 10.5s across reloads/tabs.
const RATE_WINDOW_MS = 10_500
const RATE_MAX_REQUESTS = 16
const LOW_PRIORITY_MAX_IN_WINDOW = 11
const MAX_CONCURRENT_REQUESTS = 3
const MIN_DISPATCH_GAP_MS = 85

const GET_CACHE_TTL_MS = 180_000
const GET_CACHE_MAX_ENTRIES = 300
const NON_CACHEABLE_GET_PREFIXES = [
  '/web/auth/',
  '/player/image',
  '/event/image',
  '/community/song/cover',
]

let cachedSession: AuthSession | undefined
let sessionPromise: Promise<AuthSession> | undefined

type CacheEntry = {
  expiresAt: number
  data: unknown
}

type QueuedTask = {
  priority: RequestPriority
  run: () => void
  cancel: () => void
  isAborted: () => boolean
}

type InFlightEntry = {
  promise: Promise<unknown>
  subscribers: number
  dispatched: boolean
  abortTask?: () => void
}

const PRIORITY_RANK: Record<RequestPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
}

const getCache = new Map<string, CacheEntry>()
const inFlightGet = new Map<string, InFlightEntry>()
const requestQueue: QueuedTask[] = []
let activeRequestCount = 0
let lastDispatchAt = 0
let memoryRateTimestamps: number[] = []
let drainTimer: ReturnType<typeof setTimeout> | undefined

export const clearApiCache = () => {
  getCache.clear()
}

const createAbortError = () => {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Request aborted', 'AbortError')
  }
  const err = new Error('Request aborted')
  err.name = 'AbortError'
  return err
}

const readRateTimestamps = (now: number): number[] => {
  const cutoff = now - RATE_WINDOW_MS
  const upperBound = now + 1000
  let list = memoryRateTimestamps
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_RATE_TS)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          const merged = new Set<number>()
          for (const ts of parsed) {
            if (typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff && ts <= upperBound) {
              merged.add(ts)
            }
          }
          for (const ts of memoryRateTimestamps) {
            if (ts > cutoff && ts <= upperBound) merged.add(ts)
          }
          list = Array.from(merged).sort((a, b) => a - b)
        }
      }
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }
  const pruned = list.filter((ts) => ts > cutoff && ts <= upperBound)
  memoryRateTimestamps = pruned
  return pruned
}

const recordRateTimestamp = (now: number) => {
  const pruned = readRateTimestamps(now)
  pruned.push(now)
  memoryRateTimestamps = pruned
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_RATE_TS, JSON.stringify(pruned))
    } catch {
      // Ignore storage errors
    }
  }
}

const isCacheableGetPath = (path: string) =>
  !NON_CACHEABLE_GET_PREFIXES.some((prefix) => path.startsWith(prefix))

const pruneGetCache = () => {
  if (getCache.size <= GET_CACHE_MAX_ENTRIES) return
  const now = Date.now()
  for (const [key, entry] of getCache) {
    if (entry.expiresAt <= now) getCache.delete(key)
  }
  while (getCache.size > GET_CACHE_MAX_ENTRIES) {
    const oldestKey = getCache.keys().next().value
    if (!oldestKey) break
    getCache.delete(oldestKey)
  }
}

const scheduleDrain = (delayMs: number) => {
  if (drainTimer !== undefined) return
  drainTimer = setTimeout(() => {
    drainTimer = undefined
    pumpRequestQueue()
  }, Math.max(15, delayMs))
}

const dropAbortedTasks = () => {
  for (let i = requestQueue.length - 1; i >= 0; i -= 1) {
    if (requestQueue[i].isAborted()) {
      const [removed] = requestQueue.splice(i, 1)
      removed.cancel()
    }
  }
  if (requestQueue.length === 0 && drainTimer !== undefined) {
    clearTimeout(drainTimer)
    drainTimer = undefined
  }
}

const pumpRequestQueue = () => {
  dropAbortedTasks()
  if (requestQueue.length === 0) return

  while (activeRequestCount < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    dropAbortedTasks()
    if (requestQueue.length === 0) return

    const now = Date.now()
    const recent = readRateTimestamps(now)

    // Pick the highest-priority task eligible under the current sliding-window budget
    let chosenIdx = -1
    let minWaitMs = Infinity

    for (let i = 0; i < requestQueue.length; i += 1) {
      const task = requestQueue[i]
      const limit = task.priority === 'low' ? LOW_PRIORITY_MAX_IN_WINDOW : RATE_MAX_REQUESTS
      if (recent.length < limit) {
        if (
          chosenIdx === -1 ||
          PRIORITY_RANK[task.priority] < PRIORITY_RANK[requestQueue[chosenIdx].priority]
        ) {
          chosenIdx = i
        }
      } else {
        const overflowIdx = recent.length - limit
        const expireAt = recent[overflowIdx] + RATE_WINDOW_MS
        minWaitMs = Math.min(minWaitMs, Math.max(25, expireAt - now + 25))
      }
    }

    if (chosenIdx === -1) {
      scheduleDrain(Number.isFinite(minWaitMs) ? minWaitMs : 250)
      return
    }

    const gapWait = lastDispatchAt + MIN_DISPATCH_GAP_MS - now
    if (gapWait > 0) {
      scheduleDrain(gapWait)
      return
    }

    const [task] = requestQueue.splice(chosenIdx, 1)
    if (task.isAborted()) {
      task.cancel()
      continue
    }

    activeRequestCount += 1
    lastDispatchAt = Date.now()
    recordRateTimestamp(lastDispatchAt)
    task.run()
  }
}

const enqueueRequest = <T>(
  runner: () => Promise<T>,
  priority: RequestPriority = 'normal',
  isAborted: () => boolean = () => false
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    if (isAborted()) {
      reject(createAbortError())
      return
    }
    requestQueue.push({
      priority,
      isAborted,
      cancel: () => reject(createAbortError()),
      run: () => {
        runner()
          .then(resolve, reject)
          .finally(() => {
            activeRequestCount = Math.max(0, activeRequestCount - 1)
            pumpRequestQueue()
          })
      },
    })
    pumpRequestQueue()
  })

const buildUrl = (path: string, params?: Record<string, string | number | undefined>) => {
  const cleanBase = API_BASE.endsWith('/') ? API_BASE.slice(0, -1) : API_BASE
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const search = new URLSearchParams()

  if (params) {
    Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([key, value]) => {
        if (value === undefined) return
        search.set(key, String(value))
      })
  }

  const query = search.toString()
  return `${cleanBase}${cleanPath}${query ? `?${query}` : ''}`
}

const AUTH_STORAGE_KEYS = new Set([
  STORAGE_KEY,
  STORAGE_UID,
  STORAGE_STORE_KEY,
  STORAGE_USERNAME,
  STORAGE_GROUPS,
])

const getLocalStorageSafe = (): Storage | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const loadStoredSession = (): AuthSession | undefined => {
  if (cachedSession) return cachedSession
  const store = getLocalStorageSafe()
  const key = safeStorageGet(store, STORAGE_KEY)
  const uid = safeStorageGet(store, STORAGE_UID)
  const storeKey = safeStorageGet(store, STORAGE_STORE_KEY) ?? undefined
  const username = safeStorageGet(store, STORAGE_USERNAME) ?? undefined
  const groupsRaw = safeStorageGet(store, STORAGE_GROUPS)
  if (!key || !uid) return undefined
  const parsedUid = Number(uid)
  if (!Number.isSafeInteger(parsedUid) || parsedUid <= 0) return undefined
  const groups = groupsRaw
    ? groupsRaw
        .split(',')
        .map((g) => Number(g))
        .filter((n) => Number.isSafeInteger(n) && n > 0)
    : undefined
  cachedSession = { uid: parsedUid, key, storeKey: storeKey || undefined, username: username || undefined, groups }
  return cachedSession
}

export const setSession = (session?: AuthSession) => {
  cachedSession = session
  clearApiCache()
  const store = getLocalStorageSafe()
  if (!session) {
    safeStorageRemove(store, STORAGE_KEY)
    safeStorageRemove(store, STORAGE_UID)
    safeStorageRemove(store, STORAGE_STORE_KEY)
    safeStorageRemove(store, STORAGE_USERNAME)
    safeStorageRemove(store, STORAGE_GROUPS)
    return
  }
  safeStorageSet(store, STORAGE_KEY, session.key)
  safeStorageSet(store, STORAGE_UID, String(session.uid))
  if (session.storeKey) {
    safeStorageSet(store, STORAGE_STORE_KEY, session.storeKey)
  } else {
    safeStorageRemove(store, STORAGE_STORE_KEY)
  }
  if (session.username) {
    safeStorageSet(store, STORAGE_USERNAME, session.username)
  } else {
    safeStorageRemove(store, STORAGE_USERNAME)
  }
  if (session.groups?.length) {
    safeStorageSet(store, STORAGE_GROUPS, session.groups.join(','))
  } else {
    safeStorageRemove(store, STORAGE_GROUPS)
  }
}

export const subscribeSessionSync = (listener: (session?: AuthSession) => void): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== null && !AUTH_STORAGE_KEYS.has(ev.key)) return
    cachedSession = undefined
    clearApiCache()
    listener(loadStoredSession())
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

export const getSession = (): AuthSession | undefined => {
  return loadStoredSession()
}

const fetchGuestSession = async (): Promise<AuthSession> => {
  const url = buildUrl('/web/auth/guest/wt')
  const res = await enqueueRequest(
    () => fetch(url, { credentials: 'include' }),
    'high'
  )
  if (!res.ok) {
    throw new Error(`Guest token request failed: ${res.status}`)
  }
  const data = (await res.json()) as Partial<AuthSession>
  const key = data.key ?? (data as { token?: string }).token
  if (!key) {
    throw new Error('Guest token response missing key')
  }
  const storeKey = data.storeKey ?? (data as { tokenStore?: string }).tokenStore
  return { uid: data.uid ?? 1, key, storeKey }
}

const ensureSession = async (): Promise<AuthSession> => {
  const existing = loadStoredSession()
  if (existing) return existing
  if (!sessionPromise) {
    sessionPromise = fetchGuestSession()
      .then((session) => {
        setSession(session)
        return session
      })
      .finally(() => {
        sessionPromise = undefined
      })
  }
  return sessionPromise
}

type PostOptions = FetchOptions & {
  body?: Record<string, string | number | undefined>
}

const CLIENT_VER = 1
const MALODY_VERSION = '6.3.22'
const buildVersionHeader = (clientVersion?: string) => {
  if (!canSendCustomHeaders) return undefined
  return { Malody: clientVersion ?? MALODY_VERSION }
}

const postForm = async <T>(path: string, options?: PostOptions): Promise<T> => {
  const requiresAuth = options?.auth ?? true
  const params: Record<string, string | number | undefined> = { ...(options?.params ?? {}) }
  const body: Record<string, string | number | undefined> = { ...(options?.body ?? {}) }

  if (requiresAuth) {
    const session = await ensureSession()
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    params.key = keyToUse
    params.uid ??= session.uid
  }

  const form = new URLSearchParams()
  Object.entries(body).forEach(([key, value]) => {
    if (value === undefined) return
    form.set(key, String(value))
  })

  const url = buildUrl(path, params)
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(options?.headers ?? {}),
  }
  const res = await enqueueRequest(
    () =>
      fetch(url, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: form.toString(),
      }),
    options?.priority ?? 'high'
  )

  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`)
  }
  clearApiCache()
  return (await res.json()) as T
}

const getJson = async <T>(path: string, options?: FetchOptions): Promise<T> => {
  const signal = options?.signal
  if (signal?.aborted) {
    throw createAbortError()
  }

  const requiresAuth = options?.auth ?? true
  const params = { ...(options?.params ?? {}) }

  if (requiresAuth) {
    const session = await ensureSession()
    if (signal?.aborted) {
      throw createAbortError()
    }
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    params.key = keyToUse
    params.uid ??= session.uid
  }

  const url = buildUrl(path, params)
  const cacheable = isCacheableGetPath(path)

  if (cacheable) {
    const cached = getCache.get(url)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T
    }
    if (cached) getCache.delete(url)
  }

  let entry = inFlightGet.get(url)
  if (entry) {
    entry.subscribers += 1
  } else {
    const created: InFlightEntry = {
      promise: Promise.resolve(),
      subscribers: 1,
      dispatched: false,
    }
    const taskPromise = enqueueRequest<T>(
      async () => {
        created.dispatched = true
        const res = await fetch(url, { headers: options?.headers })
        if (!res.ok) {
          throw new Error(`Request failed: ${res.status}`)
        }
        const data = (await res.json()) as T
        if (cacheable && data !== null && typeof data === 'object') {
          const code = (data as { code?: unknown }).code
          if (code === undefined || code === 0) {
            getCache.set(url, { expiresAt: Date.now() + GET_CACHE_TTL_MS, data })
            pruneGetCache()
          }
        }
        return data
      },
      options?.priority ?? 'normal',
      () => created.subscribers <= 0
    ).finally(() => {
      if (inFlightGet.get(url) === created) {
        inFlightGet.delete(url)
      }
    })
    // Prevent unhandled rejection if every subscriber aborts while still queued
    taskPromise.catch(() => {})
    created.promise = taskPromise
    inFlightGet.set(url, created)
    entry = created
  }

  if (!signal) {
    return entry.promise as Promise<T>
  }

  const activeEntry = entry
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      activeEntry.subscribers = Math.max(0, activeEntry.subscribers - 1)
      if (activeEntry.subscribers <= 0 && !activeEntry.dispatched) {
        if (inFlightGet.get(url) === activeEntry) {
          inFlightGet.delete(url)
        }
        dropAbortedTasks()
      }
      reject(createAbortError())
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    ;(activeEntry.promise as Promise<T>).then(
      (val) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        resolve(val)
      },
      (err) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}

const getText = async (path: string, options?: FetchOptions): Promise<string> => {
  const signal = options?.signal
  if (signal?.aborted) {
    throw createAbortError()
  }
  const requiresAuth = options?.auth ?? true
  const params = { ...(options?.params ?? {}) }

  if (requiresAuth) {
    const session = await ensureSession()
    if (signal?.aborted) {
      throw createAbortError()
    }
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    params.key = keyToUse
    params.uid ??= session.uid
  }

  const url = buildUrl(path, params)
  const res = await enqueueRequest(
    () => fetch(url, { credentials: 'include', headers: options?.headers }),
    options?.priority ?? 'high',
    () => Boolean(signal?.aborted)
  )
  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`)
  }
  return res.text()
}

export type RespBasicInfoNews = {
  title?: string
  desc?: string
  link?: string
  time?: number
}

export type RespLogin = {
  code: number
  uid?: number
  username?: string
  token?: string
  tokenStore?: string
  gold?: number
  tcp?: string
  group?: number[]
}

export type RespPlayerInfoData = {
  uid?: number
  username?: string
  name?: string
  avatar?: string
  banner?: string
  banner_url?: string
  bannerUrl?: string
  ring?: number
  sign?: string
  gold?: number
  goldD?: number
  gold_d?: number
  level?: number
  exp?: number
  playcount?: number
  acc?: number
  combo?: number
  mmr?: number
  regtime?: number
  gender?: number
  area?: number
  country?: number
  birth?: number
  lastPlay?: number
  last_play?: number
  playTime?: number
  play_time?: number
  playedTime?: number
  played_time?: number
  stableCharts?: number
  unstableCharts?: number
  chartSlot?: number
  stableCount?: number
  unstableCount?: number
  slot?: number
  count_2?: number
  count_1?: number
  count_0?: number
  group?: number[]
  group_list?: Array<{ id?: number; name?: string }>
  tab?: number
}

export type RespPlayerInfo = {
  code: number
  data?: RespPlayerInfoData
}

export type RespPlayerActivityItem = {
  time?: number
  text?: string
  type?: string
  value?: string
  msg?: string
  desc?: string
  link?: string
}

export type RespPlayerActivity = {
  code: number
  data?: RespPlayerActivityItem[]
}

export type RespPlayerChartItem = {
  cid: number
  sid?: number
  title?: string
  artist?: string
  cover?: string
  mode?: number
  version?: string
  level?: number
  lastedit?: number
}

export type RespPlayerChartList = {
  code: number
  data?: RespPlayerChartItem[]
}

export type RespPlayerAllRankItem = {
  mode?: number
  rank?: number
  gradeRank?: number
  grade?: number
  exp?: number
  pc?: number
  value?: number
  acc?: number
  combo?: number
  level?: number
}

export type RespPlayerAllRank = {
  code: number
  data?: RespPlayerAllRankItem[]
}

export type RespPlayerRecentScoreItem = {
  chart_id?: number
  score?: number
  acc?: number
  combo?: number
  judge?: number
  judge_str?: string
  mod?: number
  mod_str?: string
  mode?: number
  time?: number
  time_from_now?: string
  chart?: {
    id?: number
    version?: string
    display_version?: string
    song?: {
      title?: string
      cover?: string
      cover_url?: string
    }
  }
}

export type RespPlayerRecentScores = {
  code: number
  data?:
    | RespPlayerRecentScoreItem[]
    | {
        data?: RespPlayerRecentScoreItem[]
        list?: RespPlayerRecentScoreItem[]
      }
}

export type RespPlayerLabelItem = {
  item: number
  count: number
}

export type RespPlayerLabel = {
  code: number
  data?: RespPlayerLabelItem[]
}

export type RespPlayerAchieveMeta = {
  id?: number
  name?: string
  desc?: string
  cover?: string
  type?: number
}

export type RespPlayerAchieveItem = {
  id?: number
  achieve_id?: number
  name?: string
  desc?: string
  cover?: string
  time?: number
  type?: number
  achieve?: RespPlayerAchieveMeta
}

export type RespPlayerAchieveList = {
  code: number
  data?: {
    achievements?: RespPlayerAchieveItem[]
    list?: RespPlayerAchieveItem[]
    page?: number
    total?: number
    uid?: number
  }
}

export type RespEmiriaGrantLabel = {
  code: number
  count?: number
}

export type RespBasicInfo = {
  code: number
  news?: RespBasicInfoNews[]
  banner?: string[]
}

export type RespStoreListItem = {
  sid: number
  title: string
  artist: string
  cover: string
  length: number
  bpm: number
  mode: number
  tags?: string[]
  lastedit: number
}

export type RespStoreList = {
  code: number
  hasMore?: boolean
  next?: number
  data?: RespStoreListItem[]
}

export type RespGlobalRankItem = {
  uid: number
  username: string
  avatar?: string
  value: number
  rank: number
  level?: number
  playcount?: number
  acc?: number
  combo?: number
}

export type RespGlobalRank = {
  code: number
  data?: RespGlobalRankItem[]
  hasMore?: boolean
  next?: number
}

export type RespStoreEventItem = {
  eid: number
  scoreId?: number
  scoreID?: number
  active?: boolean
  cover?: string
  start?: string | number
  end?: string | number
  name?: string
  type?: string | number
  wiki?: number
}

export type RespStoreEvent = {
  code: number
  hasMore?: boolean
  next?: number
  data?: RespStoreEventItem[]
}

export type RespEventChartItem = {
  sid: number
  cid: number
  uid?: number
  creator?: string
  title?: string
  artist?: string
  version?: string
  level?: number
  length?: number
  type?: number
  cover?: string
  mode?: number
  time?: number
  hot?: number
  like?: number
  dislike?: number
}

export type RespEventChart = {
  code: number
  data?: RespEventChartItem[]
  hasMore?: boolean
  next?: number
}

export type RespRankingEventItem = {
  index?: number
  score?: number
  uid: number
  username?: string
}

export type RespRankingEvent = {
  code: number
  data?: RespRankingEventItem[]
}

export type RespEventCreate = {
  code: number
}

export type RespSkinListItem = {
  id: number
  uid?: number
  creator?: string
  name: string
  price: number
  preview?: string
  cover?: string
  buy?: boolean
  hot?: number
  mode?: number
  time?: number
}

export type RespSkinList = {
  code: number
  hasMore?: boolean
  next?: number
  data?: RespSkinListItem[]
}

export type RespSkinBuyData = {
  id: number
  name?: string
  url?: string
}

export type RespSkinBuy = {
  code: number
  data?: RespSkinBuyData
}

export type RespTagMeta = {
  id: number
  name: string
  type: number
}

export type RespSongInfo = {
  code: number
  sid: number
  title: string
  artist: string
  titleOrg?: string
  artistOrg?: string
  cover?: string
  length?: number
  bpm?: number
  tags?: number[]
  tagOptions?: RespTagMeta[]
}

export type RespSongChartsItem = {
  cid: number
  uid?: number
  creator?: string
  avatar?: string
  version?: string
  length?: number
  level?: number
  type?: number
  mode?: number
  time?: number
  hot?: number
}

export type RespSongCharts = {
  code: number
  data?: RespSongChartsItem[]
  hasMore?: boolean
  next?: number
}

export type RespChartInfo = {
  code: number
  sid?: number
  cid: number
  title?: string
  artist?: string
  titleOrg?: string
  artistOrg?: string
  cover?: string
  creator?: string
  type?: number
  uid?: number
  publisher?: string
  publisherId?: number
  version?: string
  mode?: number
  length?: number
  level?: number
  freeStyle?: number
  offset?: number
  hide?: boolean
  checksum?: string
  tags?: number[]
  tagOptions?: RespTagMeta[]
  like?: number
  dislike?: number
  hot?: number
  likeState?: number
}

export type RespRankingItem = {
  uid: number
  username: string
  avatar?: string
  score: number
  combo: number
  acc: number
  fc?: boolean
  judge?: number
  rank?: number
  mod?: number
  time?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
  ranking?: number
  pro?: boolean
}

export type RespRankingMeta = {
  level?: number
  rankStatus?: number
}

export type RespRanking = {
  code: number
  cid?: number
  sid?: number
  meta?: RespRankingMeta
  data?: RespRankingItem[]
}

export type RespCommentItem = {
  tid: number
  name: string
  uid: number
  time: number
  content: string
  num?: number
  active?: number
  playTime?: number
}

export type RespCommentList = {
  code: number
  data?: RespCommentItem[]
  next?: number
  hasMore?: boolean
}

export type RespCommentAdded = {
  code: number
  tid?: number
  time?: number
  num?: number
}

export type RespChartDonate = {
  gold: number
  time: number
  uid: number
  username?: string
  active?: number
  playTime?: number
}

export type RespChartDonateList = {
  code: number
  data?: RespChartDonate[]
}

export type RespWiki = {
  code: number
  wiki?: string
  raw?: boolean
  title?: string
  locked?: boolean
}

export type RespWikiSearchItem = {
  pid: number
  title: string
}

export type RespWikiSearch = {
  code: number
  data?: RespWikiSearchItem[]
  next?: number
  hasMore?: boolean
}

export type RespSaveWiki = {
  code: number
}

export type RespWikiTemplate = {
  code: number
  name?: string
  data?: unknown
  message?: string
}

export type RespCreateWiki = {
  code: number
  id?: number
  exist?: number
}

export type RespPushNews = {
  code: number
}

export type RespPlayerSearchItem = {
  uid: number
  username: string
}

export type RespPlayerSearch = {
  code: number
  data?: RespPlayerSearchItem[]
  next?: number
  hasMore?: boolean
}

export const fetchBasicInfo = (reqOpts?: RequestControls) =>
  getJson<RespBasicInfo>('/push/info/wt', { auth: false, priority: 'high', ...reqOpts })

export const fetchStoreList = (
  params?: {
    mode?: number
    beta?: number
    from?: number
    free?: number
    word?: string
    lvge?: number
    lvle?: number
    __v__?: string
    mcver?: number
  },
  options?: { clientVersion?: string } & RequestControls,
) =>
  getJson<RespStoreList>('/store/list', {
    params: { __v__: MALODY_VERSION, mcver: CLIENT_VER, ...params },
    headers: buildVersionHeader(options?.clientVersion),
    priority: options?.priority ?? 'high',
    signal: options?.signal,
  })

/** V2版本的store list接口，支持更丰富的筛选条件 */
export const fetchStoreListV2 = (
  params?: {
    word?: string       // 搜索关键词(匹配title,artist,creator,version,tag)
    org?: number        // 是否显示原始标题 (0/1)
    mode?: number       // 模式过滤(-1表示全部)
    type?: string       // chart状态过滤,逗号分隔(0=alpha,1=beta,2=stable)
    free?: number       // Freestyle过滤(-1表示全部)
    lvmin?: number      // 最低难度
    lvmax?: number      // 最高难度
    bpmmin?: number     // 最低BPM
    bpmmax?: number     // 最高BPM
    lenmin?: number     // 最短时长(秒)
    lenmax?: number     // 最长时长(秒)
    author?: number     // 谱师ID
    mcver?: number      // 客户端版本
    sort?: string       // 排序字段(time,hot,level)
    order?: string      // 排序方向(asc,desc)
    from?: number       // 分页起点(offset)
    limit?: number      // 每页数量
  },
  options?: { clientVersion?: string } & RequestControls,
) =>
  getJson<RespStoreList>('/store/list2', {
    params: { mcver: CLIENT_VER, ...params },
    headers: buildVersionHeader(options?.clientVersion),
    priority: options?.priority ?? 'high',
    signal: options?.signal,
  })

export const fetchStorePromote = (
  params?: { mode?: number; from?: number; free?: number; __v__?: string },
  options?: { clientVersion?: string } & RequestControls,
) =>
  getJson<RespStoreList>('/store/promote', {
    params: { __v__: MALODY_VERSION, mcver: CLIENT_VER, ...params },
    headers: buildVersionHeader(options?.clientVersion),
    priority: options?.priority ?? 'high',
    signal: options?.signal,
  })

export const fetchPlayerInfo = (
  params: { uid: number; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespPlayerInfo>('/player/info', {
    params: { touid: params.uid, ver: params.ver, bver: params.bver },
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
  })

export const fetchPlayerActivity = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerActivity>('/player/activity', {
    params: { touid: params.uid },
    ...reqOpts,
  })

export const fetchPlayerCharts = (
  params: { uid: number; from?: number; order?: number; mode?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespPlayerChartList>('/community/player/chart', {
    params: {
      touid: params.uid,
      from: params.from,
      order: params.order,
      mode: params.mode,
    },
    ...reqOpts,
  })

export const fetchPlayerAllRank = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerAllRank>('/ranking/player/all', {
    params: { touid: params.uid },
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
  })

export const fetchPlayerRecentScores = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerRecentScores>('/score/player/recent', {
    params: { touid: params.uid },
    ...reqOpts,
  })

export const fetchPlayerLabels = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerLabel>('/player/label', {
    params: { touid: params.uid },
    ...reqOpts,
  })

export const fetchPlayerAchievements = (
  params: { uid: number; page?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespPlayerAchieveList>('/account/achieve/list', {
    params: { touid: params.uid, page: params.page },
    ...reqOpts,
  })

export const deletePlayerBanner = () =>
  postForm<PackBase>('/upload/banner/delete')

export const savePlayerInfo = (payload: {
  name?: string
  birth?: string
  gender?: number
  area?: number
}) =>
  postForm<PackBase>('/player/info', {
    body: {
      name: payload.name,
      birth: payload.birth,
      gender: payload.gender,
      area: payload.area,
    },
  })

export const submitActivationCode = (payload: { code: string }) =>
  postForm<RespActivationCode>('/player/code', { body: { code: payload.code } })

export const fetchPlayerImageUpload = (params: { type: number; touid?: number }) =>
  getJson<RespImageUpload>('/player/image', { params })

export const grantPlayerLabels = (payload: { uids: string; item: number }) =>
  postForm<RespEmiriaGrantLabel>('/emiria/player/label/grant', {
    body: {
      uids: payload.uids,
      item: payload.item,
    },
  })

export const grantPlayerRings = (payload: { uids: string; item: number }) =>
  postForm<RespEmiriaGrantLabel>('/emiria/player/ring/grant', {
    body: {
      uids: payload.uids,
      item: payload.item,
    },
  })

export const revokePlayerLabels = (payload: { uids: string; item: number }) =>
  postForm<RespEmiriaGrantLabel>('/emiria/player/label/revoke', {
    body: {
      uids: payload.uids,
      item: payload.item,
    },
  })

export const revokePlayerRings = (payload: { uids: string; item: number }) =>
  postForm<RespEmiriaGrantLabel>('/emiria/player/ring/revoke', {
    body: {
      uids: payload.uids,
      item: payload.item,
    },
  })

export const finishImageUpload = (payload: { path: string }) =>
  postForm<PackBase>('/upload/finish', { body: { path: payload.path } })

export const fetchGlobalRank = (
  params: { mm?: number; mode?: number; from?: number; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespGlobalRank>('/ranking/global', {
    params,
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
  })

export const fetchStoreEvents = (
  params?: { active?: number; from?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespStoreEvent>('/store/events', {
    params,
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
  })

export const fetchEventCharts = async (params: { eid: number; org?: number; from?: number }) => {
  try {
    return await getJson<RespEventChart>('/event/event', { params })
  } catch {
    return getJson<RespEventChart>('/events/event', { params })
  }
}

export const createEvent = (payload: {
  eid?: number
  name: string
  type: number
  start: string
  end: string
  cids: string
  cover?: string
  wiki?: number
}) =>
  postForm<RespEventCreate>('/event/create', {
    body: {
      eid: payload.eid,
      name: payload.name,
      type: payload.type,
      start: payload.start,
      end: payload.end,
      cids: payload.cids,
      cover: payload.cover,
      wiki: payload.wiki,
    },
  })

export const fetchEventCoverUpload = (params: { eid: number; type?: number }) =>
  getJson<RespImageUpload>('/event/image', { params: { ...params, type: params.type ?? 1 } })

export const fetchSkinList = (params?: {
  uid?: number
  mode?: number
  word?: string
  from?: number
  sid?: number
}) =>
  getJson<RespSkinList>('/skin/list', { params })

export const fetchSkinDetail = (params: { sid: number }) => fetchSkinList({ sid: params.sid })

export const buySkin = (payload: { sid: number }) =>
  postForm<RespSkinBuy>('/skin/buy', { body: { sid: payload.sid, id: payload.sid } })

export const fetchSongInfo = (params: { sid: number; org?: number; meta?: number }) =>
  getJson<RespSongInfo>('/community/song/info', { params })

export const saveSongInfo = (payload: {
  sid: number
  title: string
  artist: string
  length: number
  bpm: number
  titleOrg?: string
  artistOrg?: string
  tags?: number[]
}) =>
  postForm<PackBase>('/community/song/info', {
    body: {
      sid: payload.sid,
      title: payload.title,
      artist: payload.artist,
      length: payload.length,
      bpm: payload.bpm,
      orgt: payload.titleOrg,
      orga: payload.artistOrg,
      tags: payload.tags !== undefined ? JSON.stringify(payload.tags) : undefined,
    },
  })

export const fetchSongCoverUpload = (params: { sid: number }) =>
  getJson<RespImageUpload>('/community/song/cover', { params })

export const fetchSongCharts = (params: { sid: number }) =>
  getJson<RespSongCharts>('/community/song/charts', { params })

export const fetchChartInfo = (params: { cid: number; hash?: string; org?: number; meta?: number }) =>
  getJson<RespChartInfo>('/community/chart/info', { params })

export const clearChartRanking = (payload: { cid: number }) =>
  postForm<PackBase>('/ranking/clear', {
    body: {
      cid: payload.cid,
    },
  })

export const saveChartInfo = (payload: {
  cid: number
  version?: string
  creator?: number
  length?: number
  level?: number
  mode?: number
  free?: number
  type?: number
  hide?: boolean
  offset?: number
  tags?: number[]
}) =>
  postForm<PackBase>('/community/chart/info', {
    body: {
      cid: payload.cid,
      version: payload.version,
      creator: payload.creator,
      length: payload.length,
      level: payload.level,
      mode: payload.mode,
      free: payload.free,
      type: payload.type,
      hide: payload.hide === undefined ? undefined : payload.hide ? 'True' : 'False',
      offset: payload.offset,
      tags: payload.tags !== undefined ? JSON.stringify(payload.tags) : undefined,
    },
  })

export const likeChart = (payload: { cid: number; state: number; hash?: string; score?: string; n?: number; choice?: number }) =>
  postForm<PackBase>('/community/chart/like', {
    body: {
      cid: payload.cid,
      hash: payload.hash,
      state: payload.state,
      score: payload.score,
      n: payload.n,
      choice: payload.choice,
    },
  })

export const fetchRankingList = (
  params: { cid: number; pro?: number; order?: number; hash?: string; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespRanking>('/ranking/list', { params, ...reqOpts })

export type RespRankingFirst5Item = {
  uid: number
  username: string
  time: number
}

export type RespRankingFirst5 = {
  code: number
  first3?: RespRankingFirst5Item
  first4?: RespRankingFirst5Item
  first5?: RespRankingFirst5Item
}

export const fetchRankingFirst5 = (params: { cid: number }) =>
  getJson<RespRankingFirst5>('/ranking/first5', { params })

export const fetchEventRanking = (params: { eid: number }) =>
  getJson<RespRankingEvent>('/ranking/event', { params })

export const fetchComments = (params: { cid: number; from?: number; ver?: number; bver?: number }) =>
  getJson<RespCommentList>('/comment/list', { params })

export const addComment = (payload: { cid: number; content: string }) =>
  postForm<RespCommentAdded>('/comment/add', { body: { cid: payload.cid, content: payload.content } })

export const deleteComment = (payload: { tid: number }) => postForm<PackBase>('/comment/delete', { body: { tid: payload.tid } })

export const fetchChartDonateList = (params: { cid: number }) => getJson<RespChartDonateList>('/community/chart/donate', { params })

export const donateChart = (payload: { cid: number; gold: number }) =>
  postForm<PackBase>('/community/chart/donate', { body: { cid: payload.cid, gold: payload.gold } })

export const fetchWiki = (
  params: {
    lang?: number
    touid?: number
    sid?: number
    cid?: number
    pid?: number
    prefix?: string
    raw?: number
  },
  reqOpts?: RequestControls,
) =>
  getJson<RespWiki>('/community/wiki', { params, ...reqOpts })

export const searchWiki = (params: { keyword: string; from?: number; limit?: number }) =>
  getJson<RespWikiSearch>('/community/wiki/search', { params })

export const saveWiki = (payload: {
  wiki: string
  lang?: number
  touid?: number
  sid?: number
  cid?: number
  pid?: number
  prefix?: string
  uid: number
}) =>
  postForm<RespSaveWiki>('/community/wiki', {
    params: { uid: payload.uid },
    body: {
      wiki: payload.wiki,
      lang: payload.lang,
      touid: payload.touid,
      sid: payload.sid,
      cid: payload.cid,
      pid: payload.pid,
      prefix: payload.prefix,
    },
  })

export const fetchWikiTemplate = (
  params: { name: string } & Record<string, string | number | undefined>,
  reqOpts?: RequestControls,
) => {
  const safeParams: Record<string, string | number | undefined> = {}
  Object.entries(params).forEach(([k, v]) => {
    if (k === 'key' || k === 'uid' || k === '__proto__' || k === 'constructor' || k === 'prototype') {
      return
    }
    safeParams[k] = v
  })
  return getJson<RespWikiTemplate>('/web/wiki/template', { params: safeParams, ...reqOpts })
}

export const createWikiPage = (payload: { uid: number; title: string; type?: number }) =>
  postForm<RespCreateWiki>('/community/wiki/create', {
    params: { uid: payload.uid },
    body: { title: payload.title, type: payload.type ?? 1 },
  })

export const lockWikiPage = (payload: { pid: number; uid: number; locked: number }) =>
  postForm<PackBase>('/community/wiki/lock', {
    params: { uid: payload.uid },
    body: { pid: payload.pid, locked: payload.locked },
  })

export const updateWikiTitle = (payload: { pid: number; uid: number; title: string }) =>
  postForm<PackBase>('/community/wiki/title', {
    params: { uid: payload.uid },
    body: { pid: payload.pid, title: payload.title },
  })

export const deleteWikiPage = (payload: { pid: number; uid: number }) =>
  postForm<PackBase>('/community/wiki/delete', {
    params: { uid: payload.uid },
    body: { pid: payload.pid },
  })

export const toggleWikiNews = (payload: { pid: number; uid: number }) =>
  postForm<RespPushNews>('/push/news', {
    params: { uid: payload.uid },
    body: { pid: payload.pid },
  })

export const searchPlayer = (params: { keyword: string; from?: number; limit?: number; ver?: number; bver?: number }) =>
  getJson<RespPlayerSearch>('/player/search', { params })

export const login = (payload: { name: string; psw: string; ver?: number; h?: string; bver?: number }) =>
  postForm<RespLogin>('/account/login/wt', {
    auth: false,
    body: {
      name: payload.name,
      psw: payload.psw,
      ver: payload.ver ?? CLIENT_VER,
      h: payload.h,
      bver: payload.bver,
    },
  })

export const register = (payload: {
  name: string
  psw: string
  email: string
  ver?: number
  h?: string
  bver?: number
}) =>
  postForm<RespLogin>('/account/register/wt', {
    auth: false,
    body: {
      name: payload.name,
      psw: payload.psw,
      email: payload.email,
      ver: payload.ver ?? CLIENT_VER,
      h: payload.h,
      bver: payload.bver,
    },
  })

export const fetchRoomHistoryLog = (params: { mid: string | number }) => {
  const cleanMid = String(params.mid ?? '').trim()
  if (!isSafeHistoryMid(cleanMid)) {
    return Promise.reject(new Error('Invalid history mid'))
  }
  return getText(`/history/${encodeURIComponent(cleanMid)}`)
}
