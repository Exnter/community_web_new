import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { Link } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import type { Locale } from '../i18n'
import { useI18n } from '../i18n'
import type { RespWikiTemplate, WikiTemplateQuery } from '../network/api'
import { getOrgParam } from '../utils/locale'
import { loadWikiTemplate } from '../utils/wikiTemplateCache'
import type { WikiTemplate } from '../utils/wiki'
import { applyTemplateHtml, renderTemplateHtml } from '../utils/wikiTemplates'
import { chartTypeBadge, coverUrl } from '../utils/formatters'
import { formatChartModeLabel } from '../utils/chartMode'
import { sanitizeHtml } from '../utils/security'
import ModeIcon from './ModeIcon'
import BeatmapCardBg from './BeatmapCardBg'
import RankingBars, { type RankingBarItem } from './RankingBars'

type Loose = Record<string, unknown>

const asObj = (v: unknown): Loose =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {}

const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const asStr = (v: unknown, fb = ''): string =>
  v === undefined || v === null || v === '' ? fb : String(v)

const asNum = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const pickField = (d: Loose, p: Record<string, string>, key: string): string => {
  const dv = d[key]
  return dv === undefined || dv === null || dv === '' ? p[key] ?? '' : String(dv)
}

export type WikiEventCardItem = {
  cid: number
  title: string
  artist: string
  version: string
  levelLabel: string
  cover: string
  bg: string
  mode?: number
  type?: number
  finish: boolean
  showSearchHint: boolean
  conditions: string[]
  description: string
  isActivity: boolean
}

type ActivityAside =
  | {
      kind: 'metric'
      label: string
      value: string
      detail: string
      isContestScore?: boolean
      isContestRank?: boolean
    }
  | { kind: 'goals'; label: string; lines: string[] }

const CONTEST_SCORE_KV_RE =
  /^([^:：,，;；]{1,20})[:：]\s*([0-9]+(?:\.[0-9]+)?(?:\s*\/\s*[0-9]+(?:\.[0-9]+)?)?(?:\s*(?:pts?|分))?)$/i

const EXPLICIT_FINAL_SCORE_LABEL_RE =
  /^(?:final\s*score|total\s*score|最终分|最终得分|总分|総合スコア|最終スコア)$/i

const SCORE_LABEL_RE =
  /^(?:final\s*score|total\s*score|score|points?|pts?|分数|总分|最终分|最终得分|得分|评分|総合スコア|最終スコア|スコア|点数)$/i

const CONTEST_META_PART_RE =
  /^(?:rank\b.*|#\s*\d+(?:\s*\/\s*\d+)?|\d+(?:st|nd|rd|th)|第\s*\d+\s*名?|\([0-9.+\-×*/\s]+\))$/i

const GAMEPLAY_GOAL_HINT_RE = /(?:>=|<=|[<>%]|\b(?:acc|accuracy|miss|combo|judge|mod|life|hp)\b)/i

const formatContestDetail = (raw: string): { text: string; isRank: boolean } => {
  const trimmed = raw.trim()
  if (/^rank\b/i.test(trimmed)) {
    return {
      text: trimmed.replace(/^rank\b/i, 'Rank'),
      isRank: true,
    }
  }
  return { text: trimmed, isRank: false }
}

const parseActivityAside = (
  conditions: string[],
  fallbackLabel: string
): ActivityAside | null => {
  if (!conditions.length) return null

  // 1. Contest score pattern across comma/semicolon/pipe-separated parts
  //    e.g. "rank 1/30，Final Score：42.5" or "分数:24.5|(9+8+7.5)"
  const flatParts = conditions
    .flatMap((c) => c.split(/[,，;；]/))
    .map((x) => x.trim())
    .filter(Boolean)

  if (flatParts.length <= 3) {
    const scoreIdx = flatParts.findIndex((part) => {
      const m = CONTEST_SCORE_KV_RE.exec(part)
      return Boolean(m && SCORE_LABEL_RE.test(m[1].trim()))
    })
    if (scoreIdx >= 0) {
      const m = CONTEST_SCORE_KV_RE.exec(flatParts[scoreIdx])!
      const label = m[1].trim()
      const value = m[2].trim()
      const rest = flatParts.filter((_, i) => i !== scoreIdx)
      const isExplicitFinalScore = EXPLICIT_FINAL_SCORE_LABEL_RE.test(label)
      const restValid =
        rest.length === 0 ||
        rest.every((p) => CONTEST_META_PART_RE.test(p)) ||
        (isExplicitFinalScore && rest.every((p) => !GAMEPLAY_GOAL_HINT_RE.test(p)))
      if (restValid) {
        const detailInfo =
          rest.length > 0 ? formatContestDetail(rest.join(' · ')) : { text: '', isRank: false }
        return {
          kind: 'metric',
          label,
          value,
          detail: detailInfo.text,
          isContestScore: true,
          isContestRank: detailInfo.isRank,
        }
      }
    }
  }

  // 2. General single/dual pipe key-value metric (e.g. "分数:24.5|(9+8+7.5)")
  const first = conditions[0]
  const kv = /^([^:：,，;；]{1,12})[:：]\s*(.+)$/.exec(first)
  if (kv && conditions.length <= 2) {
    const label = kv[1].trim()
    const value = kv[2].trim()
    if (label && value && value.length <= 16 && !/[:：,，;；]/.test(value)) {
      return {
        kind: 'metric',
        label,
        value,
        detail: conditions[1] ?? '',
      }
    }
  }

  return {
    kind: 'goals',
    label: fallbackLabel,
    lines: conditions,
  }
}

type WikiSegment =
  | { type: 'html'; html: string }
  | { type: 'event-charts'; charts: WikiEventCardItem[] }
  | { type: 'eventsum'; items: RankingBarItem[] }

const splitVersionLevel = (
  rawVersion: string,
  explicitLevel?: number
): { versionLabel: string; levelLabel: string } => {
  const trimmed = rawVersion.trim()
  if (explicitLevel !== undefined && Number.isFinite(explicitLevel) && explicitLevel > 0) {
    return {
      versionLabel: trimmed,
      levelLabel: `Lv.${explicitLevel}`,
    }
  }
  const match = /^(.*?)(?:\s+Lv\.?\s*(\d+))$/i.exec(trimmed)
  if (match) {
    return {
      versionLabel: match[1].trim(),
      levelLabel: `Lv.${match[2]}`,
    }
  }
  return { versionLabel: trimmed, levelLabel: '' }
}

const extractEventCard = (
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
): WikiEventCardItem | null => {
  const obj = asObj(resp.data)
  const p = tmpl.params
  const g = (k: string) => pickField(obj, p, k)
  const rawId = [g('id'), g('cid'), g('chart_id'), p.id, p.cid, p.chart_id].find(
    (v) => v !== undefined && v !== '' && asNum(v) > 0
  )
  const cid = asNum(rawId)
  const title = g('title')
  const artist = g('artist') || g('creator')
  const versionRaw = g('version')
  const explicitLevel = obj.level !== undefined && obj.level !== '' ? asNum(obj.level) : undefined
  const { versionLabel, levelLabel } = splitVersionLevel(versionRaw, explicitLevel)
  const hasExplicitMode =
    (obj.mode !== undefined && obj.mode !== null && obj.mode !== '') ||
    (p.mode !== undefined && p.mode !== '')
  const rawMode = hasExplicitMode ? asNum(obj.mode ?? p.mode) : -1
  const normName = tmpl.name.replace(/^_/, '')
  const mode =
    hasExplicitMode && Number.isInteger(rawMode) && rawMode >= 0 && rawMode <= 9
      ? rawMode
      : normName === 'event' || normName === 'event_chart'
        ? 0
        : undefined
  const rawType = obj.type !== undefined && obj.type !== '' ? asNum(obj.type) : undefined
  const finish = Boolean(obj.finish) || p.finish === '1' || p.finish === 'true'
  const conditions =
    normName === 'activity'
      ? g('condition')
          .split('|')
          .map((x) => x.trim())
          .filter(Boolean)
      : []
  const description = normName === 'activity' ? g('description').trim() : ''

  if (!cid && !title) return null

  return {
    cid,
    title: title || (cid ? `#${cid}` : ''),
    artist,
    version: versionLabel,
    levelLabel,
    cover: g('cover'),
    bg: g('bg') || g('bgImage') || g('bg_image') || g('background'),
    mode,
    type: rawType,
    finish,
    showSearchHint: normName === 'event' || normName === 'chart',
    conditions,
    description,
    isActivity: normName === 'activity',
  }
}

const extractEventSum = (resp: RespWikiTemplate): RankingBarItem[] => {
  const arr = Array.isArray(resp.data)
    ? resp.data
    : asArr(asObj(resp.data).list ?? asObj(resp.data).items)
  return arr.map((it, idx) => {
    const o = asObj(it)
    const uid = asNum(o.uid ?? o.user ?? o.id)
    const name = asStr(o.username ?? o.name) || (uid > 0 ? `#${uid}` : '-')
    const value = asNum(o.total ?? o.score ?? 0)
    const avatar = asStr(o.avatar) || undefined
    return {
      uid: uid > 0 ? uid : undefined,
      name,
      value,
      rank: idx + 1,
      avatar,
    }
  })
}

const PLACEHOLDER_RE =
  /<div([^>]*\bclass="wiki-template-placeholder"[^>]*)>(?:(?!<\/div>)[\s\S])*?<\/div>/g

const DIV_TAG_RE = /<\/?div\b[^>]*>/gi

const deltaDivDepth = (htmlChunk: string): number => {
  let delta = 0
  DIV_TAG_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = DIV_TAG_RE.exec(htmlChunk)) !== null) {
    if (m[0].startsWith('</')) delta -= 1
    else delta += 1
  }
  return delta
}

const FEISHU_WIKI_URL_RE = /^https:\/\/cbo17ty22x\.feishu\.cn\/wiki\/[A-Za-z0-9_?=&%#./-]+$/

export const extractFeishuWikiUrl = (raw?: string | null): string | null => {
  const trimmed = String(raw ?? '').trim()
  return FEISHU_WIKI_URL_RE.test(trimmed) ? trimmed : null
}

const TEMPLATE_PARAM_ALIAS: Record<string, string> = {
  uid: 'touid',
  key: 'tmplKey',
}

export const buildWikiTemplateQuery = (
  tmpl: WikiTemplate,
  lang: Locale
): WikiTemplateQuery => {
  const normName = tmpl.name.replace(/^_/, '')
  const out: Record<string, string | number | undefined> = {}
  Object.entries(tmpl.params).forEach(([k, v]) => {
    if (k === 'name' || k === '__proto__' || k === 'constructor' || k === 'prototype') return
    if (k === 'uid' && normName === 'eventsum') {
      out._uid = v
      return
    }
    const mapped = TEMPLATE_PARAM_ALIAS[k] ?? k
    out[mapped] = v
  })
  if (normName === 'chart' || normName === 'activity' || normName === 'event') {
    out.org = getOrgParam(lang)
  }
  return { name: normName, ...out }
}

export const hydrateWikiTemplateList = async (
  templates: WikiTemplate[],
  lang: Locale
): Promise<Array<RespWikiTemplate | null>> => {
  const emptyResp: RespWikiTemplate = { code: 0, data: {} }
  return Promise.all(
    templates.map(async (tmpl) => {
      const normName = tmpl.name.replace(/^_/, '')
      if (normName === 'action') return emptyResp
      try {
        return await loadWikiTemplate(buildWikiTemplateQuery(tmpl, lang))
      } catch {
        return null
      }
    })
  )
}

type WikiContentProps = {
  contentRef?: RefObject<HTMLDivElement | null>
  baseHtml: string
  templates: WikiTemplate[]
  templateResps?: Array<RespWikiTemplate | null | undefined>
  /** True when templates are still loading or resp was already pre-rendered static HTML */
  fallbackHtml?: string
  /** Optional validated Feishu wiki embed URL */
  feishuUrl?: string | null
  feishuTitle?: string
}

export function WikiContent({
  contentRef,
  baseHtml,
  templates,
  templateResps,
  fallbackHtml,
  feishuUrl,
  feishuTitle,
}: WikiContentProps) {
  const { lang, t } = useI18n()
  const { uid: sessionUid } = useAuth()
  const localBodyRef = useRef<HTMLDivElement | null>(null)
  const setBodyRef = useCallback(
    (node: HTMLDivElement | null) => {
      localBodyRef.current = node
      if (contentRef && 'current' in contentRef) {
        ;(contentRef as { current: HTMLDivElement | null }).current = node
      }
    },
    [contentRef]
  )

  const segments = useMemo<WikiSegment[]>(() => {
    if (!baseHtml) return []
    if (!templates.length || !templateResps || templateResps.length !== templates.length) {
      return [{ type: 'html', html: fallbackHtml ?? baseHtml }]
    }

    const renderedBlocks = templates.map((tmpl, idx) => {
      const resp = templateResps[idx]
      if (!resp) {
        return `<div class="wiki-template-placeholder wiki-template-warning">${t(
          'wiki.template.error'
        )}</div>`
      }
      return renderTemplateHtml(t, tmpl, resp)
    })

    const out: WikiSegment[] = []
    let htmlBuf = ''
    let divDepth = 0
    let cursor = 0

    const flushHtml = () => {
      if (!htmlBuf.trim()) {
        htmlBuf = ''
        return
      }
      const hydrated = applyTemplateHtml(htmlBuf, renderedBlocks)
      const clean = sanitizeHtml(hydrated)
      if (clean.trim()) out.push({ type: 'html', html: clean })
      htmlBuf = ''
    }

    const pushEventCard = (card: WikiEventCardItem) => {
      const prev = out[out.length - 1]
      if (prev && prev.type === 'event-charts') {
        prev.charts.push(card)
      } else {
        out.push({ type: 'event-charts', charts: [card] })
      }
    }

    PLACEHOLDER_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = PLACEHOLDER_RE.exec(baseHtml)) !== null) {
      const start = match.index
      const end = start + match[0].length
      const between = baseHtml.slice(cursor, start)
      divDepth += deltaDivDepth(between)

      const attrs = match[1] ?? ''
      const idxMatch = /data-template-idx="(\d+)"/.exec(attrs)
      const idx = idxMatch ? Number(idxMatch[1]) : -1
      const tmpl = idx >= 0 ? templates[idx] : undefined
      const resp = idx >= 0 ? templateResps[idx] : undefined
      const normName = tmpl ? tmpl.name.replace(/^_/, '') : ''

      const isTopLevel = divDepth === 0
      const canRenderEventCard =
        isTopLevel &&
        Boolean(tmpl && resp) &&
        (normName === 'event' ||
          normName === 'event_chart' ||
          normName === 'chart' ||
          normName === 'activity')
      const canRenderEventSum = isTopLevel && Boolean(tmpl && resp) && normName === 'eventsum'

      if (canRenderEventCard && tmpl && resp) {
        const card = extractEventCard(tmpl, resp)
        if (card) {
          if (between.trim()) {
            htmlBuf += between
            flushHtml()
          } else {
            flushHtml()
          }
          pushEventCard(card)
          cursor = end
          continue
        }
      }

      if (canRenderEventSum && resp) {
        if (between.trim()) {
          htmlBuf += between
          flushHtml()
        } else {
          flushHtml()
        }
        out.push({ type: 'eventsum', items: extractEventSum(resp) })
        cursor = end
        continue
      }

      // Default: keep placeholder inside htmlBuf so applyTemplateHtml handles it seamlessly
      htmlBuf += between + match[0]
      cursor = end
    }

    if (cursor < baseHtml.length) {
      htmlBuf += baseHtml.slice(cursor)
    }
    flushHtml()

    return out
  }, [baseHtml, fallbackHtml, t, templateResps, templates])

  const searchHint = t('wiki.template.searchDownload')
  const finishLabel = t('wiki.template.finish')
  const goalLabel = t('wiki.template.goal')
  const emptyLabel = t('wiki.template.empty')

  useEffect(() => {
    const root = localBodyRef.current
    if (!root) return

    const hideBrokenImg = (img: HTMLImageElement) => {
      img.dataset.wikiBroken = '1'
      img.style.display = 'none'
    }

    const onErrorCapture = (ev: Event) => {
      const target = ev.target
      if (target instanceof HTMLImageElement) {
        hideBrokenImg(target)
      }
    }

    root.addEventListener('error', onErrorCapture, true)
    root.querySelectorAll('img').forEach((img) => {
      if (img.complete && img.naturalWidth === 0) {
        hideBrokenImg(img)
      }
    })

    return () => {
      root.removeEventListener('error', onErrorCapture, true)
    }
  }, [segments, feishuUrl])

  if (feishuUrl) {
    return (
      <div ref={setBodyRef} className="wiki-body wiki-feishu-wrap">
        <div className="wiki-feishu-bar">
          <span className="wiki-feishu-meta">
            {lang.startsWith('zh')
              ? '此页面托管于飞书文档'
              : lang === 'ja'
                ? 'このページは Feishu ドキュメントで公開されています'
                : 'Hosted on Feishu Docs'}
          </span>
          <a
            href={feishuUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-white btn-sm"
          >
            {lang.startsWith('zh')
              ? '在新标签页打开 ↗'
              : lang === 'ja'
                ? '新しいタブで開く ↗'
                : 'Open in new tab ↗'}
          </a>
        </div>
        <iframe
          src={feishuUrl}
          title={feishuTitle || 'Wiki Document'}
          className="wiki-feishu-frame"
          sandbox="allow-scripts allow-same-origin allow-popups"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      </div>
    )
  }

  return (
    <div ref={setBodyRef} className="wiki-body">
      {segments.map((seg, segIdx) => {
        if (seg.type === 'html') {
          return (
            <div
              key={`html-${segIdx}`}
              className="wiki-html-seg"
              dangerouslySetInnerHTML={{ __html: seg.html }}
            />
          )
        }

        if (seg.type === 'event-charts') {
          const isSingle = seg.charts.length === 1
          const hasActivity = seg.charts.some((c) => c.isActivity)
          return (
            <div
              key={`charts-${segIdx}`}
              className={`beatmap-grid wiki-event-grid${isSingle ? ' is-single' : ''}${
                hasActivity ? ' has-activity' : ''
              }`}
            >
              {seg.charts.map((c, cardIdx) => {
                const badge = chartTypeBadge(c.type)
                const aside = c.isActivity
                  ? parseActivityAside(
                      c.conditions,
                      goalLabel !== 'wiki.template.goal' ? goalLabel : 'Goal'
                    )
                  : null
                const subText = c.artist
                  ? c.cid
                    ? `${c.artist} · c${c.cid}`
                    : c.artist
                  : c.cid
                    ? c.showSearchHint && searchHint !== 'wiki.template.searchDownload'
                      ? `c${c.cid} · ${searchHint}`
                      : `c${c.cid}`
                    : '—'
                return (
                  <Link
                    key={`${c.cid}-${cardIdx}`}
                    href={c.cid ? `/chart/${c.cid}` : '#'}
                    className={`bm-card${aside ? ' has-trailing wiki-activity-card' : ''}${
                      c.description ? ' has-desc' : ''
                    }`}
                  >
                    <BeatmapCardBg
                      bg={c.bg ? coverUrl(c.bg) : undefined}
                      cover={coverUrl(c.cover)}
                    />
                    <div className="bm-thumb">
                      <img
                        src={coverUrl(c.cover)}
                        alt={c.title}
                        width={92}
                        height={92}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="bm-body">
                      <div className="bm-title">{c.title}</div>
                      <div className="bm-sub">{subText}</div>
                      <div className="bm-meta">
                        {c.mode !== undefined && (
                          <span className="pill-tag">
                            <ModeIcon mode={c.mode} size={12} />
                            {formatChartModeLabel({ mode: c.mode, version: c.version })}
                          </span>
                        )}
                        {c.version && <span className="pill-tag">{c.version}</span>}
                        {c.levelLabel && <span className="pill-tag mono">{c.levelLabel}</span>}
                        {badge && (
                          <span className={badge.className}>
                            {badge.label}
                          </span>
                        )}
                        {c.finish && <span className="pill-tag is-ink">{finishLabel}</span>}
                      </div>
                    </div>
                    {aside && (
                      <div
                        className={`wiki-activity-aside is-${aside.kind}${
                          aside.kind === 'metric' && aside.isContestScore ? ' is-contest-score' : ''
                        }`}
                      >
                        <span className="wiki-activity-eyebrow">{aside.label}</span>
                        {aside.kind === 'metric' ? (
                          <div className="wiki-activity-metric-body">
                            <span className="wiki-activity-val num">{aside.value}</span>
                            {aside.detail && (
                              <span
                                className={`wiki-activity-detail mono${
                                  aside.isContestRank ? ' is-rank' : ''
                                }`}
                              >
                                {aside.detail}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="wiki-activity-goals">
                            {aside.lines.map((line, lIdx) => (
                              <span key={lIdx} className="wiki-activity-goal-line">
                                {line}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {c.description && <p className="wiki-activity-desc">{c.description}</p>}
                  </Link>
                )
              })}
            </div>
          )
        }

        return (
          <div key={`rank-${segIdx}`} className="wiki-rank-section">
            {seg.items.length === 0 ? (
              <div className="g_tmpl_empty">{emptyLabel}</div>
            ) : (
              <RankingBars
                highlightUid={sessionUid}
                podiumBanners
                items={seg.items}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

export default WikiContent
