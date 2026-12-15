export interface ResolvedFeedbackTarget {
  element: Element
  /** Clean concise tag name, e.g. "site-header", "bm-card", "rank-row", "btn:submit" */
  tag: string
  /** Unique nth-of-type DOM path inside document.body for exact toggle/removal */
  instanceKey: string
}

const IGNORED_TAGS = new Set([
  'html',
  'body',
  'head',
  'script',
  'style',
  'link',
  'meta',
  'noscript',
  'template',
  'br',
  'hr',
  'wbr',
])

const IGNORED_SUBTREE_SELECTOR =
  'svg, [data-fb-overlay-root], [data-dev-panel], .sky-atmosphere, .ambient-geo-backdrop, .overlay-scrollbar, .toast-region'

const NON_WALKABLE_SUBTREE_SELECTOR =
  '[data-fb-overlay-root], [data-dev-panel], .sky-atmosphere, .ambient-geo-backdrop, .overlay-scrollbar, .toast-region'

const LANDMARK_TAGS = new Set([
  'header',
  'footer',
  'nav',
  'aside',
  'form',
  'article',
  'dialog',
  'table',
])

const INTERACTIVE_TAGS = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary', 'details'])

const INTERACTIVE_ROLES = new Set(['button', 'tab', 'menuitem', 'link', 'switch', 'checkbox'])
const LANDMARK_ROLES = new Set(['dialog', 'navigation', 'search', 'banner', 'contentinfo'])

const RECOGNIZED_COMPONENT_CLASSES = [
  'bm-charts-popover',
  'bm-pop-row',
  'bm-mobile-sheet',
  'bm-card',
  'song-chart-popover',
  'song-chart-mobile-panel',
  'song-chart-card',
  'dock-filter-popover',
  'dock-filter-menu',
  'dock-filter-trigger',
  'nav-flyout-panel',
  'nav-flyout-curtain',
  'clarity-dropdown',
  'mobile-nav-sheet',
  'mod-tooltip',
  'first5-popover',
  'grade-tooltip',
  'event-rank-drawer',
  'rank-row',
  'v3-msg-card',
  'v3-row-card',
  'v3-composer-sheet',
  'v3-list-sheet',
  'v3-table-sheet',
  'v3-auth-card',
  'v3-player-tile',
  'v3-store-card',
  'v3-daily-card',
  'v3-cate-pill',
  'v3-pager',
  'v3-toolbar',
  'v3-tool-btn',
  'sticky-filter-dock',
  'adv-drawer',
  'detail-hero',
  'hero-card',
  'subtabs-row',
  'subtab',
  'site-header',
  'site-search',
  'header-nav',
  'mobile-bottom-nav',
  'wiki-body',
  'comment-thread',
  'empty-state',
  'page-head',
  'section-block',
  'chip',
  'btn-ink',
  'btn-white',
  'btn-danger-soft',
  'btn-ghost',
  'dlg-body',
  'dlg-card',
  'filter-bar',
  'pill-tag',
  'avatar-img',
] as const

const RECOGNIZED_CLASS_SET = new Set<string>(RECOGNIZED_COMPONENT_CLASSES)

const LAYOUT_SHELL_CLASSES = new Set([
  'portal-main',
  'v3-clarity-page',
  'v3-clarity-layout',
  'v3-clarity-content',
])

const isTransientClass = (cls: string): boolean => {
  const lower = cls.toLowerCase()
  return (
    lower.startsWith('is-') ||
    lower.startsWith('has-') ||
    lower === 'active' ||
    lower === 'open' ||
    lower === 'visible' ||
    lower === 'hover'
  )
}

const getClassTokens = (el: Element): string[] => {
  const raw = el.getAttribute?.('class') ?? ''
  if (!raw) return []
  return raw
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && !isTransientClass(c))
}

const isLayoutShell = (el: Element): boolean => {
  const tag = el.tagName.toLowerCase()
  const classes = getClassTokens(el)
  if (tag === 'main') return true
  return classes.some((cls) => LAYOUT_SHELL_CLASSES.has(cls))
}

const spansMostOfViewport = (el: Element, doc: Document): boolean => {
  const win = doc.defaultView
  const vw = win?.innerWidth || doc.documentElement?.clientWidth || 0
  const vh = win?.innerHeight || doc.documentElement?.clientHeight || 0
  if (vw <= 0 || vh <= 0 || typeof el.getBoundingClientRect !== 'function') {
    return false
  }
  const rect = el.getBoundingClientRect()
  return rect.width > vw * 0.9 && rect.height > vh * 0.9
}

const isPrimarySemanticComponent = (el: Element): boolean => {
  const explicit = el.getAttribute?.('data-feedback-tag')?.trim()
  if (explicit) return true

  const tag = el.tagName.toLowerCase()
  if (LANDMARK_TAGS.has(tag) || INTERACTIVE_TAGS.has(tag)) return true

  const role = el.getAttribute?.('role')?.toLowerCase() ?? ''
  if (INTERACTIVE_ROLES.has(role) || LANDMARK_ROLES.has(role)) return true

  const classes = getClassTokens(el)
  return classes.some((cls) => RECOGNIZED_CLASS_SET.has(cls))
}

const isFallbackSemanticContainer = (el: Element): boolean => {
  const tag = el.tagName.toLowerCase()
  if (tag === 'section') return true
  const classes = getClassTokens(el)
  return classes.length > 0 && !isLayoutShell(el)
}

const sanitizeTagName = (raw: string): string => {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9:_-]/g, '')
  return (cleaned || 'component').slice(0, 40)
}

const buildFeedbackTag = (el: Element): string => {
  const explicit = el.getAttribute?.('data-feedback-tag')?.trim()
  if (explicit) return sanitizeTagName(explicit)

  const tag = el.tagName.toLowerCase()
  const classes = getClassTokens(el)
  const recognized = classes.find((cls) => RECOGNIZED_CLASS_SET.has(cls))

  if (tag === 'button' || el.getAttribute?.('role')?.toLowerCase() === 'button') {
    if (recognized && !recognized.startsWith('btn-')) {
      return sanitizeTagName(recognized)
    }
    const nameAttr = el.getAttribute?.('name')?.trim()
    const typeAttr = el.getAttribute?.('type')?.trim().toLowerCase()
    if (nameAttr) return sanitizeTagName(`btn:${nameAttr}`)
    if (typeAttr === 'submit') return 'btn:submit'
    if (recognized) return sanitizeTagName(recognized)
    if (classes[0]) return sanitizeTagName(classes[0])
    if (el.id) return sanitizeTagName(`btn:${el.id}`)
    return 'btn'
  }

  if (recognized) return sanitizeTagName(recognized)

  if (LANDMARK_TAGS.has(tag)) {
    return sanitizeTagName(classes[0] || tag)
  }

  if (INTERACTIVE_TAGS.has(tag)) {
    const nameAttr = el.getAttribute?.('name')?.trim()
    if (nameAttr) return sanitizeTagName(`${tag}:${nameAttr}`)
    return sanitizeTagName(classes[0] || tag)
  }

  if (classes[0]) return sanitizeTagName(classes[0])
  if (el.id) return sanitizeTagName(el.id)
  return sanitizeTagName(tag)
}

const buildInstanceKey = (el: Element, doc: Document): string => {
  const segments: string[] = []
  let current: Element | null = el

  while (current && current !== doc.body && current !== doc.documentElement) {
    const tag = current.tagName.toLowerCase()
    const parent: Element | null = current.parentElement
    let index = 1
    if (parent) {
      const children: Element[] = parent.children
        ? Array.from(parent.children)
        : (Array.from(parent.childNodes ?? []).filter(
            (n) => (n as { nodeType?: number }).nodeType === 1,
          ) as Element[])
      for (const sibling of children) {
        if (sibling === current) break
        if (sibling.tagName.toLowerCase() === tag) {
          index += 1
        }
      }
    }
    segments.unshift(`${tag}:nth-of-type(${index})`)
    current = parent
  }

  return segments.join(' > ')
}

export function isIgnoredInspectElement(el: Element | null): boolean {
  if (!el) return true
  const tag = el.tagName?.toLowerCase?.() ?? ''
  if (!tag || IGNORED_TAGS.has(tag)) return true
  if (el.id === 'root') return true
  if (typeof el.closest === 'function' && el.closest(IGNORED_SUBTREE_SELECTOR)) {
    return true
  }
  return false
}

export function resolveFeedbackTarget(
  rawTarget: EventTarget | null,
  doc: Document,
): ResolvedFeedbackTarget | null {
  if (!rawTarget || typeof rawTarget !== 'object') return null

  const maybeNode = rawTarget as { nodeType?: number; parentElement?: Element | null }
  let current: Element | null = null
  if (maybeNode.nodeType === 1) {
    current = rawTarget as Element
  } else if (typeof maybeNode.nodeType === 'number') {
    current = maybeNode.parentElement ?? null
  }
  if (!current) return null

  if (typeof current.closest === 'function' && current.closest(NON_WALKABLE_SUBTREE_SELECTOR)) {
    return null
  }

  let fallbackCandidate: Element | null = null

  while (current && current !== doc.body && current !== doc.documentElement) {
    if (isIgnoredInspectElement(current)) {
      current = current.parentElement
      continue
    }

    const explicitTag = current.getAttribute?.('data-feedback-tag')?.trim()
    if (!explicitTag && isLayoutShell(current) && spansMostOfViewport(current, doc)) {
      current = current.parentElement
      continue
    }

    if (isPrimarySemanticComponent(current)) {
      return {
        element: current,
        tag: buildFeedbackTag(current),
        instanceKey: buildInstanceKey(current, doc),
      }
    }

    if (
      !fallbackCandidate &&
      isFallbackSemanticContainer(current) &&
      !spansMostOfViewport(current, doc)
    ) {
      fallbackCandidate = current
    }

    current = current.parentElement
  }

  if (fallbackCandidate) {
    return {
      element: fallbackCandidate,
      tag: buildFeedbackTag(fallbackCandidate),
      instanceKey: buildInstanceKey(fallbackCandidate, doc),
    }
  }

  return null
}

export function isFeedbackInspectFrame(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.self === window.top) return false
    if (window.name === 'malody-feedback-inspect') return true
    if (window.frameElement?.getAttribute?.('data-feedback-inspect') === '1') return true
    return new URLSearchParams(window.location.search).get('__fb_inspect') === '1'
  } catch {
    return false
  }
}
