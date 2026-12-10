import { sanitizeExternalUrl, sanitizeVideoEmbedUrl } from './security'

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
  tocLabel: string
  templateLabel: string
  templateLoading: string
}

type WikiHeading = {
  id: string
  level: number
  text: string
}

export const MAX_WIKI_TEMPLATES = 20
const MAX_INLINE_REPLACES = 64
const MAX_WIKI_LINES = 6000

const TOKEN_START = '\uE000'
const TOKEN_END = '\uE001'
const TOKEN_STRIP_RE = /[\uE000\uE001]/g
const TOKEN_RESTORE_RE = /\uE000T(\d+)\uE001/g

const FORBIDDEN_PARAM_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'key'])

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,32}$/
const BILI_ID_RE = /^(?:BV[A-Za-z0-9]{10}|av\d{1,12}|\d{1,12})$/i
const NUMERIC_ID_RE = /^\d{1,16}$/

export const bindHiddenToggles = (container: HTMLElement | null) => {
  if (!container) return () => {}
  const handleClick = (event: Event) => {
    const target = event.target as HTMLElement | null
    const tocTrigger = target?.closest?.('.wiki-toc-title')
    if (tocTrigger && container.contains(tocTrigger)) {
      const toc = tocTrigger.closest('.wiki-toc')
      if (toc) {
        const collapsed = toc.classList.toggle('collapsed')
        tocTrigger.setAttribute('aria-expanded', String(!collapsed))
      }
      return
    }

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

const escapeHtml = (input: string) =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')

const unescapeAmp = (input: string) => input.replaceAll('&amp;', '&')

const clamp = (value: number, max = 700, min = 0) =>
  Number.isFinite(value) ? Math.min(Math.max(value, min), max) : min

/**
 * Safely replace up to MAX_INLINE_REPLACES matches using a callback (immune to `$&`, ``$` ``, `$'` expansion).
 */
const replaceBounded = (
  input: string,
  regex: RegExp,
  builder: (match: RegExpMatchArray) => string
): string => {
  let out = input
  let count = 0
  let match = out.match(regex)
  while (match && count < MAX_INLINE_REPLACES) {
    const replacement = builder(match)
    const next = out.replace(regex, () => replacement)
    if (next === out) break
    out = next
    count += 1
    match = out.match(regex)
  }
  return out
}

const parseInnerMark = (rawLine: string, { newLine = false, autoFloat = true } = {}) => {
  // Strip private-use token delimiters so user text can never forge a protected HTML placeholder
  let line = escapeHtml(rawLine.replace(TOKEN_STRIP_RE, ''))
  const tokens: string[] = []
  const stash = (html: string) => {
    const id = tokens.length
    tokens.push(html)
    return `${TOKEN_START}T${id}${TOKEN_END}`
  }

  // 1. [img:url@align@width]
  const imageRegex = /\[img:([^@\s\]]+)(@(left|right|center|\d{1,4}))?(@(\d{1,4}))?\]/i
  line = replaceBounded(line, imageRegex, (imageMatch) => {
    const safeUrl = sanitizeExternalUrl(unescapeAmp(imageMatch[1]), { allowProtocolRelative: true })
    if (!safeUrl) return ''
    let align = (imageMatch[3] ?? '').toLowerCase()
    let size = imageMatch[5]
    if (align && /^\d+$/.test(align)) {
      size = align
      align = 'right'
    }
    const hasExplicitSize = Boolean(size)
    const width = hasExplicitSize ? clamp(Number(size), 700, 16) : 240
    const sizeAttr = hasExplicitSize ? ` data-sized="1" style="width:${width}px"` : ''
    const sizeClass = hasExplicitSize ? '' : 'wiki-img-auto'
    const buildClassAttr = (base?: string) => {
      const cls = [base, sizeClass].filter(Boolean).join(' ')
      return cls ? ` class="${cls}"` : ''
    }
    const escapedUrl = escapeHtml(safeUrl)
    const imgAttrs = `src="${escapedUrl}" loading="lazy" referrerpolicy="no-referrer"`
    let replacement = ''
    if (autoFloat) {
      if (align === 'center') {
        replacement = `<div style="text-align:center"><img${buildClassAttr('nobd')} ${imgAttrs}${sizeAttr}/></div>`
      } else if (align) {
        replacement = `<img ${imgAttrs}${buildClassAttr(align)}${sizeAttr}/>`
      } else {
        replacement = `<img ${imgAttrs}${buildClassAttr()}${sizeAttr}/>`
      }
    } else {
      replacement = `<img ${imgAttrs}${buildClassAttr()}${sizeAttr}/>`
    }
    return stash(replacement)
  })

  // 2. [video:url@align@w@h] — restricted strictly to trusted HTTPS embed origins + sandboxed iframe
  const videoRegex = /\[video:([^@\s\]]+)(@(left|right|center|\d{1,3}))?(@(\d{1,3}))?(@(\d{1,3}))?\]/i
  line = replaceBounded(line, videoRegex, (videoMatch) => {
    const safeEmbed = sanitizeVideoEmbedUrl(unescapeAmp(videoMatch[1]))
    if (!safeEmbed) {
      const fallbackLink = sanitizeExternalUrl(unescapeAmp(videoMatch[1]))
      if (!fallbackLink) return ''
      const esc = escapeHtml(fallbackLink)
      return stash(`<a href="${esc}" target="_blank" rel="noopener noreferrer">${esc}</a>`)
    }
    let align = (videoMatch[3] ?? '').toLowerCase()
    let width = videoMatch[5]
    let height = videoMatch[7]
    if (align && /^\d+$/.test(align)) {
      height = width
      width = align
      align = ''
    }
    const w = clamp(width ? Number(width) : 400, 720, 120)
    const h = clamp(height ? Number(height) : 320, 480, 90)
    const body = `<iframe src="${escapeHtml(safeEmbed)}" width="${w}" height="${h}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen frameborder="0"></iframe>`
    if (autoFloat) {
      if (align === 'center') return stash(`<div style="text-align:center">${body}</div>`)
      if (align) return stash(`<div class="${align}">${body}</div>`)
    }
    return stash(body)
  })

  // 3. [youtube:id], [bili:bvid], legacy [xiami:id], [soundcloud:id] (non-greedy, strictly validated IDs)
  const exLinkRegex = /\[(xiami|soundcloud|youtube|bili):([^\]]+)\]/i
  line = replaceBounded(line, exLinkRegex, (exLinkMatch) => {
    const type = exLinkMatch[1].toLowerCase()
    const rawCode = unescapeAmp(exLinkMatch[2]).trim()
    if (type === 'youtube') {
      if (!YOUTUBE_ID_RE.test(rawCode)) return ''
      const src = `https://www.youtube.com/embed/${encodeURIComponent(rawCode)}`
      return stash(
        `<iframe width="560" height="315" src="${src}" frameborder="0" allowfullscreen loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`
      )
    }
    if (type === 'bili') {
      if (!BILI_ID_RE.test(rawCode)) return ''
      const isBv = /^BV/i.test(rawCode)
      const cleanId = rawCode.replace(/^av/i, '')
      const query = isBv
        ? `bvid=${encodeURIComponent(rawCode)}`
        : `aid=${encodeURIComponent(cleanId)}`
      const src = `https://player.bilibili.com/player.html?${query}&page=1&high_quality=1`
      return stash(
        `<iframe src="${escapeHtml(src)}" width="720" height="405" frameborder="0" allowfullscreen loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`
      )
    }
    if (type === 'soundcloud' && NUMERIC_ID_RE.test(rawCode)) {
      const href = `https://soundcloud.com/tracks/${encodeURIComponent(rawCode)}`
      return stash(`<a href="${href}" target="_blank" rel="noopener noreferrer">SoundCloud #${escapeHtml(rawCode)}</a>`)
    }
    // Flash SWF embeds (xiami/legacy soundcloud) are deprecated & unsafe — render inert text only
    return escapeHtml(`[${type}]`)
  })

  // 4. [https://example.com label]
  const linkRegex = /\[((?:https?):\/\/[^\s\]]+)\s+([^\]]+)\]/i
  line = replaceBounded(line, linkRegex, (linkMatch) => {
    const safeHref = sanitizeExternalUrl(unescapeAmp(linkMatch[1]))
    if (!safeHref) return linkMatch[2] || ''
    const label = linkMatch[2] || escapeHtml(safeHref)
    return stash(
      `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    )
  })

  // 5. [#1234 label] -> internal Wiki page link
  const innerIdRegex = /\[#(\d{1,12})\s+([^\]]+)\]/i
  line = replaceBounded(line, innerIdRegex, (innerIdMatch) => {
    const target = innerIdMatch[1]
    const label = innerIdMatch[2] || target
    return stash(`<a href="/wiki/${target}">${label}</a>`)
  })

  // 6. [#keyword] -> internal Wiki search link (aligned with Clarity /search route)
  const innerLinkRegex = /\[#([^\s:\]]+)\]/i
  line = replaceBounded(line, innerLinkRegex, (innerLinkMatch) => {
    const keyword = innerLinkMatch[1]
    const rawKeyword = unescapeAmp(keyword)
    const link = `/search?type=wiki&keyword=${encodeURIComponent(rawKeyword)}`
    return stash(`<a href="${escapeHtml(link)}">${keyword}</a>`)
  })

  // 7. [:NN] emoji sprites
  const emojiRegex = /\[:(\d{2})\]/i
  line = replaceBounded(line, emojiRegex, (emojiMatch) => {
    const num = Number(emojiMatch[1])
    if (Number.isInteger(num) && num >= 0 && num < 100) {
      return stash(`<em class="g_emo i${num}"></em>`)
    }
    return ''
  })

  // 8. Pure text inline formatting (safe because all HTML tags/URLs are stashed in placeholders!)
  const styleRegex = /\[#([a-f0-9]{6}):([^\]]+)\]/i
  line = replaceBounded(line, styleRegex, (styleMatch) => {
    const color = styleMatch[1]
    const text = styleMatch[2]
    return `<span style="color:#${color};">${text}</span>`
  })

  const boldRegex = /\*\*\s*([^*]+?)\s*\*\*/g
  line = line.replace(boldRegex, '<b>$1</b>')

  const italicRegex = /\/\/\s*([^/]+?)\s*\/\//g
  line = line.replace(italicRegex, '<i>$1</i>')

  const underlineRegex = /__\s*([^_]+?)\s*__/g
  const strikeRegex = /--\s*([^-]+?)\s*--/g
  line = line.replace(underlineRegex, '<u>$1</u>')
  line = line.replace(strikeRegex, '<s>$1</s>')

  // Restore protected HTML tokens (single pass, no `$` expansion)
  line = line.replace(TOKEN_RESTORE_RE, (_, idxStr: string) => tokens[Number(idxStr)] ?? '')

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
      const clampedW = clamp(Number(width), 1200, 1)
      style += `width:${clampedW}px;`
      item = item.replace(tableStyleRegex.width, '')
    }

    const height = item.match(tableStyleRegex.height)?.[1]
    if (height) {
      const clampedH = clamp(Number(height), 800, 1)
      style += `height:${clampedH}px;`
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
      extra.push(`colspan="${Math.min(span + 1, 20)}"`)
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
    row.push(`<${tag} colspan="${Math.min(span - 1, 20)}"></${tag}>`)
  }

  return row.length ? `<tr>${row.join('')}</tr>` : ''
}

const parseTemplateBlock = (lines: string[]): WikiTemplate | null => {
  const params = Object.create(null) as Record<string, string>
  let name = ''
  lines.forEach((line) => {
    const idx = line.indexOf(':')
    if (idx === -1) return
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim()
    if (!key) return
    if (key === 'name') {
      name = val
      return
    }
    if (FORBIDDEN_PARAM_KEYS.has(key)) return
    params[key] = val
  })
  if (!name || !/^_?[A-Za-z0-9_-]{1,40}$/.test(name)) return null
  return { name, params: { ...params } }
}

const buildTemplatePlaceholder = (tmpl: WikiTemplate, idx: number, options: WikiRenderOptions) => {
  return `<div class="wiki-template-placeholder" data-template="${escapeHtml(tmpl.name)}" data-template-idx="${idx}"><p class="wiki-template-name">${escapeHtml(options.templateLabel)} ${escapeHtml(tmpl.name)}</p><p class="wiki-template-todo">${escapeHtml(options.templateLoading)}</p></div>`
}

const buildToc = (headings: WikiHeading[], options: WikiRenderOptions) => {
  const counters = [0, 0, 0, 0]
  const items = headings
    .map(({ id, level, text }) => {
      const normalizedLevel = Math.min(Math.max(level, 1), 4)
      for (let i = 0; i < normalizedLevel - 1; i += 1) {
        if (counters[i] === 0) counters[i] = 1
      }
      counters[normalizedLevel - 1] += 1
      for (let i = normalizedLevel; i < counters.length; i += 1) {
        counters[i] = 0
      }
      const index = counters.slice(0, normalizedLevel).join('.')
      return `<li class="wiki-toc-item level-${normalizedLevel}"><a href="#${id}"><span class="wiki-toc-index">${index}</span><span class="wiki-toc-text">${escapeHtml(text)}</span></a></li>`
    })
    .join('')
  return `<nav class="wiki-toc" aria-label="${escapeHtml(options.tocLabel)}"><button type="button" class="wiki-toc-title" aria-expanded="true">${escapeHtml(options.tocLabel)}</button><ol class="wiki-toc-list">${items}</ol></nav>`
}

export const renderWiki = (content: string, options: WikiRenderOptions): WikiRenderResult => {
  const lines = content.split(/\r?\n/).slice(0, MAX_WIKI_LINES)
  const output: string[] = []
  const templates: WikiTemplate[] = []
  const headings: WikiHeading[] = []
  let mode: BlockMode = BlockMode.None
  let inHidden = false
  let inTemplate = false
  let templateLines: string[] = []
  let tableMode: 'default' | 'right' | 'floatRight' = 'default'
  let headingIndex = 0

  const openMode = (next: BlockMode, line?: string) => {
    mode = next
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
    if (mode === BlockMode.List) {
      output.push('</ul>')
    } else if (mode === BlockMode.Table) {
      if (tableMode === 'right') {
        output.push("</tbody></table></div><span class='clear'></span>")
      } else {
        output.push('</tbody></table>')
      }
    } else if (mode === BlockMode.Block) {
      output.push('</blockquote>')
    }
    mode = BlockMode.None
  }

  const pushTemplate = (tmpl: WikiTemplate | null) => {
    if (!tmpl || templates.length >= MAX_WIKI_TEMPLATES) return
    const idx = templates.length
    templates.push(tmpl)
    output.push(buildTemplatePlaceholder(tmpl, idx, options))
  }

  lines.forEach((rawLine) => {
    const line = rawLine ?? ''
    if (line === '') {
      if (mode !== BlockMode.None) {
        closeMode()
      }
      return
    }

    if (mode === BlockMode.List && !line.startsWith('* ')) {
      closeMode()
    } else if (mode === BlockMode.Table && !line.startsWith('|')) {
      closeMode()
    }

    if (!inTemplate && mode === BlockMode.None && line.startsWith('"""')) {
      mode = BlockMode.Org
      return
    }
    if (!inTemplate && mode === BlockMode.None && line.startsWith('~~~')) {
      openMode(BlockMode.Block)
      return
    }
    if (!inTemplate && mode === BlockMode.None && line.startsWith('|-')) {
      openMode(BlockMode.Table, line)
      return
    }
    if (!inTemplate && line === '{{') {
      if (mode !== BlockMode.None) {
        closeMode()
      }
      inTemplate = true
      templateLines = []
      return
    }

    if (line === '#hidden') {
      if (!inHidden) {
        output.push(
          `<div class="hidden"><span class="hide-top">${escapeHtml(options.hiddenLabel)}</span><div class="hide-body">`
        )
        inHidden = true
      }
      return
    }
    if (line === '#end' && inHidden) {
      output.push('</div></div>')
      inHidden = false
      return
    }

    if (inTemplate) {
      if (line === '}}') {
        inTemplate = false
        pushTemplate(parseTemplateBlock(templateLines))
      } else {
        templateLines.push(line)
      }
      return
    }

    if (mode === BlockMode.None || mode === BlockMode.Block) {
      if (line === '~~~' && mode === BlockMode.Block) {
        closeMode()
        return
      }

      if (line.startsWith('=') && mode === BlockMode.None) {
        const prefix = line.match(/^(=*)/)?.[1] ?? ''
        const level = Math.min(prefix.length, 4)
        const text = line.replace(/^[=\s]+|[=\s]+$/g, '')
        headingIndex += 1
        const headingId = `wiki-heading-${headingIndex}`
        output.push(`<h${level} id="${headingId}">${escapeHtml(text)}</h${level}>`)
        if (text) {
          headings.push({ id: headingId, level, text })
        }
        return
      }

      if (line.startsWith('* ')) {
        openMode(BlockMode.List)
        output.push(parseList(line))
        return
      }

      if (mode === BlockMode.None && line === '"""') {
        mode = BlockMode.Org
        return
      }

      output.push(parseInnerMark(line, { newLine: true }))
      return
    }

    if (mode === BlockMode.Org) {
      if (line === '"""') {
        mode = BlockMode.None
        return
      }
      output.push(`<p>${escapeHtml(line)}</p>`)
      return
    }

    if (mode === BlockMode.List) {
      output.push(parseList(line))
      return
    }

    if (mode === BlockMode.Table) {
      if (line.startsWith('|!')) {
        output.push(parseTableRow(line.slice(2), { head: true }))
      } else if (line.startsWith('|-')) {
        // ignore divider
      } else if (line.startsWith('|')) {
        output.push(parseTableRow(line.slice(1)))
      }
      return
    }
  })

  if (mode !== BlockMode.None) {
    closeMode()
  }
  if (inTemplate && templateLines.length) {
    pushTemplate(parseTemplateBlock(templateLines))
  }
  if (inHidden) {
    output.push('</div></div>')
  }
  if (headings.length > 3) {
    output.unshift(buildToc(headings, options))
  }

  return { html: output.join(''), templates }
}
