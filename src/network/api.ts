import { withGlobalLoading } from '../lib/loading'
import {
  isSafeHistoryMid,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from '../utils/security'

const API_BASE = (import.meta.env?.VITE_API_BASE ?? 'https://api.mugzone.net/api').replace(/\/$/, '')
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
  Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError',
  )

type FetchOptions = {
  params?: Record<string, string | number | undefined>
  auth?: boolean
  headers?: Record<string, string>
  allowBizError?: boolean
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

// Remote API limit: 20 req / 10s. Keep client strictly <= 16 req / 10.5s across reloads/tabs,
// reserving half the window exclusively for foreground high/normal page navigation.
const RATE_WINDOW_MS = 10_500
const RATE_MAX_REQUESTS = 16
const LOW_PRIORITY_MAX_IN_WINDOW = 8
const MAX_CONCURRENT_REQUESTS = 3
const MIN_DISPATCH_GAP_MS = 85

const GET_CACHE_TTL_MS = 180_000
const GET_CACHE_MAX_ENTRIES = 300
const NON_CACHEABLE_GET_PREFIXES = [
  '/web/auth/',
  '/upload/',
  '/player/image',
  // 段位成绩随隐私设置与官方排行榜配置变化，不进 3 分钟 GET 缓存。
  '/player/dan',
  '/event/image',
  '/community/song/cover',
  '/account/msg/unread',
  '/account/activate/',
  '/account/email/',
  '/account/publish',
  '/account/invite',
  '/emiri/',
  '/emiria/',
  '/plugin/talk/',
  '/talk/',
  '/submission/',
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
  controller: AbortController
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

const getLocal = (): Storage | undefined => {
  if (typeof window === 'undefined') return undefined
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const readRecentRateTimestamps = (now: number): number[] => {
  const cutoff = now - RATE_WINDOW_MS
  memoryRateTimestamps = memoryRateTimestamps.filter((ts) => ts > cutoff)
  try {
    const raw = safeStorageGet(getLocal(), STORAGE_RATE_TS)
    if (!raw) return memoryRateTimestamps
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return memoryRateTimestamps
    const merged = new Set<number>(memoryRateTimestamps)
    for (const v of parsed) {
      if (typeof v === 'number' && Number.isFinite(v) && v > cutoff && v <= now + 5_000) {
        merged.add(v)
      }
    }
    memoryRateTimestamps = Array.from(merged).sort((a, b) => a - b)
  } catch {
    // Ignore storage parse failures
  }
  return memoryRateTimestamps
}

const recordRateTimestamp = (now: number) => {
  const list = readRecentRateTimestamps(now)
  list.push(now)
  memoryRateTimestamps = list.slice(-40)
  try {
    safeStorageSet(getLocal(), STORAGE_RATE_TS, JSON.stringify(memoryRateTimestamps))
  } catch {
    // Ignore storage write failures
  }
}

const isCacheableGetPath = (path: string) =>
  !NON_CACHEABLE_GET_PREFIXES.some((prefix) => path.startsWith(prefix))

const pruneCache = () => {
  const now = Date.now()
  for (const [k, v] of getCache.entries()) {
    if (v.expiresAt <= now) getCache.delete(k)
  }
  while (getCache.size > GET_CACHE_MAX_ENTRIES) {
    const firstKey = getCache.keys().next().value
    if (firstKey === undefined) break
    getCache.delete(firstKey)
  }
}

const scheduleDrain = (delayMs: number) => {
  if (drainTimer !== undefined) return
  drainTimer = setTimeout(() => {
    drainTimer = undefined
    drainQueue()
  }, Math.max(16, delayMs))
}

const dropAbortedTasks = () => {
  for (let i = requestQueue.length - 1; i >= 0; i -= 1) {
    if (requestQueue[i].isAborted()) {
      const [removed] = requestQueue.splice(i, 1)
      removed.cancel()
    }
  }
}

const drainQueue = () => {
  dropAbortedTasks()
  while (activeRequestCount < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    const now = Date.now()
    const recent = readRecentRateTimestamps(now)
    const gapWait = lastDispatchAt + MIN_DISPATCH_GAP_MS - now
    if (gapWait > 0) {
      scheduleDrain(gapWait)
      return
    }

    const totalCapHit = recent.length >= RATE_MAX_REQUESTS
    if (totalCapHit) {
      const oldest = recent[0] ?? now
      scheduleDrain(oldest + RATE_WINDOW_MS - now + 35)
      return
    }

    const lowCapHit = recent.length >= LOW_PRIORITY_MAX_IN_WINDOW
    const nextIdx = requestQueue.findIndex((task) => !lowCapHit || task.priority !== 'low')
    if (nextIdx === -1) {
      const oldest = recent[0] ?? now
      scheduleDrain(oldest + RATE_WINDOW_MS - now + 35)
      return
    }

    const [task] = requestQueue.splice(nextIdx, 1)
    if (task.isAborted()) {
      task.cancel()
      continue
    }

    activeRequestCount += 1
    lastDispatchAt = now
    recordRateTimestamp(now)
    task.run()
  }
}

const enqueueRequest = <T>(
  executor: () => Promise<T>,
  priority: RequestPriority = 'normal',
  signal?: AbortSignal,
  onDispatch?: () => void,
): Promise<T> => {
  if (signal?.aborted) {
    return Promise.reject(createAbortError())
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false
    let started = false
    const onAbort = () => {
      if (settled || started) return
      settled = true
      dropAbortedTasks()
      reject(createAbortError())
    }
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true })
    }
    const cleanupSignal = () => {
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    const task: QueuedTask = {
      priority,
      isAborted: () => Boolean(signal?.aborted),
      cancel: () => {
        if (settled) return
        settled = true
        cleanupSignal()
        reject(createAbortError())
      },
      run: () => {
        started = true
        onDispatch?.()
        executor()
          .then((result) => {
            if (!settled) {
              settled = true
              cleanupSignal()
              resolve(result)
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true
              cleanupSignal()
              reject(err)
            }
          })
          .finally(() => {
            activeRequestCount = Math.max(0, activeRequestCount - 1)
            drainQueue()
          })
      },
    }

    const rank = PRIORITY_RANK[priority]
    let insertAt = requestQueue.length
    for (let i = 0; i < requestQueue.length; i += 1) {
      if (PRIORITY_RANK[requestQueue[i].priority] > rank) {
        insertAt = i
        break
      }
    }
    requestQueue.splice(insertAt, 0, task)
    drainQueue()
  })
}

export const buildUrl = (path: string, params?: Record<string, string | number | undefined>) => {
  const cleanBase = API_BASE.endsWith('/') ? API_BASE.slice(0, -1) : API_BASE
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const search = new URLSearchParams()

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined) return
      search.set(key, String(value))
    })
  }

  const query = search.toString()
  return `${cleanBase}${cleanPath}${query ? `?${query}` : ''}`
}

const loadStoredSession = (): AuthSession | undefined => {
  if (cachedSession) return cachedSession
  const store = getLocal()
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
  const store = getLocal()
  if (!session) {
    safeStorageRemove(store, STORAGE_KEY)
    safeStorageRemove(store, STORAGE_UID)
    safeStorageRemove(store, STORAGE_STORE_KEY)
    safeStorageRemove(store, STORAGE_USERNAME)
    safeStorageRemove(store, STORAGE_GROUPS)
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('malody:session'))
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
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('malody:session'))
}

export const getSession = (): AuthSession | undefined => {
  return loadStoredSession()
}

export const subscribeSessionSync = (listener: (session?: AuthSession) => void) => {
  if (typeof window === 'undefined') return () => {}
  const sync = () => {
    cachedSession = undefined
    clearApiCache()
    listener(loadStoredSession())
  }
  const onStorage = (ev: StorageEvent) => {
    if (
      ev.key === null ||
      ev.key === STORAGE_KEY ||
      ev.key === STORAGE_UID ||
      ev.key === STORAGE_STORE_KEY ||
      ev.key === STORAGE_USERNAME ||
      ev.key === STORAGE_GROUPS
    ) {
      sync()
    }
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener('malody:session', sync)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('malody:session', sync)
  }
}

const fetchGuestSession = async (): Promise<AuthSession> => {
  const url = buildUrl('/web/auth/guest/wt')
  const res = await fetch(url, { credentials: 'include' })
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
        const current = loadStoredSession()
        if (current) return current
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
  /** 是否显示全局「发送中」浮层，默认 true。已有进度条等反馈的请求可关掉。 */
  loading?: boolean
}

const CLIENT_VER = 1
const MALODY_VERSION = '6.3.22'
const buildVersionHeader = (clientVersion?: string) => {
  if (!canSendCustomHeaders) return undefined
  return { Malody: clientVersion ?? MALODY_VERSION }
}

export const CODE_NOT_LOGIN = -1000
export const SESSION_EXPIRED_EVENT = 'malody:session-expired'

export class BizError extends Error {
  constructor(readonly code: number, message?: string) {
    super(message ?? `Request failed: ${code}`)
    this.name = 'BizError'
  }
}

const parseBizPack = (text: string): PackBase | undefined => {
  try {
    const data = JSON.parse(text) as unknown
    if (data && typeof data === 'object') {
      const { code, message } = data as { code?: unknown; message?: unknown }
      if (typeof code === 'number') {
        return { code, message: typeof message === 'string' ? message : undefined }
      }
    }
  } catch {
  }
  return undefined
}

const expireSessionIfNeeded = (requiresAuth: boolean, sentSession?: AuthSession) => {
  if (!requiresAuth || typeof window === 'undefined') return
  const current = loadStoredSession()
  if (!current || current.uid <= 1) return
  if (sentSession && (current.uid !== sentSession.uid || current.key !== sentSession.key)) return
  setSession(undefined)
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
}

const handleBizCode = (
  text: string,
  opts: { requiresAuth: boolean; allowBizError?: boolean; sentSession?: AuthSession },
) => {
  const pack = parseBizPack(text)
  if (!pack || pack.code >= 0) return
  if (pack.code === CODE_NOT_LOGIN) {
    expireSessionIfNeeded(opts.requiresAuth, opts.sentSession)
    // 登录态失效统一在此终止，不受 allowBizError 影响：避免 -1000 被页面兜底成网络错误。
    throw new BizError(pack.code, 'Please login')
  }
  if (!opts.allowBizError) {
    throw new BizError(pack.code, pack.message)
  }
}

const doPostForm = async <T>(path: string, options?: PostOptions): Promise<T> => {
  const requiresAuth = options?.auth ?? true
  const params: Record<string, string | number | undefined> = { ...(options?.params ?? {}) }
  const body: Record<string, string | number | undefined> = { ...(options?.body ?? {}) }
  let sentSession: AuthSession | undefined

  if (requiresAuth) {
    const session = await ensureSession()
    sentSession = session
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    if (!params.key) params.key = keyToUse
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
    options?.priority ?? 'high',
    options?.signal,
  )

  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`)
  }
  const text = await res.text()
  handleBizCode(text, { requiresAuth, allowBizError: options?.allowBizError, sentSession })
  clearApiCache()
  try {
    return JSON.parse(text) as T
  } catch {
    return text as T
  }
}

/**
 * 本站所有 POST 的统一入口。默认接一层全局 loading 浮层：保存、回复、删除、
 * 购买、登录等写操作在等待服务器时都有可见反馈，遮罩也会挡住重复点击。
 * 上传流程末尾这类已有进度条反馈的请求可用 options.loading = false 跳过。
 */
export const postForm = async <T>(path: string, options?: PostOptions): Promise<T> => {
  if (options?.loading === false) return doPostForm<T>(path, options)
  return withGlobalLoading(() => doPostForm<T>(path, options))
}

export const getJson = async <T>(path: string, options?: FetchOptions): Promise<T> => {
  const signal = options?.signal
  if (signal?.aborted) {
    throw createAbortError()
  }
  const requiresAuth = options?.auth ?? true
  const params = { ...(options?.params ?? {}) }
  let sentSession: AuthSession | undefined

  if (requiresAuth) {
    const session = await ensureSession()
    sentSession = session
    if (signal?.aborted) {
      throw createAbortError()
    }
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    if (!params.key) params.key = keyToUse
    params.uid ??= session.uid
  }

  const url = buildUrl(path, params)
  const cacheable = isCacheableGetPath(path)

  if (cacheable) {
    const cached = getCache.get(url)
    if (cached && cached.expiresAt > Date.now()) {
      const data = cached.data as T
      if (
        !options?.allowBizError &&
        data &&
        typeof data === 'object' &&
        'code' in (data as Record<string, unknown>) &&
        typeof (data as unknown as { code?: unknown }).code === 'number' &&
        (data as unknown as { code: number }).code < 0
      ) {
        const pack = data as unknown as { code: number; message?: string }
        if (pack.code === CODE_NOT_LOGIN) expireSessionIfNeeded(requiresAuth, sentSession)
        throw new BizError(
          pack.code,
          pack.code === CODE_NOT_LOGIN ? 'Please login' : pack.message,
        )
      }
      return data
    }
    if (cached) getCache.delete(url)
  }

  const inflightKey = `${url}|${options?.allowBizError ? 'allow' : 'strict'}`
  let entry = inFlightGet.get(inflightKey)
  if (!entry) {
    const controller = new AbortController()
    const created: InFlightEntry = {
      promise: Promise.resolve(),
      subscribers: 0,
      dispatched: false,
      controller,
    }
    created.promise = enqueueRequest(
      async () => {
        const res = await fetch(url, {
          headers: options?.headers,
          credentials: 'include',
          signal: controller.signal,
        })
        if (!res.ok) {
          throw new Error(`Request failed: ${res.status}`)
        }
        const text = await res.text()
        handleBizCode(text, { requiresAuth, allowBizError: options?.allowBizError, sentSession })
        const parsed = JSON.parse(text) as T
        if (cacheable) {
          pruneCache()
          getCache.set(url, { data: parsed, expiresAt: Date.now() + GET_CACHE_TTL_MS })
        }
        return parsed
      },
      options?.priority ?? 'normal',
      controller.signal,
      () => {
        created.dispatched = true
      },
    ).finally(() => {
      if (inFlightGet.get(inflightKey) === created) {
        inFlightGet.delete(inflightKey)
      }
    })
    // Prevent unhandled rejection if every subscriber aborts while queued/in-flight
    created.promise.catch(() => undefined)
    entry = created
    inFlightGet.set(inflightKey, entry)
  }

  entry.subscribers += 1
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
      if (activeEntry.subscribers <= 0) {
        if (inFlightGet.get(inflightKey) === activeEntry) {
          inFlightGet.delete(inflightKey)
        }
        activeEntry.controller.abort()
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
      },
    )
  })
}

export const getText = async (path: string, options?: FetchOptions): Promise<string> => {
  const signal = options?.signal
  if (signal?.aborted) {
    throw createAbortError()
  }
  const requiresAuth = options?.auth ?? true
  const params = { ...(options?.params ?? {}) }
  let sentSession: AuthSession | undefined

  if (requiresAuth) {
    const session = await ensureSession()
    sentSession = session
    if (signal?.aborted) {
      throw createAbortError()
    }
    const isStorePath = path.includes('/store/') || path.includes('/skin/')
    const keyToUse = isStorePath ? session.storeKey ?? session.key : session.key
    if (!params.key) params.key = keyToUse
    params.uid ??= session.uid
  }

  const url = buildUrl(path, params)
  const res = await enqueueRequest(
    () => fetch(url, { credentials: 'include', headers: options?.headers }),
    options?.priority ?? 'normal',
    signal,
  )
  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`)
  }
  const text = await res.text()
  handleBizCode(text, { requiresAuth, sentSession })
  return text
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
  showDanCertification?: 0 | 1 | null
  showDanRating?: 0 | 1 | null
  // 上游 Phase 2 内联：奖状与成就数，个人主页无需额外两次点查
  labels?: Array<{ item: number; count: number }>
  achievementCount?: number
  uid?: number
  username?: string
  name?: string
  email?: string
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
  // 服务端按生日算出的整数年龄，供非本人会话展示；无有效生日时字段缺席
  age?: number
  lastPlay?: number
  last_play?: number
  playTime?: number
  play_time?: number
  playedTime?: number
  played_time?: number
  stableCharts?: number
  unstableCharts?: number
  // 上游按 temp_data_chart.mode 拆分的上架/未上架统计（key 为模式编号字符串）
  stableChartsByMode?: Record<string, number>
  unstableChartsByMode?: Record<string, number>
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
  friend?: number
  friend_type?: number
  friendType?: number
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
  cover_url?: string
  mode?: number
  type?: number
  version?: string
  display_version?: string
  level?: number
  length?: number
  hot?: number
  like?: number
  time?: number
  time_str?: string
  lastedit?: number
  lastedit_str?: string
}

export type RespPlayerRecentScore = {
  chart_id?: number
  mode?: number
  score?: number
  combo?: number
  acc?: number
  fc?: boolean
  rank?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
  judge?: number
  judge_str?: string
  mod?: number
  mod_str?: string
  time?: number
  time_from_now?: string
  chart?: {
    id?: number
    version?: string
    display_version?: string
    level?: number
    song?: { title?: string; cover?: string; cover_url?: string }
  }
}

export type RespPlayerRecentScoreItem = RespPlayerRecentScore

export type RespPlayerRecentScores = {
  code: number
  data?:
    | RespPlayerRecentScoreItem[]
    | {
        data?: RespPlayerRecentScoreItem[]
        list?: RespPlayerRecentScoreItem[]
      }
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
  type?: number
  time?: number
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

export type RespPlayerChartList = {
  code: number
  data?: RespPlayerChartItem[]
  hasMore?: boolean
  next?: number
}

export type RespPlayerAllRankItem = {
  mode?: number
  rank?: number
  gradeRank?: number
  value?: number
  acc?: number
  combo?: number
  level?: number
  pc?: number
  playcount?: number
  exp?: number
  exp_rank?: number
  grade?: number
}

export type RespPlayerAllRank = {
  code: number
  data?: RespPlayerAllRankItem[]
}

export type RespPlayerLabelItem = {
  item: number
  count: number
}

export type RespPlayerLabel = {
  code: number
  data?: RespPlayerLabelItem[]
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

export type RespStoreListChartItem = {
  cid: number
  mode: number
  version: string
  level: number
  type: number
  uid?: number
  creator?: string
  avatar?: string
}

export type RespStoreListItem = {
  sid: number
  title: string
  artist: string
  cover: string
  bg?: string
  bgImage?: string
  bg_image?: string
  background?: string
  length: number
  bpm: number
  mode: number
  tags?: string[]
  lastedit: number
  // ?withCharts=1 时内联的轻量谱面列表（悬停预览免点查）
  charts?: RespStoreListChartItem[]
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
  banner?: string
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
  avatar?: string
  banner?: string
}

export type RespEventChartScore = {
  cid: number
  score: number
  acc?: number
  combo?: number
  fc?: boolean
  grade?: number
  ranking?: number
  judge?: number
  mod?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
}

export type RespRankingEvent = {
  code: number
  data?: RespRankingEventItem[]
  // ?withCharts=1：uid -> cid -> 单图成绩快照，替代逐图 /ranking/list 反查
  charts?: Record<string, Record<string, RespEventChartScore>>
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
  /** Optional native BPM when upstream populates it on `/community/chart/info`. */
  bpm?: number
  /** Optional native total note count when upstream populates it on `/community/chart/info`. */
  noteCount?: number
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
  isAss?: boolean
  isPub?: boolean
  isSelf?: boolean
  canHide?: boolean
}

export type RespRankingItem = {
  uid: number
  username: string
  avatar?: string
  banner?: string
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
  isorg?: boolean
  limit?: number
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
  getJson<RespBasicInfo>('/push/info/wt', { auth: false, priority: 'high', allowBizError: true, ...reqOpts })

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
    allowBizError: true,
  })

export const fetchStoreListV2 = (
  params?: {
    word?: string
    org?: number
    mode?: number
    type?: string
    free?: number
    lvmin?: number
    lvmax?: number
    bpmmin?: number
    bpmmax?: number
    lenmin?: number
    lenmax?: number
    author?: number
    mcver?: number
    sort?: string
    order?: string
    from?: number
    limit?: number
    withCharts?: number
  },
  options?: { clientVersion?: string } & RequestControls,
) =>
  getJson<RespStoreList>('/store/list2', {
    params: { mcver: CLIENT_VER, ...params },
    headers: buildVersionHeader(options?.clientVersion),
    priority: options?.priority ?? 'high',
    signal: options?.signal,
    allowBizError: true,
  })

export const fetchStorePromote = (
  params?: { mode?: number; from?: number; free?: number; __v__?: string },
  options?: { clientVersion?: string } & RequestControls,
) =>
  getJson<RespStoreList>('/store/promote', {
    params: { __v__: MALODY_VERSION, mcver: CLIENT_VER, ...params },
    headers: buildVersionHeader(options?.clientVersion),
    priority: options?.priority,
    signal: options?.signal,
    allowBizError: true,
  })

export const fetchPlayerInfo = (
  params: { uid: number; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespPlayerInfo>('/player/info', {
    params: { touid: params.uid, ver: params.ver, bver: params.bver },
    allowBizError: true,
    ...reqOpts,
  })

export const fetchPlayerActivity = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerActivity>('/player/activity', {
    params: { touid: params.uid },
    allowBizError: true,
    ...reqOpts,
  })

export const fetchPlayerRecentScores = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerRecentScores>('/score/player/recent', {
    params: { touid: params.uid },
    allowBizError: true,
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
    allowBizError: true,
    ...reqOpts,
  })

export const fetchPlayerAllRank = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerAllRank>('/ranking/player/all', {
    params: { touid: params.uid },
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
    allowBizError: true,
  })

export const fetchPlayerLabels = (params: { uid: number }, reqOpts?: RequestControls) =>
  getJson<RespPlayerLabel>('/player/label', {
    params: { touid: params.uid },
    allowBizError: true,
    ...reqOpts,
  })

/**
 * Toggle friend status with another player (`POST /player/friend/toggle`).
 * Live API returns `{ code: 0 }` (removed), `{ code: 1 }` (following/friend), or `{ code: 2 }` (mutual friend);
 * negative codes indicate business errors (e.g. -1000 not logged in).
 */
export const togglePlayerFriend = (touid: number) =>
  postForm<{ code: number }>('/player/friend/toggle', {
    body: { touid },
    allowBizError: true,
  })

export const fetchPlayerAchievements = (
  params: { uid: number; page?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespPlayerAchieveList>('/account/achieve/list', {
    params: { touid: params.uid, page: params.page },
    allowBizError: true,
    ...reqOpts,
  })

export const deletePlayerBanner = () =>
  postForm<PackBase>('/upload/banner/delete', { allowBizError: true })

export const savePlayerInfo = (payload: {
  showDanCertification?: 0 | 1 | null
  showDanRating?: 0 | 1 | null
  name?: string
  birth?: string
  gender?: number
  area?: number
  tab?: number
}) =>
  postForm<PackBase>('/player/info', {
    allowBizError: true,
    body: {
      showDanCertification: payload.showDanCertification ?? undefined,
      showDanRating: payload.showDanRating ?? undefined,
      name: payload.name,
      birth: payload.birth,
      gender: payload.gender,
      area: payload.area,
      tab: payload.tab,
    },
  })

export const submitActivationCode = (payload: { code: string }) =>
  postForm<RespActivationCode>('/player/code', { body: { code: payload.code }, allowBizError: true })

export const fetchPlayerImageUpload = (params: { type: number; touid?: number }) =>
  getJson<RespImageUpload>('/player/image', { params, allowBizError: true })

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

export type RespCommand = {
  code: number
  data?: string
}

export const execCommand = (cmd: string) =>
  postForm<RespCommand>('/emiria/command/exec', {
    body: { cmd },
    allowBizError: true,
  })

export type RespCommandAccess = {
  code: number
  data?: { allowed?: boolean }
}

export const fetchCommandAccess = () =>
  getJson<RespCommandAccess>('/emiria/command/access')


export type SkinHashRow = {
  id: number
  skin: number
  hash: string
}

export type RespSkinHashList = {
  code: number
  data?: { list?: SkinHashRow[] }
}

export const fetchSkinHashList = () =>
  getJson<RespSkinHashList>('/emiria/skinhash/list')

export type RespSkinHashSave = { code: number }

export const saveSkinHash = (payload: {
  act: 'del' | 'save'
  id: number
  skin?: string
  hash?: string
}) =>
  postForm<RespSkinHashSave>('/emiria/skinhash/save', {
    body: {
      act: payload.act,
      id: payload.id,
      skin: payload.skin,
      hash: payload.hash,
    },
    allowBizError: true,
  })

export type RunningConfigRow = {
  id: number
  key: string
  val: string
}

export type RunningConfigGroup = {
  type: number
  name: string
  rows: RunningConfigRow[]
}

export type RunningNewsRow = {
  id: number
  title: string
  desc: string
  link: string
  time: number
}

export type RespRunningList = {
  code: number
  data?: { config?: RunningConfigGroup[]; news?: RunningNewsRow[] }
}

export const fetchRunningList = () =>
  getJson<RespRunningList>('/emiria/running/list')

export type RespRunningSave = { code: number }

export const saveRunningConfig = (payload: {
  act: 'del' | 'save'
  target: number
  id: number
  key?: string
  val?: string
}) =>
  postForm<RespRunningSave>('/emiria/running/save', {
    body: {
      type: 'web_config',
      act: payload.act,
      target: payload.target,
      id: payload.id,
      key: payload.key,
      val: payload.val,
    },
    allowBizError: true,
  })

export const saveRunningNews = (payload: {
  act: 'del' | 'save'
  id: number
  title?: string
  desc?: string
  link?: string
}) =>
  postForm<RespRunningSave>('/emiria/running/save', {
    body: {
      type: 'web_news',
      act: payload.act,
      id: payload.id,
      title: payload.title,
      desc: payload.desc,
      link: payload.link,
    },
    allowBizError: true,
  })

// 上传流程的落库确认，不是用户直接触发的「保存/回复」：此时页面已显示
// UploadProgress 进度条，再叠一层遮罩只会闪一下，故不进全局 loading。
export const finishImageUpload = (payload: { path: string }) =>
  postForm<PackBase>('/upload/finish', {
    body: { path: payload.path },
    allowBizError: true,
    loading: false,
  })

export const fetchGlobalRank = (
  params: { mm?: number; mode?: number; from?: number; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespGlobalRank>('/ranking/global', {
    params,
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
    allowBizError: true,
  })

export const fetchStoreEvents = (
  params?: { active?: number; from?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespStoreEvent>('/store/events', {
    params,
    priority: reqOpts?.priority ?? 'high',
    signal: reqOpts?.signal,
    allowBizError: true,
  })

export const fetchEventCharts = async (params: { eid: number; org?: number; from?: number }) => {
  try {
    return await getJson<RespEventChart>('/event/event', { params, allowBizError: true })
  } catch {
    return getJson<RespEventChart>('/store/event', { params, allowBizError: true })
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
    allowBizError: true,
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
  getJson<RespImageUpload>('/event/image', { params: { ...params, type: params.type ?? 1 }, allowBizError: true })

export const fetchSkinList = (params?: {
  uid?: number
  mode?: number
  word?: string
  from?: number
  sid?: number
}) =>
  getJson<RespSkinList>('/skin/list', { params, allowBizError: true })

export const fetchSkinDetail = (params: { sid: number }) => fetchSkinList({ sid: params.sid })

export const buySkin = (payload: { sid: number }) =>
  postForm<RespSkinBuy>('/skin/buy', { body: { sid: payload.sid, id: payload.sid }, allowBizError: true })

export const fetchSongInfo = (params: { sid: number; org?: number; meta?: number }) =>
  getJson<RespSongInfo>('/community/song/info', { params, allowBizError: true })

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
  getJson<RespImageUpload>('/community/song/cover', { params, allowBizError: true })

export const fetchSongCharts = (params: { sid: number }, reqOpts?: RequestControls) =>
  getJson<RespSongCharts>('/community/song/charts', { params, allowBizError: true, ...reqOpts })

export const fetchChartInfo = (
  params: { cid: number; hash?: string; org?: number; meta?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespChartInfo>('/community/chart/info', { params, allowBizError: true, ...reqOpts })

export const clearChartRanking = (payload: { cid: number }) =>
  postForm<PackBase>('/ranking/clear', {
    body: {
      cid: payload.cid,
    },
  })

// 推广的业务返回码较多（-2002/-2004/-2008/-2009/-2010），交给页面按码提示，
// 不让 handleBizCode 统一抛成 BizError('System error')。
export const promoteChart = (payload: { cid: number }) =>
  postForm<PackBase>('/community/chart/promote', {
    body: { cid: payload.cid },
    allowBizError: true,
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
  params: { cid: number; pro?: number; order?: number; judge?: number; hash?: string; ver?: number; bver?: number },
  reqOpts?: RequestControls,
) =>
  getJson<RespRanking>('/ranking/list', { params, allowBizError: true, ...reqOpts })

export type RespRankingFirst5Item = {
  uid: number
  username: string
  time: number
  // 上游 Phase 2 首通成绩快照（与 /ranking/list 统一成绩 Schema 对齐）
  score?: number
  acc?: number
  combo?: number
  fc?: boolean
  rank?: number
  judge?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
  mod?: number
}

export type RespRankingFirst5 = {
  code: number
  first3?: RespRankingFirst5Item
  first4?: RespRankingFirst5Item
  first5?: RespRankingFirst5Item
}

export const fetchRankingFirst5 = (params: { cid: number }) =>
  getJson<RespRankingFirst5>('/ranking/first5', { params, allowBizError: true })

export const fetchEventRanking = (params: { eid: number; withCharts?: number }) =>
  getJson<RespRankingEvent>('/ranking/event', { params, allowBizError: true })

// Phase 2 聚合接口：一次拿活动元信息 + 活动谱面，替代翻页找活动与逐图反查。
export const fetchEventDetail = (params: { eid: number; org?: number }) =>
  getJson<{
    code: number
    data?: { event?: RespStoreEventItem; charts?: RespEventChartItem[]; scoreId?: number }
    message?: string
  }>('/event/detail', { params, allowBizError: true })

// Phase 2 聚合接口：与 /player/info 同源的基础字段 + 可选 sections。
export const fetchPlayerProfile = (params: { touid: number; sections?: string }) =>
  getJson<{ code: number; data?: RespPlayerInfoData & { activity?: unknown[] } }>(
    '/player/profile',
    { params, allowBizError: true },
  )

export const fetchComments = (params: { cid: number; from?: number; ver?: number; bver?: number }) =>
  getJson<RespCommentList>('/comment/list', { params, allowBizError: true })

export const addComment = (payload: { cid: number; content: string }) =>
  postForm<RespCommentAdded>('/comment/add', { body: { cid: payload.cid, content: payload.content }, allowBizError: true })

export const deleteComment = (payload: { tid: number }) =>
  postForm<PackBase>('/comment/delete', { body: { tid: payload.tid }, allowBizError: true })

export const fetchChartDonateList = (params: { cid: number }) =>
  getJson<RespChartDonateList>('/community/chart/donate', { params, allowBizError: true })

export const donateChart = (payload: { cid: number; gold: number }) =>
  postForm<PackBase>('/community/chart/donate', { body: { cid: payload.cid, gold: payload.gold }, allowBizError: true })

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
  getJson<RespWiki>('/community/wiki', { params, allowBizError: true, ...reqOpts })

export const searchWiki = (params: { keyword: string; from?: number; limit?: number }) =>
  getJson<RespWikiSearch>('/community/wiki/search', { params, allowBizError: true })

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
) =>
  getJson<RespWikiTemplate>('/web/wiki/template', { params, allowBizError: true, ...reqOpts })

export type WikiTemplateQuery = { name: string } & Record<string, string | number | undefined>

export type RespWikiTemplateBatch = {
  code: number
  message?: string
  items: RespWikiTemplate[]
}

/**
 * 一次拿整页多个动态模板的数据，items 与入参同序。
 * 后端按 []map[string]string 解析，所以值统一转成字符串并去掉 undefined/空值。
 * 用 GET + JSON 放在 query 里，避免 application/json 触发跨域预检。
 */
export const fetchWikiTemplateBatch = (
  templates: WikiTemplateQuery[],
  reqOpts?: RequestControls,
) =>
  getJson<RespWikiTemplateBatch>('/web/wiki/template/batch', {
    params: {
      templates: JSON.stringify(templates.map((t) => Object.fromEntries(
        Object.entries(t)
          .filter(([, value]) => value !== undefined && value !== '')
          .map(([key, value]) => [key, String(value)]),
      ))),
    },
    allowBizError: true,
    ...reqOpts,
  })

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
    allowBizError: true,
    params: { uid: payload.uid },
    body: { pid: payload.pid },
  })

export const searchPlayer = (params: { keyword: string; from?: number; limit?: number; ver?: number; bver?: number }) =>
  getJson<RespPlayerSearch>('/player/search', { params, allowBizError: true })

export const login = (payload: { name: string; psw: string; ver?: number; h?: string; bver?: number }) =>
  postForm<RespLogin>('/account/login/wt', {
    auth: false,
    allowBizError: true,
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
    allowBizError: true,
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

export type DanSource = {
  client: string
  platform?: 'pc' | 'mobile'
  judge: 'A' | 'B' | 'C' | 'D' | 'E'
  // V61 核验字段：原始判定、归一化判定、成绩 ID 与时间戳（Unix 秒）。
  rawJudge?: 'A' | 'B' | 'C' | 'D' | 'E'
  normalizedJudge?: 'A' | 'B' | 'C' | 'D' | 'E'
  scoreId?: number
  timestamp?: number
  legacy437Overwritten?: boolean
}
export type DanPlay = DanSource & {
  mods?: string[]
  acc: number
  date: string
  stats?: [number, number, number, number, number, number]
}
export type DanResult = {
  verifiedSource?: DanSource
  failReason?: string
  requiredJudge?: 'A' | 'B' | 'C' | 'D' | 'E'
  status: 'PASS' | 'Choke' | 'FAIL' | 'NONE'
  line: number
  play?: DanPlay
}
export type DanRecord = Omit<DanResult, 'status'> & {
  status: DanResult['status'] | 'GOKOU_ONLY'
  reason?: string
  lastAttempt?: DanResult
  best?: DanPlay
  singles?: (DanResult & { skill: string; cid: number; title: string; first?: DanResult })[]
}
export type DanRating = {
  score: string
  max: number
  axes: { name: string; value: number; label: string; cid: number }[]
}
export type DanSet = {
  leaderboardOpen?: boolean
  series?: 'v3' | 'v4' | '6k' | 'ring' | 'catch'
  name?: string
  mode: number
  keyCount?: number
  version: string
  courses: {
    cid: number
    label: string
    mark?: string
    group?: string
    standard: DanRecord
    gokou?: DanRecord
  }[]
  rating?: { lifetime?: DanRating; year?: DanRating; gokou?: { lifetime?: DanRating; year?: DanRating } }
}

export const fetchPlayerDan = (touid: number) =>
  getJson<PackBase & { data?: { uid: number; sets: DanSet[] } }>('/player/dan', { params: { touid } })
