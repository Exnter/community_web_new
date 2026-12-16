export const FEEDBACK_TARGET_UID = 33
export const FEEDBACK_PAYLOAD_HEADER = '[FB1]'
export const MAX_FEEDBACK_FORM_BYTES = 320_000

/** 后端 /api/plugin/talk/save 单条正文的 UTF-8 上限，与 MaApi-go talkMaxContentBytes 对齐。 */
export const MAX_FEEDBACK_CONTENT_BYTES = 64 * 1024

const utf8ByteLength = (str: string): number =>
  typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(str).length
    : encodeURIComponent(str).length

export interface FeedbackPayloadData {
  /** Normalized same-origin path, e.g. "/chart/147464?tab=rank" */
  url: string
  /** Zero or more selected component/module tags */
  modules: string[]
  /** Required user feedback description */
  description: string
}

export type FeedbackPathValidation =
  | { ok: true; path: string }
  | { ok: false; reason: 'empty' | 'cross-origin' | 'invalid' | 'self' }

export type FeedbackSerializeResult =
  | { ok: true; content: string; encodedBytes: number }
  | { ok: false; reason: 'invalid-url' | 'empty-description' | 'too-large'; encodedBytes?: number }

const hasControlChars = (str: string): boolean => {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

const resolveOrigin = (currentOrigin?: string): string => {
  const raw = currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  if (!raw) return ''
  try {
    return new URL(raw).origin
  } catch {
    return raw
  }
}

export function buildFeedbackTopicKey(senderUid: number | string): string {
  return `user_${FEEDBACK_TARGET_UID}_${String(senderUid).trim()}`
}

export function buildFeedbackThreadHref(senderUid: number | string): string {
  return `/talk/user/${FEEDBACK_TARGET_UID}/${String(senderUid).trim()}`
}

export function normalizeFeedbackTargetPath(
  raw: string,
  currentOrigin?: string,
): FeedbackPathValidation {
  const rawStr = String(raw ?? '')
  const trimmed = rawStr.trim()
  if (!trimmed) return { ok: false, reason: 'empty' }
  if (hasControlChars(rawStr)) return { ok: false, reason: 'invalid' }

  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return { ok: false, reason: 'invalid' }
  }

  let normalizedPath = ''

  if (trimmed.startsWith('/')) {
    const pathPortion = trimmed.split(/[?#]/, 1)[0] ?? ''
    if (pathPortion.includes('\\')) return { ok: false, reason: 'invalid' }
    try {
      const probe = new URL(trimmed, 'https://malody.invalid')
      if (probe.origin !== 'https://malody.invalid') {
        return { ok: false, reason: 'invalid' }
      }
      normalizedPath = `${probe.pathname}${probe.search}${probe.hash}`
      if (
        probe.pathname.startsWith('//') ||
        normalizedPath.startsWith('//') ||
        probe.pathname.includes('\\')
      ) {
        return { ok: false, reason: 'invalid' }
      }
    } catch {
      return { ok: false, reason: 'invalid' }
    }
  } else {
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    } catch {
      return { ok: false, reason: 'invalid' }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'invalid' }
    }
    const resolvedOrigin = resolveOrigin(currentOrigin)
    if (!resolvedOrigin || parsed.origin !== resolvedOrigin) {
      return { ok: false, reason: 'cross-origin' }
    }
    normalizedPath = `${parsed.pathname}${parsed.search}${parsed.hash}`
    if (
      parsed.pathname.startsWith('//') ||
      normalizedPath.startsWith('//') ||
      parsed.pathname.includes('\\')
    ) {
      return { ok: false, reason: 'invalid' }
    }
  }

  const pathnameOnly = normalizedPath.split(/[?#]/, 1)[0] ?? ''
  const decodedPathname = decodePercentSafe(pathnameOnly)
    .replace(/\/+/g, '/')
    .toLowerCase()
  if (decodedPathname === '/feedback' || decodedPathname.startsWith('/feedback/')) {
    return { ok: false, reason: 'self' }
  }

  return { ok: true, path: normalizedPath }
}

const WIKI_INERT_ESCAPE_MAP: Record<string, string> = {
  '%': '%25',
  '\r': '%0D',
  '\n': '%0A',
  '<': '%3C',
  '>': '%3E',
  '&': '%26',
  '"': '%22',
  "'": '%27',
  '[': '%5B',
  ']': '%5D',
  ':': '%3A',
  '*': '%2A',
  _: '%5F',
  '-': '%2D',
  '/': '%2F',
}

const WIKI_INERT_FIELD_RE = /[%\r\n<>&"'\[\]:*_\-/]/g
const WIKI_INERT_MODULE_RE = /[%\r\n<>&"'\[\]:*_\-/,]/g

const encodeWikiInertField = (value: string): string =>
  value.replace(WIKI_INERT_FIELD_RE, (ch) => WIKI_INERT_ESCAPE_MAP[ch] ?? ch)

const encodeWikiInertModule = (value: string): string =>
  value.replace(WIKI_INERT_MODULE_RE, (ch) => (ch === ',' ? '%2C' : (WIKI_INERT_ESCAPE_MAP[ch] ?? ch)))

const decodePercentSafe = (value: string): string =>
  value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
    try {
      return decodeURIComponent(seq)
    } catch {
      return seq.replace(/%[0-9A-Fa-f]{2}/g, (tok) => {
        try {
          return decodeURIComponent(tok)
        } catch {
          return tok
        }
      })
    }
  })

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

const decodeHtmlEntitiesOnce = (input: string): string =>
  input
    .replace(/&#x([0-9a-f]+);/gi, (m, hex: string) => {
      const cp = parseInt(hex, 16)
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return m
      }
      return String.fromCodePoint(cp)
    })
    .replace(/&#(\d+);/g, (m, dec: string) => {
      const cp = parseInt(dec, 10)
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return m
      }
      return String.fromCodePoint(cp)
    })
    .replace(/&([a-z][a-z0-9]*);/gi, (m, name: string) => {
      const mapped = NAMED_HTML_ENTITIES[name.toLowerCase()]
      return mapped !== undefined ? mapped : m
    })

const HTML_RENDER_HINT_RE = /<\/?(?:p|div|br|li|h[1-6]|span|a|b|i|u|s|em|strong|blockquote)\b[^>]*>/i

const normalizeRawOrRenderedText = (rawOrRendered: string): string => {
  if (!HTML_RENDER_HINT_RE.test(rawOrRendered)) {
    return rawOrRendered
  }
  const withLineBreaks = rawOrRendered
    .replace(/<\/(?:p|div|li|h[1-6])>[ \t]*\r?\n?/gi, '\n')
    .replace(/<br\s*\/?>[ \t]*\r?\n?/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeHtmlEntitiesOnce(withLineBreaks)
}

export function serializeFeedbackPayload(input: FeedbackPayloadData): FeedbackSerializeResult {
  const pathCheck = normalizeFeedbackTargetPath(input.url)
  if (!pathCheck.ok) {
    return { ok: false, reason: 'invalid-url' }
  }

  const description = String(input.description ?? '')
  if (!description.trim()) {
    return { ok: false, reason: 'empty-description' }
  }

  const modules = Array.isArray(input.modules)
    ? input.modules.map((tag) => String(tag ?? '').trim()).filter(Boolean)
    : []

  const content = [
    FEEDBACK_PAYLOAD_HEADER,
    `U:${encodeWikiInertField(pathCheck.path)}`,
    `M:${modules.map(encodeWikiInertModule).join(',')}`,
    `D:${encodeWikiInertField(description)}`,
  ].join('\n')

  const encodedBytes = encodeURIComponent(content).length
  // 先用后端真实上限给出明确的「内容过长」提示，避免提交后才被 -4 拒绝。
  if (utf8ByteLength(content) > MAX_FEEDBACK_CONTENT_BYTES || encodedBytes > MAX_FEEDBACK_FORM_BYTES) {
    return { ok: false, reason: 'too-large', encodedBytes }
  }

  return { ok: true, content, encodedBytes }
}

export function parseFeedbackPayload(
  rawOrRendered: string | null | undefined,
): FeedbackPayloadData | null {
  if (rawOrRendered === null || rawOrRendered === undefined) return null
  const text = String(rawOrRendered)
  if (!text.trim()) return null

  const normalized = normalizeRawOrRenderedText(text)
  const lines = normalized.split(/\r?\n/)

  for (let i = 0; i + 3 < lines.length; i += 1) {
    if ((lines[i] ?? '').trim() !== FEEDBACK_PAYLOAD_HEADER) continue
    const uLine = lines[i + 1] ?? ''
    const mLine = lines[i + 2] ?? ''
    const dLine = lines[i + 3] ?? ''
    if (!uLine.startsWith('U:') || !mLine.startsWith('M:') || !dLine.startsWith('D:')) {
      continue
    }

    const decodedUrl = decodePercentSafe(uLine.slice(2))
    const pathCheck = normalizeFeedbackTargetPath(decodedUrl)
    if (!pathCheck.ok) continue

    const rawModules = mLine.slice(2)
    const modules = rawModules === ''
      ? []
      : rawModules
          .split(',')
          .map((token) => decodePercentSafe(token).trim())
          .filter(Boolean)

    const description = decodePercentSafe(dLine.slice(2))
    if (!description.trim()) continue

    return {
      url: pathCheck.path,
      modules,
      description,
    }
  }

  return null
}

export function isFeedbackPayload(rawOrRendered: string | null | undefined): boolean {
  return parseFeedbackPayload(rawOrRendered) !== null
}

export function formatFeedbackSnippet(parsed: FeedbackPayloadData, lang?: string): string {
  const lower = (lang ?? '').toLowerCase()
  const label = lower === 'ja'
    ? '[フィードバック]'
    : lower === 'zh-hant' || lower === 'tc' || lower === 'zh-tw' || lower === 'zh-hk'
      ? '[意見回饋]'
      : lower && !lower.startsWith('zh')
        ? '[Feedback]'
        : '[意见反馈]'

  const modPart = parsed.modules.length > 0
    ? ` (${parsed.modules.slice(0, 2).join(', ')}${parsed.modules.length > 2 ? ` +${parsed.modules.length - 2}` : ''})`
    : ''

  const oneLineDesc = parsed.description.replace(/\s+/g, ' ').trim()
  const prefix = `${label} ${parsed.url}${modPart}`
  if (!oneLineDesc) return prefix
  const combined = `${prefix} — ${oneLineDesc}`
  if (combined.length <= 120) return combined
  return `${combined.slice(0, 119).trimEnd()}…`
}
