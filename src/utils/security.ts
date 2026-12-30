/**
 * Centralized frontend security & input sanitization helpers.
 * Strictly client-side defenses: URL scheme allowlisting, DOMParser-based
 * HTML sanitization, positive safe integer ID parsing, upload validation,
 * and safe Web Storage access.
 */

const hasControlChars = (str: string): boolean => {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
const SAFE_MID_RE = /^[A-Za-z0-9_-]{1,64}$/
const POSITIVE_INT_STR_RE = /^\d+$/

export const EMPTY_COVER_PLACEHOLDER = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#F0F2F6"/><circle cx="80" cy="80" r="24" fill="none" stroke="#C5C9D2" stroke-width="5"/><circle cx="80" cy="80" r="6" fill="#9CA1AD"/></svg>'
)}`

/** Safe localStorage / sessionStorage helpers (never throw in private or quota-limited modes). */
export const safeStorageGet = (
  storage: Storage | undefined | null,
  key: string
): string | null => {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

export const safeStorageSet = (
  storage: Storage | undefined | null,
  key: string,
  value: string
): boolean => {
  if (!storage) return false
  try {
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export const safeStorageRemove = (
  storage: Storage | undefined | null,
  key: string
): boolean => {
  if (!storage) return false
  try {
    storage.removeItem(key)
    return true
  } catch {
    return false
  }
}

/** Parse a strictly positive safe integer ID (rejects <= 0, decimals, scientific notation, overflow). */
export const parsePositiveIntId = (raw?: string | number | null): number | undefined => {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : undefined
  }
  const trimmed = raw.trim()
  if (!trimmed || !POSITIVE_INT_STR_RE.test(trimmed)) return undefined
  const num = Number(trimmed)
  return Number.isSafeInteger(num) && num > 0 ? num : undefined
}

/**
 * Parse a user-entered target song identifier:
 * - Plain positive integer (`523`)
 * - Prefixed ID (`s523`, `S523`)
 * - Relative or absolute song URL (`/song/523`, `https://m.mugzone.net/song/523?foo=1`)
 */
export const parseTargetSongId = (raw?: string | null): number | undefined => {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const direct = parsePositiveIntId(trimmed)
  if (direct) return direct
  const prefixed = trimmed.match(/^s(\d+)$/i)
  if (prefixed) return parsePositiveIntId(prefixed[1])
  const urlMatch = trimmed.match(/\/song\/(\d+)(?:[/?#]|$)/i)
  if (urlMatch) return parsePositiveIntId(urlMatch[1])
  return undefined
}

/** Strictly validate room history match log IDs to prevent path traversal into sibling API endpoints. */
export const isSafeHistoryMid = (raw?: string | null): boolean => {
  if (!raw) return false
  return SAFE_MID_RE.test(raw.trim())
}

/** Strip ASCII control chars and verify a URL uses https: or http:. */
export const sanitizeExternalUrl = (
  raw?: string | null,
  options?: { allowProtocolRelative?: boolean }
): string | undefined => {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed || hasControlChars(trimmed)) return undefined
  let candidate = trimmed
  if (candidate.startsWith('//')) {
    if (!options?.allowProtocolRelative) return undefined
    candidate = `https:${candidate}`
  }
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined
    return parsed.href
  } catch {
    return undefined
  }
}

const TRUSTED_UPLOAD_HOST_SUFFIXES = ['.aliyuncs.com', '.upyun.com', '.mugzone.net']

export const isSafeUploadUrl = (raw?: string | null): boolean => {
  const safe = sanitizeExternalUrl(raw, { allowProtocolRelative: false })
  if (!safe) return false
  try {
    const parsed = new URL(safe)
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return TRUSTED_UPLOAD_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    )
  } catch {
    return false
  }
}

/**
 * Safely resolve a Malody notification/talk topic key (e.g. `user_33_44`, `chart_1234`)
 * into a strictly validated internal route path, rejecting traversal or protocol injection.
 */
export const resolveSafeTopicLink = (
  key: unknown,
  fallbackHref = '/talk/user/notify'
): { href: string; tagKey: string } => {
  const arr = String(key ?? '').trim().split('_')
  const kind = arr[0]?.toLowerCase()
  const id1 = parsePositiveIntId(arr[1])
  const id2 = parsePositiveIntId(arr[2])

  if (kind === 'user' && id1 && id2) {
    return { href: `/talk/user/${id1}/${id2}`, tagKey: 'bell.tag.user' }
  }
  if (kind === 'skin' && id1) {
    return { href: `/store/skin/detail/${id1}`, tagKey: 'bell.tag.skin' }
  }
  if (kind === 'chart' && id1) {
    return { href: `/chart/${id1}`, tagKey: 'bell.tag.chart' }
  }
  if (kind === 'song' && id1) {
    return { href: `/song/${id1}`, tagKey: 'bell.tag.page' }
  }
  if (kind === 'wiki' && id1) {
    return { href: `/wiki/${id1}`, tagKey: 'bell.tag.page' }
  }
  if (kind === 'topic' && id1) {
    return { href: `/talk/topic/${id1}`, tagKey: 'bell.tag.topic' }
  }
  return { href: fallbackHref, tagKey: 'bell.tag.topic' }
}

/**
 * Validate a link href for SPA `<Link>`, `navigate()`, or external `<a>`.
 * Rejects `javascript:`, `vbscript:`, `data:`, protocol-relative `//evil`, and `/\evil`.
 */
export const sanitizeHref = (
  raw?: string | null,
  options?: { allowExternal?: boolean; allowHash?: boolean; allowMailto?: boolean }
): { href: string; isExternal: boolean } | null => {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || hasControlChars(trimmed)) return null

  const allowExternal = options?.allowExternal ?? true
  const allowHash = options?.allowHash ?? true
  const allowMailto = options?.allowMailto ?? false

  if (trimmed.startsWith('#')) {
    return allowHash ? { href: trimmed, isExternal: false } : null
  }

  // Same-origin relative path: must begin with a single '/', never '//' or '/\'
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null
    const pathPortion = trimmed.split(/[?#]/, 1)[0]
    if (pathPortion.includes('\\')) return null
    try {
      const probe = new URL(trimmed, 'https://malody.invalid')
      if (probe.origin !== 'https://malody.invalid') return null
      if (probe.pathname.startsWith('//') || probe.pathname.includes('\\')) return null
      const normalized = `${probe.pathname}${probe.search}${probe.hash}`
      if (!normalized.startsWith('/') || normalized.startsWith('//')) return null
      return { href: normalized, isExternal: false }
    } catch {
      return null
    }
  }

  if (allowMailto && /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    return { href: trimmed, isExternal: true }
  }

  if (allowExternal) {
    const ext = sanitizeExternalUrl(trimmed, { allowProtocolRelative: false })
    if (ext) return { href: ext, isExternal: true }
  }

  return null
}

/**
 * Safely percent-decode and lowercase a URL pathname (collapsing repeated slashes)
 * so security & token-scrubbing checks match React Router's decoded, case-insensitive routing.
 */
export const normalizeDecodedPathname = (pathname: string): string => {
  if (!pathname) return '/'
  const decoded = pathname.replace(/(?:%[0-9a-f]{2})+/gi, (seq) => {
    try {
      return decodeURIComponent(seq)
    } catch {
      return seq
    }
  })
  return decoded.replace(/\/+/g, '/').toLowerCase()
}

const DISALLOWED_AUTH_NEXT_PREFIXES = [
  '/accounts/logout',
  '/accounts/password_reset',
  '/accounts/activate',
  '/accounts/confirm_email',
]

export const resolveSafeAuthNext = (rawNext: string | null, fallback = '/'): string => {
  const safe = sanitizeHref(rawNext, { allowExternal: false, allowHash: false })?.href
  if (!safe) return fallback
  try {
    const path = normalizeDecodedPathname(new URL(safe, 'https://malody.invalid').pathname)
    if (DISALLOWED_AUTH_NEXT_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
      return fallback
    }
  } catch {
    return fallback
  }
  return safe
}

/** Allowlist of trusted video/music embed origins & path prefixes for Wiki iframes. */
const TRUSTED_VIDEO_EMBEDS: Array<{ hosts: string[]; pathPrefix: string }> = [
  {
    hosts: ['youtube.com', 'www.youtube.com', 'www.youtube-nocookie.com'],
    pathPrefix: '/embed/',
  },
  {
    hosts: ['player.bilibili.com'],
    pathPrefix: '/player.html',
  },
  {
    hosts: ['player.vimeo.com'],
    pathPrefix: '/video/',
  },
  {
    hosts: ['w.soundcloud.com'],
    pathPrefix: '/player/',
  },
  {
    hosts: ['music.163.com'],
    pathPrefix: '/outchain/player',
  },
  {
    hosts: ['embed.nicovideo.jp'],
    pathPrefix: '/watch/',
  },
  {
    hosts: ['cni.mugzone.net', 'm.mugzone.net', 'mugzone.net'],
    pathPrefix: '/',
  },
]

export const sanitizeVideoEmbedUrl = (raw?: string | null): string | undefined => {
  const normalized = sanitizeExternalUrl(raw, { allowProtocolRelative: true })
  if (!normalized) return undefined
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:'
    }
    if (parsed.protocol !== 'https:') return undefined
    const host = parsed.hostname.toLowerCase()
    const matched = TRUSTED_VIDEO_EMBEDS.some(
      (rule) => rule.hosts.includes(host) && parsed.pathname.startsWith(rule.pathPrefix)
    )
    return matched ? parsed.href : undefined
  } catch {
    return undefined
  }
}

/** Upload image & package validation (MIME/extension + max byte cap). */
export const MAX_AVATAR_COVER_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_BANNER_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_SKIN_PACKAGE_BYTES = 100 * 1024 * 1024 // 100 MB

export const validateSkinPackage = (
  file: File,
  maxBytes: number = MAX_SKIN_PACKAGE_BYTES
): 'ok' | 'type' | 'size' => {
  if (!/\.(msz|msp)$/i.test(file.name)) return 'type'
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) {
    return 'size'
  }
  return 'ok'
}

export const validateUploadImage = (
  file: File,
  maxBytes: number = MAX_AVATAR_COVER_BYTES
): 'ok' | 'type' | 'size' => {
  const typeOk =
    file.type === 'image/png' ||
    file.type === 'image/jpeg' ||
    /\.(png|jpe?g)$/i.test(file.name)
  if (!typeOk) return 'type'
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) {
    return 'size'
  }
  return 'ok'
}

/** Decode standard or URL-safe Base64 upload policy JSON safely (UTF-8 aware). */
export const decodeUploadSaveKey = (policy?: string): string | undefined => {
  if (!policy) return undefined
  try {
    const normalized = policy.trim().replace(/-/g, '+').replace(/_/g, '/')
    const padLen = (4 - (normalized.length % 4)) % 4
    const padded = normalized + '='.repeat(padLen)
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    const text = new TextDecoder('utf-8').decode(bytes)
    const parsed = JSON.parse(text) as Record<string, unknown>
    return typeof parsed['save-key'] === 'string' && parsed['save-key'].trim()
      ? parsed['save-key']
      : undefined
  } catch {
    return undefined
  }
}

/**
 * DOMParser-based strict allowlist HTML sanitizer.
 * - Executes zero scripts and triggers zero resource loads while parsing.
 * - Drops dangerous tags (`script`, `style`, `object`, `embed`, `form`, `svg`, `math`, etc.).
 * - Strips all `on*` event attributes, `srcdoc`, DOM-clobbering `id`s, and dangerous CSS.
 * - Restricts `a[href]`, `img[src]`, and `iframe[src]` to validated safe schemes/hosts.
 */
const DROP_WITH_CONTENT_TAGS = new Set([
  'script',
  'style',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'meta',
  'link',
  'base',
  'svg',
  'math',
  'template',
  'noscript',
  'frame',
  'frameset',
  'title',
  'head',
])

const ALLOWED_HTML_TAGS = new Set([
  'p',
  'br',
  'hr',
  'div',
  'span',
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'ins',
  'sub',
  'sup',
  'mark',
  'small',
  'code',
  'pre',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'img',
  'iframe',
  'nav',
  'section',
  'article',
  'figure',
  'figcaption',
  'details',
  'summary',
  'button',
])

const ALLOWED_CSS_PROPS = new Set([
  'color',
  'background-color',
  'background',
  'text-align',
  'float',
  'clear',
  'width',
  'height',
  'min-width',
  'max-width',
  'inline-size',
  'min-inline-size',
  'max-inline-size',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'display',
  'flex',
  'flex-direction',
  'align-items',
  'justify-content',
  'gap',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'margin-block-start',
  'margin-block-end',
  'padding',
  'padding-inline-start',
  'border-radius',
  'opacity',
])

const DANGEROUS_CSS_RE = /url\s*\(|expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding|<!--|-->/i

const clampPxValue = (prop: string, val: string): string => {
  const m = /^(\d+(?:\.\d+)?)px$/i.exec(val)
  if (!m) return val
  const n = Number(m[1])
  if (!Number.isFinite(n)) return ''
  if (prop === 'width' || prop === 'min-width' || prop === 'max-width' || prop === 'inline-size' || prop === 'max-inline-size') {
    return `${Math.min(Math.max(Math.round(n), 0), 1200)}px`
  }
  if (prop === 'height') {
    return `${Math.min(Math.max(Math.round(n), 0), 800)}px`
  }
  if (prop === 'font-size') {
    return `${Math.min(Math.max(Math.round(n), 10), 36)}px`
  }
  return val
}

const sanitizeInlineStyle = (rawStyle: string): string => {
  if (!rawStyle || DANGEROUS_CSS_RE.test(rawStyle)) return ''
  const safeDecls: string[] = []
  const parts = rawStyle.split(';')
  for (const part of parts) {
    const idx = part.indexOf(':')
    if (idx <= 0) continue
    const prop = part.slice(0, idx).trim().toLowerCase()
    if (!ALLOWED_CSS_PROPS.has(prop)) continue
    let val = part.slice(idx + 1).trim()
    if (!val || DANGEROUS_CSS_RE.test(val) || /[{}<>\\]/.test(val)) continue
    if (prop === 'display' && !/^(?:block|inline|inline-block|flex|inline-flex|grid|none|table|table-cell)$/i.test(val)) {
      continue
    }
    if (prop === 'float' && !/^(?:left|right|none)$/i.test(val)) continue
    if (prop === 'clear' && !/^(?:left|right|both|none)$/i.test(val)) continue
    if (prop === 'text-align' && !/^(?:left|right|center|justify|start|end)$/i.test(val)) continue
    val = clampPxValue(prop, val)
    if (val) safeDecls.push(`${prop}:${val}`)
  }
  return safeDecls.join(';')
}

const sanitizeImgSrc = (raw?: string | null): string | undefined => {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed || hasControlChars(trimmed)) return undefined
  if (trimmed === EMPTY_COVER_PLACEHOLDER) return trimmed
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed
  }
  return sanitizeExternalUrl(trimmed, { allowProtocolRelative: true })
}

const escapeFallbackText = (input: string) =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')

const SAFE_DATA_ATTRS = new Set([
  'data-sized',
  'data-template',
  'data-template-idx',
  'data-fallback-uid',
  'data-eid',
  'data-choice',
])

const SAFE_ROLES = new Set(['note', 'region', 'list', 'listitem', 'navigation'])

const cloneCleanNode = (node: Node, outDoc: Document, depth: number): Node | null => {
  if (depth > 40) return null
  if (node.nodeType === 3) {
    return outDoc.createTextNode(node.nodeValue ?? '')
  }
  if (node.nodeType !== 1) return null

  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (DROP_WITH_CONTENT_TAGS.has(tag)) return null

  if (!ALLOWED_HTML_TAGS.has(tag)) {
    // Unwrap unrecognized non-dangerous markup (e.g. <font>, <center>) while keeping text/children
    const frag = outDoc.createDocumentFragment()
    el.childNodes.forEach((child) => {
      const cleanChild = cloneCleanNode(child, outDoc, depth + 1)
      if (cleanChild) frag.appendChild(cleanChild)
    })
    return frag
  }

  // Only permit inert <button type="button"> for Wiki TOC toggles
  if (tag === 'button') {
    const cls = el.getAttribute('class') ?? ''
    if (!/\bwiki-toc-title\b/.test(cls)) {
      const frag = outDoc.createDocumentFragment()
      el.childNodes.forEach((child) => {
        const cleanChild = cloneCleanNode(child, outDoc, depth + 1)
        if (cleanChild) frag.appendChild(cleanChild)
      })
      return frag
    }
  }

  // Validate <iframe> src strictly before emitting
  if (tag === 'iframe') {
    const safeEmbed = sanitizeVideoEmbedUrl(el.getAttribute('src'))
    if (!safeEmbed) return null
    const iframe = outDoc.createElement('iframe')
    iframe.setAttribute('src', safeEmbed)
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation')
    iframe.setAttribute('referrerpolicy', 'no-referrer')
    iframe.setAttribute('loading', 'lazy')
    iframe.setAttribute('frameborder', '0')
    iframe.setAttribute('allowfullscreen', '')
    const w = Number(el.getAttribute('width'))
    const h = Number(el.getAttribute('height'))
    iframe.setAttribute('width', String(Number.isFinite(w) && w > 0 ? Math.min(Math.round(w), 960) : 560))
    iframe.setAttribute('height', String(Number.isFinite(h) && h > 0 ? Math.min(Math.round(h), 640) : 315))
    return iframe
  }

  const cleanEl = outDoc.createElement(tag)

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase()
    const val = attr.value
    if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xmlns') {
      continue
    }

    if (name === 'class') {
      const safeClasses = val
        .split(/\s+/)
        .filter((c) => /^[a-zA-Z0-9_-]{1,48}$/.test(c))
        .join(' ')
      if (safeClasses) cleanEl.setAttribute('class', safeClasses)
      continue
    }

    if (name === 'id') {
      if (/^wiki-heading-\d{1,5}$/.test(val)) {
        cleanEl.setAttribute('id', val)
      }
      continue
    }

    if (name === 'title' || name === 'alt' || name === 'aria-label') {
      cleanEl.setAttribute(name, val.slice(0, 300))
      continue
    }

    if (name === 'aria-expanded' || name === 'aria-hidden') {
      if (val === 'true' || val === 'false') cleanEl.setAttribute(name, val)
      continue
    }

    if (name === 'role') {
      if (SAFE_ROLES.has(val.toLowerCase())) cleanEl.setAttribute('role', val.toLowerCase())
      continue
    }

    if (SAFE_DATA_ATTRS.has(name)) {
      if (/^[a-zA-Z0-9_-]{1,64}$/.test(val)) {
        cleanEl.setAttribute(name, val)
      }
      continue
    }

    if (name === 'style') {
      const safeStyle = sanitizeInlineStyle(val)
      if (safeStyle) cleanEl.setAttribute('style', safeStyle)
      continue
    }

    if (tag === 'a' && name === 'href') {
      const safe = sanitizeHref(val, { allowExternal: true, allowHash: true })
      if (safe) {
        cleanEl.setAttribute('href', safe.href)
        if (safe.isExternal) {
          cleanEl.setAttribute('target', '_blank')
          cleanEl.setAttribute('rel', 'noopener noreferrer')
        }
      }
      continue
    }

    if (tag === 'img' && name === 'src') {
      const safeSrc = sanitizeImgSrc(val)
      if (safeSrc) cleanEl.setAttribute('src', safeSrc)
      continue
    }

    if (tag === 'img' && (name === 'width' || name === 'height')) {
      const n = Number(val)
      if (Number.isFinite(n) && n > 0) {
        cleanEl.setAttribute(name, String(Math.min(Math.round(n), 1200)))
      }
      continue
    }

    if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
      const n = Number(val)
      if (Number.isInteger(n) && n >= 1 && n <= 20) {
        cleanEl.setAttribute(name, String(n))
      }
      continue
    }
  }

  if (tag === 'img') {
    if (!cleanEl.getAttribute('src')) return null
    cleanEl.setAttribute('referrerpolicy', 'no-referrer')
    cleanEl.setAttribute('loading', 'lazy')
  }

  if (tag === 'button') {
    cleanEl.setAttribute('type', 'button')
  }

  el.childNodes.forEach((child) => {
    const cleanChild = cloneCleanNode(child, outDoc, depth + 1)
    if (cleanChild) cleanEl.appendChild(cleanChild)
  })

  return cleanEl
}

export const sanitizeHtml = (rawHtml: string): string => {
  if (!rawHtml) return ''
  if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    return escapeFallbackText(rawHtml)
  }
  const parser = new DOMParser()
  const parsed = parser.parseFromString(rawHtml, 'text/html')
  const outDoc = document.implementation.createHTMLDocument('')
  const wrapper = outDoc.createElement('div')
  parsed.body.childNodes.forEach((node) => {
    const clean = cloneCleanNode(node, outDoc, 0)
    if (clean) wrapper.appendChild(clean)
  })
  return wrapper.innerHTML
}
