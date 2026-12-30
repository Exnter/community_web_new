import type { CSSProperties, MouseEvent } from 'react'
import {
  computeRouteIdentity,
  useRouter,
  type NavHistoryEntry,
} from '../context/RouterContext'
import { useI18n, type Locale } from '../i18n'
import { sanitizeHref } from '../utils/security'

type RouteLabelDict = {
  zhHans: string
  zhHant: string
  en: string
  ja: string
}

const pickLocale = (lang: Locale, dict: RouteLabelDict): string => {
  if (lang === 'zh-hant') return dict.zhHant
  if (lang.startsWith('zh')) return dict.zhHans
  if (lang === 'ja') return dict.ja
  return dict.en
}

/**
 * Returns a concise, localized destination name for a tracked route, or `null`
 * when the path has no specialized label.
 */
function describeKnownRoute(pathname: string, search: string, lang: Locale): string | null {
  const path = pathname.toLowerCase()
  const params = new URLSearchParams(search || '')

  if (path === '/' || path === '/index' || path === '/intro') {
    return pickLocale(lang, { zhHans: '首页', zhHant: '首頁', en: 'Home', ja: 'ホーム' })
  }
  if (path === '/page/all/daily') {
    return pickLocale(lang, { zhHans: '每日', zhHant: '每日', en: 'Daily', ja: 'デイリー' })
  }
  if (path === '/page/all/chart' || path === '/all_chart') {
    return pickLocale(lang, { zhHans: '谱面库', zhHant: '譜面庫', en: 'Charts', ja: '譜面一覧' })
  }
  if (path === '/page/all/player' || path === '/all_player' || path === '/rank') {
    return pickLocale(lang, { zhHans: '全球排名', zhHant: '全球排名', en: 'Rankings', ja: 'ランキング' })
  }
  if (path === '/store/all') {
    return pickLocale(lang, { zhHans: '商店', zhHant: '商店', en: 'Store', ja: 'ストア' })
  }
  if (path === '/page/all/skin' || path === '/store/skin') {
    return pickLocale(lang, { zhHans: '皮肤商店', zhHant: '皮膚商店', en: 'Skins', ja: 'スキン' })
  }
  if (path.startsWith('/skin') || path.startsWith('/store')) {
    return pickLocale(lang, { zhHans: '皮肤', zhHant: '皮膚', en: 'Skin', ja: 'スキン' })
  }
  if (path.startsWith('/chart/')) {
    if (path.endsWith('/edit')) {
      return pickLocale(lang, { zhHans: '编辑谱面', zhHant: '編輯譜面', en: 'Edit chart', ja: '譜面編集' })
    }
    return pickLocale(lang, { zhHans: '谱面', zhHant: '譜面', en: 'Chart', ja: '譜面' })
  }
  if (path.startsWith('/song/')) {
    return pickLocale(lang, { zhHans: '曲目', zhHant: '曲目', en: 'Song', ja: '楽曲' })
  }
  if (path === '/score/event' || path.startsWith('/score/event/') || path.startsWith('/score/event_rank')) {
    const hasEventId = Boolean(params.get('eid') || params.get('id')) || path.startsWith('/score/event/')
    if (hasEventId || path.startsWith('/score/event_rank')) {
      return pickLocale(lang, { zhHans: '赛事', zhHant: '賽事', en: 'Event', ja: 'イベント' })
    }
    return pickLocale(lang, { zhHans: '赛事列表', zhHant: '賽事列表', en: 'Events', ja: 'イベント一覧' })
  }
  if (path.startsWith('/score/')) {
    return pickLocale(lang, { zhHans: '完整成绩榜', zhHant: '完整成績榜', en: 'Score list', ja: '全スコア一覧' })
  }
  if (path.startsWith('/player/') || path.startsWith('/accounts/user')) {
    return pickLocale(lang, { zhHans: '玩家', zhHant: '玩家', en: 'Player', ja: 'プレイヤー' })
  }
  if (path === '/accounts/config/security') {
    return pickLocale(lang, { zhHans: '账户设置', zhHant: '帳號設定', en: 'Account settings', ja: 'アカウント設定' })
  }
  if (path.startsWith('/accounts/config')) {
    return pickLocale(lang, { zhHans: '个人设置', zhHant: '個人設定', en: 'Profile settings', ja: 'プロフィール設定' })
  }
  if (path.startsWith('/accounts/friend')) {
    return pickLocale(lang, { zhHans: '好友', zhHant: '好友', en: 'Friends', ja: 'フレンド' })
  }
  if (path.startsWith('/accounts/notify')) {
    return pickLocale(lang, { zhHans: '通知', zhHant: '通知', en: 'Notifications', ja: '通知' })
  }
  if (path.startsWith('/talk')) {
    return pickLocale(lang, { zhHans: '私信', zhHant: '私訊', en: 'Messages', ja: 'メッセージ' })
  }
  if (path === '/search') {
    return pickLocale(lang, { zhHans: '搜索', zhHant: '搜尋', en: 'Search', ja: '検索' })
  }
  if (path === '/history') {
    return pickLocale(lang, { zhHans: '联机战绩', zhHant: '聯機戰績', en: 'History', ja: '対戦履歴' })
  }
  if (path === '/code' || path === '/accounts/invite') {
    return pickLocale(lang, { zhHans: '兑换', zhHant: '兌換', en: 'Redeem', ja: '引き換え' })
  }
  if (path.startsWith('/emiri')) {
    return pickLocale(lang, { zhHans: '控制台', zhHant: '控制台', en: 'Console', ja: '管理' })
  }
  if (path.startsWith('/wiki') || path.startsWith('/page/')) {
    return 'Wiki'
  }
  return null
}

/**
 * Returns a concise, localized destination name for a tracked history entry so
 * the back button accurately communicates where clicking it will return.
 */
export function describeBackEntry(entry: NavHistoryEntry, lang: Locale): string {
  return (
    describeKnownRoute(entry.pathname, entry.search, lang) ??
    pickLocale(lang, { zhHans: '上一页', zhHant: '上一頁', en: 'Back', ja: '前のページ' })
  )
}

/**
 * Canonical identity key that unifies Malody's alias paths (e.g. `/all_chart` vs
 * `/page/all/chart`, `/player/:id` vs `/accounts/user/:id`) so the parent shortcut
 * is suppressed whenever the previous page or current page is already the parent.
 */
function canonicalRouteKey(href: string): string {
  try {
    const parsed = new URL(href, 'https://malody.invalid')
    const rawPath = parsed.pathname.toLowerCase().replace(/\/+$/, '') || '/'
    let aliasPath = rawPath
    let search = parsed.search || ''

    if (rawPath === '/index' || rawPath === '/intro') {
      aliasPath = '/'
    } else if (rawPath === '/page/all/chart') {
      aliasPath = '/all_chart'
    } else if (rawPath === '/all_player' || rawPath === '/rank') {
      aliasPath = '/page/all/player'
    } else if (rawPath === '/page/all/skin') {
      aliasPath = '/store/skin'
    } else if (rawPath.startsWith('/accounts/user/')) {
      aliasPath = `/player/${rawPath.slice('/accounts/user/'.length)}`
    } else if (/^\/score\/event\/(\d+)$/.test(rawPath)) {
      const m = /^\/score\/event\/(\d+)$/.exec(rawPath)!
      aliasPath = '/score/event'
      search = `?eid=${m[1]}`
    }

    return computeRouteIdentity(aliasPath, search)
  } catch {
    return href
  }
}

const GENERIC_BACK_LABEL_RE = /^(?:返回|back|戻る)$/i
const BACK_PREFIX_RE = /^(?:返回\s*|back(?:\s+to)?\s+)/i
const JA_BACK_SUFFIX_RE = /(?:ページ)?[へに]?戻る$/

function resolveParentLabel(
  safeFallback: string,
  fallbackLabel: string,
  backLabel: string,
  lang: Locale,
  explicitParentLabel?: string
): string {
  if (explicitParentLabel?.trim()) return explicitParentLabel.trim()

  let described: string | null = null
  try {
    const parsed = new URL(safeFallback, 'https://malody.invalid')
    described = describeKnownRoute(parsed.pathname, parsed.search, lang)
  } catch {
    described = null
  }

  const trimmed = fallbackLabel.trim()
  const needsCleanLabel =
    !trimmed ||
    GENERIC_BACK_LABEL_RE.test(trimmed) ||
    BACK_PREFIX_RE.test(trimmed) ||
    JA_BACK_SUFFIX_RE.test(trimmed) ||
    trimmed === backLabel

  if (needsCleanLabel && described) {
    if (described === backLabel && safeFallback === '/wiki/2147') {
      return pickLocale(lang, { zhHans: 'Wiki 首页', zhHant: 'Wiki 首頁', en: 'Wiki Home', ja: 'Wiki トップ' })
    }
    return described
  }
  if (trimmed) {
    const stripped = trimmed
      .replace(BACK_PREFIX_RE, '')
      .replace(JA_BACK_SUFFIX_RE, '')
      .trim()
    if (stripped) {
      if (stripped === backLabel && safeFallback === '/wiki/2147') {
        return pickLocale(lang, { zhHans: 'Wiki 首页', zhHant: 'Wiki 首頁', en: 'Wiki Home', ja: 'Wiki トップ' })
      }
      return stripped
    }
  }
  return described ?? trimmed
}

export type BackLinkProps = {
  /** Fallback / semantic parent route used when no tracked back history exists and as the right-side parent shortcut. */
  fallback: string
  /** Label shown when falling back to `fallback` (without leading "← "). */
  fallbackLabel: string
  /** Optional explicit label for the parent-page shortcut rendered to the right of the back link. */
  parentLabel?: string
  /** Set false to suppress the secondary parent-page shortcut even when history points elsewhere. */
  showParent?: boolean
  /** Optional fixed label (e.g. "Cancel") that stays constant while still returning to the previous page. */
  fixedLabel?: string
  /** Omit leading "← " arrow if caller supplies its own icon/text. */
  hideArrow?: boolean
  className?: string
  style?: CSSProperties
}

/**
 * Site-wide history-aware back navigation control ("return to where you came from",
 * tracking up to 10 steps in `RouterContext` with semantic fallback). When the user
 * arrived from a different page than the semantic parent (`fallback`), renders a
 * quiet parent-page shortcut to the right separated by a short thin gray divider.
 */
export function BackLink({
  fallback,
  fallbackLabel,
  parentLabel,
  showParent = true,
  fixedLabel,
  hideArrow = false,
  className = 'btn-ghost',
  style,
}: BackLinkProps) {
  const { lang } = useI18n()
  const { location, previousEntry, goBack, navigate } = useRouter()

  const safeFallback =
    sanitizeHref(fallback, { allowExternal: false, allowHash: true })?.href ?? '/'
  const safePrevHref = previousEntry?.href
    ? sanitizeHref(previousEntry.href, { allowExternal: false, allowHash: true })?.href
    : undefined
  const targetHref = safePrevHref || safeFallback
  const label = fixedLabel ?? (previousEntry ? describeBackEntry(previousEntry, lang) : fallbackLabel)

  const currentHref = `${location.pathname}${location.search}`
  const canShowParent =
    showParent &&
    !fixedLabel &&
    !hideArrow &&
    Boolean(previousEntry) &&
    Boolean(safePrevHref) &&
    canonicalRouteKey(safePrevHref!) !== canonicalRouteKey(safeFallback) &&
    canonicalRouteKey(currentHref) !== canonicalRouteKey(safeFallback)

  const resolvedParentLabel = canShowParent
    ? resolveParentLabel(safeFallback, fallbackLabel, label, lang, parentLabel)
    : ''

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    goBack(safeFallback)
  }

  const handleParentClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate(safeFallback)
  }

  if (!canShowParent || !resolvedParentLabel) {
    return (
      <a href={targetHref} className={className} style={style} onClick={handleClick}>
        {hideArrow ? label : `← ${label}`}
      </a>
    )
  }

  return (
    <span className="back-link-group" style={style}>
      <a href={targetHref} className={className} onClick={handleClick}>
        {`← ${label}`}
      </a>
      <span className="back-link-sep" aria-hidden="true" />
      <a
        href={safeFallback}
        className={className}
        onClick={handleParentClick}
      >
        {resolvedParentLabel}
      </a>
    </span>
  )
}

export default BackLink
