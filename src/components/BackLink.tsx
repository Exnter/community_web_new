import type { CSSProperties, MouseEvent } from 'react'
import { useRouter, type NavHistoryEntry } from '../context/RouterContext'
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
 * Returns a concise, localized destination name for a tracked history entry so
 * the back button accurately communicates where clicking it will return.
 */
export function describeBackEntry(entry: NavHistoryEntry, lang: Locale): string {
  const path = entry.pathname.toLowerCase()
  const params = new URLSearchParams(entry.search || '')

  if (path === '/' || path === '/index' || path === '/intro') {
    return pickLocale(lang, { zhHans: '首页', zhHant: '首頁', en: 'Home', ja: 'ホーム' })
  }
  if (path === '/page/all/daily') {
    return pickLocale(lang, { zhHans: '每日', zhHant: '每日', en: 'Daily', ja: 'デイリー' })
  }
  if (path === '/page/all/chart' || path === '/all_chart') {
    return pickLocale(lang, { zhHans: '谱面', zhHant: '譜面', en: 'Charts', ja: '譜面' })
  }
  if (path === '/page/all/player' || path === '/all_player' || path === '/rank') {
    return pickLocale(lang, { zhHans: '全球排名', zhHant: '全球排名', en: 'Rankings', ja: 'ランキング' })
  }
  if (path === '/page/all/skin' || path.startsWith('/skin') || path.startsWith('/store')) {
    return pickLocale(lang, { zhHans: '皮肤', zhHant: '皮膚', en: 'Skins', ja: 'スキン' })
  }
  if (path.startsWith('/chart/')) {
    if (path.endsWith('/edit')) {
      return pickLocale(lang, { zhHans: '编辑谱面', zhHant: '編輯譜面', en: 'Edit chart', ja: '譜面編集' })
    }
    return pickLocale(lang, { zhHans: '谱面', zhHant: '譜面', en: 'Chart', ja: '譜面' })
  }
  if (path.startsWith('/song/')) {
    return pickLocale(lang, { zhHans: '歌曲', zhHant: '歌曲', en: 'Song', ja: '楽曲' })
  }
  if (path === '/score/event' || path.startsWith('/score/event/') || path.startsWith('/score/event_rank')) {
    const hasEventId = Boolean(params.get('eid') || params.get('id')) || path.startsWith('/score/event/')
    if (hasEventId || path.startsWith('/score/event_rank')) {
      return pickLocale(lang, { zhHans: '赛事', zhHant: '賽事', en: 'Event', ja: 'イベント' })
    }
    return pickLocale(lang, { zhHans: '赛事', zhHant: '賽事', en: 'Events', ja: 'イベント' })
  }
  if (path.startsWith('/score/')) {
    return pickLocale(lang, { zhHans: '完整成绩榜', zhHant: '完整成績榜', en: 'Score list', ja: '全スコア一覧' })
  }
  if (path.startsWith('/player/') || path.startsWith('/accounts/user')) {
    return pickLocale(lang, { zhHans: '玩家', zhHant: '玩家', en: 'Player', ja: 'プレイヤー' })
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
  return pickLocale(lang, { zhHans: '上一页', zhHant: '上一頁', en: 'Back', ja: '前のページ' })
}

export type BackLinkProps = {
  /** Fallback route used when no tracked back history exists (direct open or after 10 steps). */
  fallback: string
  /** Label shown when falling back to `fallback` (without leading "← "). */
  fallbackLabel: string
  /** Optional fixed label (e.g. "Cancel") that stays constant while still returning to the previous page. */
  fixedLabel?: string
  /** Omit leading "← " arrow if caller supplies its own icon/text. */
  hideArrow?: boolean
  className?: string
  style?: CSSProperties
}

/**
 * Site-wide history-aware back navigation control ("return to where you came from",
 * tracking up to 10 steps in `RouterContext` with semantic fallback).
 */
export function BackLink({
  fallback,
  fallbackLabel,
  fixedLabel,
  hideArrow = false,
  className = 'btn-ghost',
  style,
}: BackLinkProps) {
  const { lang } = useI18n()
  const { previousEntry, goBack } = useRouter()

  const safeFallback =
    sanitizeHref(fallback, { allowExternal: false, allowHash: true })?.href ?? '/'
  const safePrevHref = previousEntry?.href
    ? sanitizeHref(previousEntry.href, { allowExternal: false, allowHash: true })?.href
    : undefined
  const targetHref = safePrevHref || safeFallback
  const label = fixedLabel ?? (previousEntry ? describeBackEntry(previousEntry, lang) : fallbackLabel)

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    goBack(safeFallback)
  }

  return (
    <a href={targetHref} className={className} style={style} onClick={handleClick}>
      {hideArrow ? label : `← ${label}`}
    </a>
  )
}

export default BackLink
