/* ------------------------------------------------------------------ *
 * wiki 多语言
 * 老站 lib.util.get_lang：URL ?lang > 域名前缀 > 浏览器语言；
 * 网页 wiki 页按这个语言取 "<key>_<idx>" 正文，正文为空且 URL 未显式
 * 指定 lang 时回退英文，并把下拉标签一并改回 English。
 * ------------------------------------------------------------------ */

export const WIKI_LANGS = ['en', 'sc', 'tc', 'jp', 'kr'] as const
export type WikiLang = (typeof WIKI_LANGS)[number]

/** 与 Go webHLangIdx / 老站 lang_to_idx 一致：plugin_wiki 的 key 后缀。 */
export const WIKI_LANG_INDEX: Record<WikiLang, number> = {
  en: 1, sc: 2, tc: 3, jp: 4, kr: 5,
}

export const isWikiLang = (value: string): value is WikiLang =>
  (WIKI_LANGS as readonly string[]).includes(value)

/** BCP-47 语言标签 / 站点 locale → wiki 语言代码；识别不了返回 null。 */
export const wikiLangFromLocale = (value?: string | null): WikiLang | null => {
  const raw = String(value ?? '').trim().toLowerCase().replace(/_/g, '-')
  if (!raw) return null
  if (isWikiLang(raw)) return raw
  if (raw.startsWith('zh')) {
    return /hant|cht|tw|hk|mo/.test(raw.slice(3)) ? 'tc' : 'sc'
  }
  if (raw.startsWith('ja')) return 'jp'
  if (raw.startsWith('ko')) return 'kr'
  if (raw.startsWith('en')) return 'en'
  return null
}

export type WikiLangPreference = { lang: WikiLang; explicit: boolean }

/**
 * 纯函数，方便回归验证。explicit 表示 URL 显式指定语言：
 * 老站此时即使该语言没有正文也不强制回退英文。
 */
export const detectWikiLang = (input: {
  search?: string
  hostname?: string
  stored?: string | null
  locales?: readonly (string | null | undefined)[]
} = {}): WikiLangPreference => {
  const urlLang = new URLSearchParams(input.search ?? '').get('lang')?.toLowerCase() ?? ''
  if (isWikiLang(urlLang)) return { lang: urlLang, explicit: true }
  const subdomain = String(input.hostname ?? '').split('.')[0]?.toLowerCase() ?? ''
  if (isWikiLang(subdomain)) return { lang: subdomain, explicit: false }
  const stored = wikiLangFromLocale(input.stored)
  if (stored) return { lang: stored, explicit: false }
  for (const locale of input.locales ?? []) {
    const detected = wikiLangFromLocale(locale)
    if (detected) return { lang: detected, explicit: false }
  }
  return { lang: 'en', explicit: false }
}

/**
 * 首屏自动选语言的结果。raw 已由 strict 接口确认是该语言自己的正文。
 * null 表示继续用页面已加载的英文正文（标签 English）；
 * URL 显式指定语言时即使没有译文也选中该语言、显示空白并露出「创建」入口，
 * 对齐老站「URL 指定 lang 不强制跳回英语」的口径，让用户能点编辑为该语言写文。
 */
export const resolveAutoWikiLang = (
  raw: string,
  lang: WikiLang,
  explicit: boolean,
): { lang: WikiLang; raw: string } | null => {
  if (raw.trim() !== '') return { lang, raw }
  return explicit ? { lang, raw: '' } : null
}

/** 编辑页定位非英文正文用的完整 plugin_wiki key；裸 key（user/skin）与英文返回空串。 */
export const wikiContentKey = (key: string, lang: WikiLang): string =>
  /^(wiki|song|chart)_\d+$/.test(key) && WIKI_LANG_INDEX[lang] > 1
    ? `${key}_${WIKI_LANG_INDEX[lang]}`
    : ''

/* ------------------------------------------------------------------ *
 * wiki 保存失败分类
 * /api/community/wiki 的 SaveWiki 会返回 -1000(未登录)、-4(禁言/内容限制)、
 * -5(无编辑权限)、-1(参数或落库失败)；HTTP 层还可能是 413/5xx/网络中断。
 * 之前前端把所有异常一律吞成「Failed to save」，用户无法判断原因。
 * ------------------------------------------------------------------ */

export type WikiSaveFailureReason =
  | 'not-login' | 'no-permission' | 'restricted' | 'too-large'
  | 'server' | 'network' | 'unknown'

export type WikiSaveFailure = {
  reason: WikiSaveFailureReason
  code: number | null
  status: number | null
}

const HTTP_STATUS_RE = /Request failed: (\d{3})/

export const classifyWikiSaveError = (error: unknown): WikiSaveFailure => {
  const e = (error ?? {}) as { name?: unknown; code?: unknown; message?: unknown }
  const isBiz = e?.name === 'BizError' && typeof e?.code === 'number'
  const code = isBiz ? e.code as number : null
  const message = typeof e?.message === 'string' ? e.message : ''
  // 只有普通 HTTP 错误才带 "Request failed: <status>"；BizError 的默认消息
  // 是 "Request failed: <负数 code>"，不能当成状态码解析。
  const status = !isBiz ? (HTTP_STATUS_RE.exec(message)?.[1] ?? null) : null
  const statusCode = status === null ? null : Number(status)

  if (code === -1000) return { reason: 'not-login', code, status: statusCode }
  if (code === -5) return { reason: 'no-permission', code, status: statusCode }
  if (code === -4) return { reason: 'restricted', code, status: statusCode }
  if (code === -1) return { reason: 'server', code, status: statusCode }
  if (isBiz) return { reason: 'unknown', code, status: statusCode }
  if (statusCode === 413) return { reason: 'too-large', code: null, status: statusCode }
  if (statusCode !== null) return { reason: 'server', code: null, status: statusCode }
  return { reason: 'network', code: null, status: null }
}

const BlockMode = {
  None: 0,
  List: 1,
  Table: 2,
  Org: 3,
  Block: 4,
  Template: 5,
} as const

type BlockMode = (typeof BlockMode)[keyof typeof BlockMode]

export type WikiTemplate = {
  name: string
  params: Record<string, string>
}

export type WikiRenderResult = {
  html: string
  templates: WikiTemplate[]
}

export type WikiRenderOptions = {
  hiddenLabel: string
  templateLabel: string
  templateLoading: string
  ignoreTemplates?: boolean
  literalTemplates?: boolean
}

export const DEFAULT_WIKI_OPTIONS: WikiRenderOptions = {
  hiddenLabel: 'Click to display',
  templateLabel: 'Template',
  templateLoading: 'Loading template...',
}

export const bindHiddenToggles = (container: HTMLElement | null) => {
  if (!container) return () => {}
  const handleClick = (event: Event) => {
    const target = event.target as HTMLElement | null
    const hiddenTrigger = target?.closest?.('.hide-top')
    if (!hiddenTrigger || !container.contains(hiddenTrigger)) return
    const wrapper = hiddenTrigger.closest('.hidden')
    wrapper?.classList.toggle('open')
  }
  container.addEventListener('click', handleClick)
  return () => {
    container.removeEventListener('click', handleClick)
  }
}

export const escapeHtml = (input: string) =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')


const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  colon: ':', sol: '/', tab: '\t', newline: '\n', lpar: '(', rpar: ')',
  semi: ';', num: '#', equals: '=', percnt: '%', quest: '?', comma: ',',
  period: '.', hyphen: '-', lowbar: '_', plus: '+', ast: '*', excl: '!',
}

const decodeHtmlEntities = (input: string): string => {
  let out = input
  for (let pass = 0; pass < 3; pass += 1) {
    const codePoint = (text: string, radix: number) => {
      const cp = parseInt(text, radix)
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    const next = out
      .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => codePoint(hex, 16))
      .replace(/&#(\d+);?/gi, (_m, dec: string) => codePoint(dec, 10))
      .replace(/&([a-z][a-z0-9]*);?/gi, (m, name: string) =>
        NAMED_ENTITIES[name.toLowerCase()] ?? m)
    if (next === out) break
    out = next
  }
  return out
}

const URL_IGNORABLE = /[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\u2060\ufeff]/g

export type UrlSchemeOptions = { allowMailto?: boolean }

export const sanitizeUrl = (raw: string, options: UrlSchemeOptions = {}): string => {
  const value = String(raw ?? '')
  if (!value) return '#'
  const decoded = decodeHtmlEntities(value).replace(URL_IGNORABLE, '')
  if (!decoded) return '#'
  if (decoded.startsWith('//') || decoded.startsWith('/\\')) return '#'
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(decoded)?.[1]?.toLowerCase()
  if (scheme) {
    const allowed = scheme === 'http' || scheme === 'https'
      || (options.allowMailto === true && scheme === 'mailto')
    if (!allowed) return '#'
  }
  return escapeHtml(decoded)
}

export const sanitizeCssUrl = (raw: string): string =>
  sanitizeUrl(raw).replace(/[()'"\\;\u0000-\u0020\u007f]/g, '')

export const safePathSegment = (raw: string): string =>
  decodeHtmlEntities(String(raw ?? '')).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128)

const URL_ATTR = /\b(href|src|poster|background|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

export const sanitizeRenderedHtml = (html: string): string =>
  String(html ?? '').replace(URL_ATTR, (_m, attr: string, dq?: string, sq?: string) =>
    `${attr}="${sanitizeUrl(dq ?? sq ?? '')}"`)

const LEGACY_ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'iframe', 'img', 'li', 'ol', 'p', 'pre', 's', 'span', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
])
const LEGACY_DROP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'object', 'embed', 'frame', 'frameset', 'svg', 'math'])
const LEGACY_ALLOWED_ATTRS = new Set([
  'align', 'alt', 'class', 'colspan', 'height', 'href', 'rowspan', 'src', 'style', 'target', 'title', 'width',
  'allowfullscreen', 'frameborder', 'scrolling',
])
const LEGACY_URL_ATTRS = new Set(['href', 'src'])
const LEGACY_IFRAME_SRC = /^(?:https?:)?\/\/(?:www\.youtube\.com\/embed\/|player\.bilibili\.com\/player\.html\?)/i
const LEGACY_UNSAFE_STYLE = /url\s*\(|expression\s*\(|@import|javascript:|behavior\s*:/i

const isSafeLegacyUrl = (value: string): boolean => {
  const trimmed = value.trim()
  return trimmed !== '' && (trimmed === '#' || sanitizeUrl(trimmed) !== '#')
}

const cleanLegacyNode = (node: Node, doc: Document): Node | null => {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (LEGACY_DROP_TAGS.has(tag)) return null

  const children = Array.from(el.childNodes)
    .map((child) => cleanLegacyNode(child, doc))
    .filter((child): child is Node => child !== null)

  if (!LEGACY_ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment()
    children.forEach((child) => frag.appendChild(child))
    return frag
  }
  if (tag === 'iframe' && !LEGACY_IFRAME_SRC.test(el.getAttribute('src') ?? '')) return null

  const out = doc.createElement(tag)
  Array.from(el.attributes).forEach(({ name, value }) => {
    const attr = name.toLowerCase()
    if (!LEGACY_ALLOWED_ATTRS.has(attr)) return
    if (LEGACY_URL_ATTRS.has(attr) && !isSafeLegacyUrl(value)) return
    if (attr === 'style' && LEGACY_UNSAFE_STYLE.test(decodeHtmlEntities(value))) return
    out.setAttribute(attr, value)
  })
  if (tag === 'a' && out.getAttribute('target') === '_blank') out.setAttribute('rel', 'noopener noreferrer')
  children.forEach((child) => out.appendChild(child))
  return out
}

export const looksLikeLegacyHtml = (text: string): boolean => /^\s*<[a-z][a-z0-9]*[\s>/]/i.test(String(text ?? ''))

export const sanitizeLegacyHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') return escapeHtml(String(html ?? ''))
  const parsed = new DOMParser().parseFromString(String(html ?? ''), 'text/html')
  const target = document.implementation.createHTMLDocument('')
  const wrapper = target.createElement('div')
  Array.from(parsed.body.childNodes).forEach((child) => {
    const cleaned = cleanLegacyNode(child, target)
    if (cleaned) wrapper.appendChild(cleaned)
  })
  return wrapper.innerHTML
}

const clamp = (value: number, max = 700, min = 0) => Math.min(Math.max(value, min), max)


export const renderChat = (raw: string): string => {
  let line = escapeHtml(String(raw ?? '').slice(0, 20_000))
  line = line.replace(/\[img:([^\s\]]+)\]/gi, (_m, url: string) =>
    `<img src="${sanitizeUrl(url)}" style="width:300px"/>`)
  line = line.replace(/\[((?:https?):\/\/[^\s\]]+)\s+([^\]]+)\]/gi, (_m, href: string, label: string) =>
    `<a href="${sanitizeUrl(href)}">${label}</a>`)
  line = line.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  line = line.replace(/http:\/\//g, '____http____').replace(/https:\/\//g, '____https____')
  line = line.replace(/\/\/([^/\n]+)\/\//g, '<i>$1</i>')
  line = line.replace(/____http____/g, 'http://').replace(/____https____/g, 'https://')
  line = line.replace(/__([^_\n]+)__/g, '<u>$1</u>')
  line = line.replace(/--([^-\n]+)--/g, '<s>$1</s>')
  return `<p>${line}</p>`
}

const replaceColorTags = (input: string): string => {
  let out = input
  let searchFrom = 0
  const openRe = /\[#([a-f0-9]{6}):/gi
  while (searchFrom < out.length) {
    openRe.lastIndex = searchFrom
    const m = openRe.exec(out)
    if (!m) break
    const start = m.index
    const color = m[1]
    const bodyStart = start + m[0].length
    let depth = 1
    let pos = bodyStart
    while (pos < out.length && depth > 0) {
      const ch = out[pos]
      if (ch === '[') depth += 1
      else if (ch === ']') depth -= 1
      pos += 1
    }
    if (depth !== 0) {
      searchFrom = bodyStart
      continue
    }
    const inner = replaceColorTags(out.slice(bodyStart, pos - 1))
    const replacement = `<span style="color:#${color};">${inner}</span>`
    out = out.slice(0, start) + replacement + out.slice(pos)
    searchFrom = start + replacement.length
  }
  return out
}

const hasUnclosedInlineMark = (text: string): boolean => {
  const openRe = /\[#[a-f0-9]{6}:/gi
  let m: RegExpExecArray | null
  while ((m = openRe.exec(text)) !== null) {
    let depth = 1
    let pos = m.index + m[0].length
    while (pos < text.length && depth > 0) {
      if (text[pos] === '[') depth += 1
      else if (text[pos] === ']') depth -= 1
      pos += 1
    }
    if (depth > 0) return true
  }
  const boldCount = text.match(/\*\*/g)?.length ?? 0
  return boldCount % 2 === 1
}

const isBlockLineStart = (line: string): boolean =>
  line.startsWith('=') ||
  line.startsWith('* ') ||
  line.startsWith('|-') ||
  line.startsWith('"""') ||
  line.startsWith('~~~') ||
  line === '{{' ||
  line === '}}' ||
  line === '#hidden' ||
  line === '#end'

const linkifyBareUrls = (html: string): string =>
  html
    .split(/(<[^>]+>)/g)
    .map((part, idx) => {
      if (idx % 2 === 1 || !part.includes('://')) return part
      return part.replace(/(https?:\/\/[^\s<>"'\]]+)/gi, (full) => {
        const clean = full.replace(/[.,;:!?)]+$/, '')
        const trail = full.slice(clean.length)
        const href = sanitizeUrl(clean)
        if (href === '#') return full
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${clean}</a>${trail}`
      })
    })
    .join('')

const parseInnerMark = (rawLine: string, { newLine = false, autoFloat = true } = {}) => {
  let line = escapeHtml(rawLine)

  const imageRegex = /\[img:([^@\s\]]+)(@(left|right|center|\d{1,4}))?(@(left|right|center|\d{1,4}))?\]/i
  let imageMatch = line.match(imageRegex)
  while (imageMatch) {
    const url = sanitizeUrl(imageMatch[1])
    let align = ''
    let size = ''
    for (const token of [imageMatch[3], imageMatch[5]]) {
      if (!token) continue
      if (/^\d+$/.test(token)) size = token
      else align = token.toLowerCase()
    }
    const width = clamp(size ? Number(size) : 240)
    let replacement = ''
    if (autoFloat) {
      if (align === 'center') {
        replacement = `<div style="text-align:center"><img class="nobd" src="${url}" style="width:${width}px"/></div>`
      } else if (align) {
        replacement = `<img src="${url}" class="${align}" style="width:${width}px"/>`
      } else {
        replacement = `<img src="${url}" style="width:${width}px"/>`
      }
    } else {
      replacement = `<img src="${url}" style="width:${width}px"/>`
    }
    line = line.replace(imageRegex, replacement)
    imageMatch = line.match(imageRegex)
  }

  const videoRegex = /\[video:([^@\s\]]+)(@(left|right|center))?(@(\d{1,4}))?(@(\d{1,4}))?\]/i
  let videoMatch = line.match(videoRegex)
  while (videoMatch) {
    const url = sanitizeUrl(videoMatch[1])
    let align = videoMatch[3] ?? ''
    let width = videoMatch[5]
    let height = videoMatch[7]
    if (align && /^\d+$/.test(align)) {
      height = width
      width = align
      align = ''
    }
    const w = clamp(width ? Number(width) : 400)
    const h = clamp(height ? Number(height) : 320)
    const body = `<iframe src="${url}" width="${w}" height="${h}" loading="lazy" allowfullscreen frameborder="0"></iframe>`
    if (autoFloat) {
      if (align === 'center') {
        line = line.replace(videoRegex, `<div style="text-align:center">${body}</div>`)
      } else if (align) {
        line = line.replace(videoRegex, `<div class="${align}">${body}</div>`)
      } else {
        line = line.replace(videoRegex, body)
      }
    } else {
      line = line.replace(videoRegex, body)
    }
    videoMatch = line.match(videoRegex)
  }

  const exLinkRegex = /\[(xiami|soundcloud|youtube|bili):([^\]]+)\]/i
  let exLinkMatch = line.match(exLinkRegex)
  while (exLinkMatch) {
    const type = exLinkMatch[1].toLowerCase()
    const code = safePathSegment(exLinkMatch[2])
    let replacement = ''
    if (type === 'youtube' && code) {
      replacement = `<iframe width="560" height="315" src="https://www.youtube.com/embed/${code}" frameborder="0" allowfullscreen loading="lazy"></iframe>`
    } else if (type === 'bili' && code) {
      replacement = `<iframe src="https://player.bilibili.com/player.html?bvid=${code}&page=1&high_quality=1" width="720" height="405" scrolling="no" frameborder="no" allowfullscreen="true"></iframe>`
    }
    line = line.replace(exLinkRegex, replacement)
    exLinkMatch = line.match(exLinkRegex)
  }

  const linkRegex = /\[((?:https?):\/\/[^\s\]]+)\s+([^\]]+)\]/i
  let linkMatch = line.match(linkRegex)
  while (linkMatch) {
    const href = sanitizeUrl(linkMatch[1])
    const label = linkMatch[2] || href
    const replacement = `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`
    line = line.replace(linkRegex, replacement)
    linkMatch = line.match(linkRegex)
  }

  const bareBracketLinkRegex = /\[((?:https?):\/\/[^\s\]]+)\]/i
  let bareBracketMatch = line.match(bareBracketLinkRegex)
  while (bareBracketMatch) {
    const href = sanitizeUrl(bareBracketMatch[1])
    const replacement = `<a href="${href}" target="_blank" rel="noopener noreferrer">${href}</a>`
    line = line.replace(bareBracketLinkRegex, replacement)
    bareBracketMatch = line.match(bareBracketLinkRegex)
  }

  line = replaceColorTags(line)

  const innerIdRegex = /\[#(\d+)\s+([^\]]+)\]/i
  let innerIdMatch = line.match(innerIdRegex)
  while (innerIdMatch) {
    const target = innerIdMatch[1]
    const label = innerIdMatch[2] || target
    line = line.replace(innerIdRegex, `<a href="/wiki/${target}">${label}</a>`)
    innerIdMatch = line.match(innerIdRegex)
  }

  const innerBareIdRegex = /\[#(\d+)\]/i
  let innerBareIdMatch = line.match(innerBareIdRegex)
  while (innerBareIdMatch) {
    const target = innerBareIdMatch[1]
    line = line.replace(innerBareIdRegex, `<a href="/wiki/${target}">#${target}</a>`)
    innerBareIdMatch = line.match(innerBareIdRegex)
  }

  const innerLinkRegex = /\[#([^\s\]]+)\]/i
  let innerLinkMatch = line.match(innerLinkRegex)
  while (innerLinkMatch) {
    const keyword = innerLinkMatch[1]
    const link = `/search?type=wiki&keyword=${encodeURIComponent(keyword)}`
    line = line.replace(innerLinkRegex, `<a href="${link}">${keyword}</a>`)
    innerLinkMatch = line.match(innerLinkRegex)
  }

  const emojiRegex = /\[:(\d{2})\]/i
  let emojiMatch = line.match(emojiRegex)
  while (emojiMatch) {
    const num = Number(emojiMatch[1])
    if (Number.isFinite(num) && num < 100) {
      line = line.replace(emojiRegex, `<em class="g_emo i${num}"></em>`)
    }
    emojiMatch = line.match(emojiRegex)
  }

  const boldRegex = /\*\*\s*([\s\S]+?)\s*\*\*/g
  line = line.replace(boldRegex, '<b>$1</b>')

  line = line.replace(/http:\/\//g, '____http____').replace(/https:\/\//g, '____https____')
  const italicRegex = /\/\/\s*([\s\S]+?)\s*\/\//g
  line = line.replace(italicRegex, '<i>$1</i>')
  line = line.replace(/____http____/g, 'http://').replace(/____https____/g, 'https://')

  const underlineRegex = /__\s*([\s\S]+?)\s*__/g
  const strikeRegex = /--\s*([\s\S]+?)\s*--/g
  line = line.replace(underlineRegex, '<u>$1</u>')
  line = line.replace(strikeRegex, '<s>$1</s>')

  line = linkifyBareUrls(line)
  if (line.includes('\n')) {
    line = line.replace(/\n/g, '<br/>')
  }

  return newLine ? `<p>${line}</p>` : line
}

const parseList = (line: string) => {
  const body = line.replace(/^\*\s+/, '')
  return `<li>${parseInnerMark(body)}</li>`
}

const tableStyleRegex = {
  width: /@width:(\d+)/i,
  height: /@height:(\d+)/i,
  color: /@bg:([a-f0-9]{6})/i,
  fontColor: /@font:([a-f0-9]{6})/i,
  fontSize: /@size:(\d+)/i,
}

const parseTableRow = (line: string, { head = false } = {}) => {
  const pieces = line.trimEnd().endsWith('|') ? line.trimEnd().split('|') : `${line}|`.split('|')
  if (head && pieces.length < 2) return ''

  const tag = head ? 'th' : 'td'
  const row: string[] = []
  let span = 0

  pieces.forEach((cell) => {
    if (!cell.length) {
      span += 1
      return
    }

    let item = cell
    let style = ''
    const width = item.match(tableStyleRegex.width)?.[1]
    if (width) {
      style += `width:${width}px;`
      item = item.replace(tableStyleRegex.width, '')
    }

    const height = item.match(tableStyleRegex.height)?.[1]
    if (height) {
      style += `height:${height}px;`
      item = item.replace(tableStyleRegex.height, '')
    }

    const bg = item.match(tableStyleRegex.color)?.[1]
    if (bg) {
      style += `background-color:#${bg};`
      item = item.replace(tableStyleRegex.color, '')
    }

    const fontColor = item.match(tableStyleRegex.fontColor)?.[1]
    if (fontColor) {
      style += `color:#${fontColor};`
      item = item.replace(tableStyleRegex.fontColor, '')
    }

    const fontSize = item.match(tableStyleRegex.fontSize)?.[1]
    if (fontSize) {
      let sizeVal = Number(fontSize)
      if (sizeVal < 10) sizeVal = 10
      if (sizeVal > 30) sizeVal = 20
      style += `font-size:${sizeVal}px;`
      item = item.replace(tableStyleRegex.fontSize, '')
    }

    let align: 'l' | 'c' | 'r' = 'l'
    if (item.startsWith(' ') && item.endsWith(' ')) {
      align = 'c'
    } else if (!item.startsWith(' ')) {
      align = 'l'
    } else if (!item.endsWith(' ')) {
      align = 'r'
    }
    if (head) align = 'c'

    const trimmed = item.trim()
    const extra: string[] = []
    if (span > 0) {
      extra.push(`colspan="${span + 1}"`)
      span = 0
    }
    if (align) extra.push(`class="${align}"`)
    if (style) extra.push(`style="${style}"`)

    const parsed = parseInnerMark(trimmed, { autoFloat: false }).replace(/@newline/g, '<br/>')
    const extraStr = extra.join(' ').trim()
    const attrs = extraStr ? ` ${extraStr}` : ''
    row.push(`<${tag}${attrs}>${parsed}</${tag}>`)
  })

  if (span > 1) {
    row.push(`<${tag} colspan="${span - 1}"></${tag}>`)
  }

  return row.length ? `<tr>${row.join('')}</tr>` : ''
}

const parseTemplateBlock = (lines: string[]): WikiTemplate | null => {
  const params: Record<string, string> = {}
  lines.forEach((line) => {
    const idx = line.indexOf(':')
    if (idx === -1) return
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim()
    if (key) params[key] = val
  })
  if (!params.name) return null
  const name = params.name
  delete params.name
  return { name, params }
}

const buildTemplatePlaceholder = (tmpl: WikiTemplate, idx: number, options: WikiRenderOptions) => {
  return `<div class="wiki-template-placeholder" data-template="${escapeHtml(tmpl.name)}" data-template-idx="${idx}"><p class="wiki-template-name">${options.templateLabel} ${escapeHtml(tmpl.name)}</p><p class="wiki-template-todo">${options.templateLoading}</p></div>`
}

export const renderWiki = (content: string, options: WikiRenderOptions): WikiRenderResult => {
  const lines = content.split(/\r?\n/)
  const output: string[] = []
  const templates: WikiTemplate[] = []
  const state: { mode: BlockMode } = { mode: BlockMode.None }
  let inHidden = false
  let inTemplate = false
  let templateLines: string[] = []
  let tableMode: 'default' | 'right' | 'floatRight' = 'default'

  const openMode = (next: BlockMode, line?: string) => {
    state.mode = next
    if (next === BlockMode.List) {
      output.push('<ul>')
    } else if (next === BlockMode.Table) {
      tableMode = 'default'
      if (line?.includes('fright')) {
        output.push("<table style='float:right'><tbody>")
        tableMode = 'floatRight'
      } else if (line?.includes('right')) {
        output.push("<div style='float:right'><table><tbody>")
        tableMode = 'right'
      } else if (line?.includes('center')) {
        output.push("<table class='c'><tbody>")
      } else {
        output.push('<table><tbody>')
      }
    } else if (next === BlockMode.Block) {
      output.push('<blockquote>')
    }
  }

  const closeMode = () => {
    if (state.mode === BlockMode.List) {
      output.push('</ul>')
    } else if (state.mode === BlockMode.Table) {
      if (tableMode === 'right') {
        output.push("</tbody></table></div><span class='clear'></span>")
      } else {
        output.push('</tbody></table>')
      }
    } else if (state.mode === BlockMode.Block) {
      output.push('</blockquote>')
    }
    state.mode = BlockMode.None
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (line === '') {
      if (state.mode !== BlockMode.None) {
        closeMode()
      }
      continue
    }

    if (state.mode === BlockMode.List && !line.startsWith('* ')) {
      closeMode()
    } else if (state.mode === BlockMode.Table && !line.startsWith('|')) {
      closeMode()
    }

    if (!inTemplate && state.mode === BlockMode.None && line.startsWith('"""')) {
      state.mode = BlockMode.Org
      continue
    }
    if (!inTemplate && state.mode === BlockMode.None && line.startsWith('~~~')) {
      openMode(BlockMode.Block)
      continue
    }
    if (!inTemplate && state.mode === BlockMode.None && line.startsWith('|-')) {
      openMode(BlockMode.Table, line)
      continue
    }
    if (!inTemplate && line === '{{') {
      if (state.mode !== BlockMode.None) {
        closeMode()
      }
      inTemplate = true
      templateLines = []
      if (options.literalTemplates) output.push(escapeHtml(line))
      continue
    }

    if (line === '#hidden') {
      if (!inHidden) {
        output.push(`<div class="hidden"><span class="hide-top">${options.hiddenLabel}</span><div class="hide-body"><div class="hide-body-inner">`)
        inHidden = true
      }
      continue
    }
    if (line === '#end' && inHidden) {
      output.push('</div></div></div>')
      inHidden = false
      continue
    }

    if (inTemplate) {
      if (options.literalTemplates) {
        output.push(escapeHtml(line))
        if (line === '}}') inTemplate = false
        continue
      }
      if (line === '}}') {
        inTemplate = false
        const tmpl = parseTemplateBlock(templateLines)
        if (tmpl) {
          if (!options.ignoreTemplates) templates.push(tmpl)
          if (!options.ignoreTemplates) {
            output.push(buildTemplatePlaceholder(tmpl, templates.length - 1, options))
          }
        }
      } else {
        templateLines.push(line)
      }
      continue
    }

    if (state.mode === BlockMode.None || state.mode === BlockMode.Block) {
      if (line === '~~~' && state.mode === BlockMode.Block) {
        closeMode()
        continue
      }

      if (line.startsWith('=') && state.mode === BlockMode.None) {
        const prefix = line.match(/^(=*)/)?.[1] ?? ''
        const level = Math.min(prefix.length, 4)
        const text = line.replace(/^[=\s]*|[=\s]*$/g, '')
        output.push(`<h${level}>${escapeHtml(text)}</h${level}>`)
        continue
      }

      if (line.startsWith('* ')) {
        openMode(BlockMode.List)
        output.push(parseList(line))
        continue
      }

      if (state.mode === BlockMode.None && line === '"""') {
        state.mode = BlockMode.Org
        continue
      }

      if (hasUnclosedInlineMark(line)) {
        const maxLookahead = Math.min(lines.length, i + 16)
        let mergedEnd = -1
        let candidate = line
        for (let j = i + 1; j < maxLookahead; j += 1) {
          const nextLine = lines[j] ?? ''
          if (nextLine !== '' && isBlockLineStart(nextLine)) break
          candidate += `\n${nextLine}`
          if (!hasUnclosedInlineMark(candidate)) {
            mergedEnd = j
            break
          }
        }
        if (mergedEnd !== -1) {
          output.push(parseInnerMark(candidate, { newLine: true }))
          i = mergedEnd
          continue
        }
      }

      output.push(parseInnerMark(line, { newLine: true }))
      continue
    }

    if (state.mode === BlockMode.Org) {
      if (line === '"""') {
        state.mode = BlockMode.None
        continue
      }
      output.push(`<p>${escapeHtml(line)}</p>`)
      continue
    }

    if (state.mode === BlockMode.List) {
      output.push(parseList(line))
      continue
    }

    if (state.mode === BlockMode.Table) {
      if (line.startsWith('|!')) {
        output.push(parseTableRow(line.slice(2), { head: true }))
      } else if (line.startsWith('|-')) {
      } else if (line.startsWith('|')) {
        output.push(parseTableRow(line.slice(1)))
      }
      continue
    }
  }

  if (state.mode !== BlockMode.None) {
    closeMode()
  }
  if (inTemplate && templateLines.length && !options.ignoreTemplates) {
    const tmpl = parseTemplateBlock(templateLines)
    if (tmpl) {
      const idx = templates.length
      templates.push(tmpl)
      output.push(buildTemplatePlaceholder(tmpl, idx, options))
    }
  }
  if (inHidden) {
    output.push('</div></div></div>')
  }

  return { html: output.join(''), templates }
}

export const wikiRenderOptions = (
  options: Partial<WikiRenderOptions> = {},
): WikiRenderOptions => ({ ...DEFAULT_WIKI_OPTIONS, ...options })

export const renderWikiText = (raw: string, options: Partial<WikiRenderOptions> = {}): string =>
  renderWiki(String(raw ?? ''), wikiRenderOptions(options)).html
