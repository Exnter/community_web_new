import {
  fetchWikiTemplateBatch, getSession,
  type RespWikiTemplate, type WikiTemplateQuery,
} from '../network/api'

export type WikiTemplateParams = WikiTemplateQuery

/**
 * wiki 动态模板数据的共享缓存 + 合批调度。
 *
 * 老站的模板由服务端渲染；v3 是「前端解析正文 -> 每个 {{ }} 块发一次 /web/wiki/template
 * -> 前端拼 HTML」，一个页面天然产生 N 次请求（每次都要一次 token 验签），并在毫秒级
 * 窗口并发打出，正好撞 ESA 这类短窗口频次规则。这里把整页的模板请求收成一次批量 GET：
 * - uid + name + 稳定排序后的 params 作为 key，同页相同模板只取一次；
 * - 同一 microtask 内到达的请求合批，一次 fetchWikiTemplateBatch 按 idx 分发；
 * - in-flight 合并，多个渲染器请求同一模板时共用一个 Promise；
 * - 短 TTL 缓存覆盖语言切换与 SPA 路由来回；
 * - 按条数与 query 长度分片，串行发送，避免 URI 过长与突发尖峰。
 */
const CACHE_TTL_MS = 30_000
const MAX_CACHE_ENTRIES = 300
const MAX_BATCH_ITEMS = 16
const MAX_BATCH_JSON_LEN = 1800

type CacheEntry = { value: RespWikiTemplate; at: number }
type Waiter = { resolve: (value: RespWikiTemplate) => void; reject: (err: unknown) => void }
type Pending = { key: string; params: WikiTemplateParams; waiters: Waiter[] }

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<RespWikiTemplate>>()
let pending: Pending[] = []
let flushScheduled = false

/** getSession 读 localStorage，在 SSR / 冒烟环境里可能不可用。 */
const currentUid = (): number => {
  try {
    return getSession()?.uid ?? 1
  } catch {
    return 1
  }
}

const stableKey = (params: WikiTemplateParams, uid: number): string => {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .sort()
  return `${uid}|${parts.join('&')}`
}

const cacheSet = (key: string, value: RespWikiTemplate): void => {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { value, at: Date.now() })
}

const sendSlice = async (slice: Pending[]): Promise<void> => {
  try {
    const resp = await fetchWikiTemplateBatch(slice.map((entry) => entry.params))
    const items = resp?.items
    if (!Array.isArray(items) || items.length !== slice.length) {
      throw new Error(`wiki template batch size mismatch: ${items?.length ?? 'none'} / ${slice.length}`)
    }
    slice.forEach((entry, i) => {
      cacheSet(entry.key, items[i])
      entry.waiters.forEach((w) => w.resolve(items[i]))
      inflight.delete(entry.key)
    })
  } catch (err) {
    slice.forEach((entry) => {
      entry.waiters.forEach((w) => w.reject(err))
      inflight.delete(entry.key)
    })
  }
}

const flushBatch = (): void => {
  flushScheduled = false
  const batch = pending
  pending = []
  if (!batch.length) return
  void (async () => {
    let slice: Pending[] = []
    let estimated = 0
    for (const entry of batch) {
      // 保守估算原始 JSON 长度：URLSearchParams 编码后还要膨胀，留足余量。
      const size = JSON.stringify(entry.params).length + 64
      if (slice.length && (slice.length >= MAX_BATCH_ITEMS || estimated + size > MAX_BATCH_JSON_LEN)) {
        await sendSlice(slice)
        slice = []
        estimated = 0
      }
      slice.push(entry)
      estimated += size
    }
    if (slice.length) await sendSlice(slice)
  })()
}

const scheduleFlush = (): void => {
  if (flushScheduled) return
  flushScheduled = true
  queueMicrotask(flushBatch)
}

export const loadWikiTemplate = (params: WikiTemplateParams): Promise<RespWikiTemplate> => {
  const key = stableKey(params, currentUid())
  const hit = cache.get(key)
  if (hit) {
    if (Date.now() - hit.at < CACHE_TTL_MS) return Promise.resolve(hit.value)
    cache.delete(key)
  }

  const existing = inflight.get(key)
  if (existing) return existing

  let resolveTask!: (value: RespWikiTemplate) => void
  let rejectTask!: (err: unknown) => void
  const task = new Promise<RespWikiTemplate>((resolve, reject) => {
    resolveTask = resolve
    rejectTask = reject
  })
  inflight.set(key, task)
  const waiter: Waiter = { resolve: resolveTask, reject: rejectTask }
  const queued = pending.find((entry) => entry.key === key)
  if (queued) queued.waiters.push(waiter)
  else pending.push({ key, params, waiters: [waiter] })
  scheduleFlush()
  return task
}

/** 供测试与将来账号切换时清空。 */
export const resetWikiTemplateCache = (): void => {
  cache.clear()
  inflight.clear()
  const leftover = pending
  pending = []
  leftover.forEach((entry) => entry.waiters.forEach((w) => w.reject(new Error('wiki template cache reset'))))
}
