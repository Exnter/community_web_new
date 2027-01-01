import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from '../context/RouterContext'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'
import { avatarUidUrl, avatarUrl } from '../utils/formatters'
import { usePlayerBanners } from '../hooks/usePlayerBanners'
import AvatarImage from './AvatarImage'
import { ModIcons, decodeModKeys, modLabelFor } from './ModIcons'

export type EventChartSummaryItem = {
  cid: number
  title?: string
  version?: string
  level?: number
  cover?: string
  mode?: number
}

export type EventChartPlayerScore = {
  cid: number
  score: number
  acc?: number
  combo?: number
  fc?: boolean
  rank?: number
  judge?: number
  mod?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
}

export type RankingBarItem = {
  uid?: number
  name?: string
  value?: number
  rank?: number
  avatar?: string
}

type RankingBarsProps = {
  items: RankingBarItem[]
  highlightUid?: number
  /** Enable Top-3 enlarged podium rows with persistent personal banners & delayed hover banners on #4+ */
  podiumBanners?: boolean
  /** Ordered list of event charts to show in per-chart scorecard breakdown */
  breakdownCharts?: EventChartSummaryItem[]
  /** Per-player chart score map (uid -> cid -> score) */
  chartScores?: Record<number, Record<number, EventChartPlayerScore>>
  /** @deprecated Alias for chartScores */
  topChartScores?: Record<number, Record<number, EventChartPlayerScore>>
}

const toNumber = (val?: number) => (Number.isFinite(val) ? Number(val) : 0)

const buildChartTooltip = (
  chart: EventChartSummaryItem,
  entry: EventChartPlayerScore | undefined,
  noRecordLabel: string
): string => {
  const title = chart.title || `#${chart.cid}`
  const header = [
    title,
    chart.version ? `[${chart.version}]` : '',
    chart.level !== undefined && chart.level > 0 ? `Lv.${chart.level}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  if (!entry) return `${header} · ${noRecordLabel}`

  const parts: string[] = [header]
  if (entry.rank) parts.push(`#${entry.rank}`)
  if (Number.isFinite(entry.score)) parts.push(entry.score.toLocaleString())
  if (entry.acc !== undefined && Number.isFinite(entry.acc)) parts.push(`${entry.acc.toFixed(2)}%`)
  if (entry.combo !== undefined && Number.isFinite(entry.combo)) {
    parts.push(`${entry.combo.toLocaleString()}x${entry.fc ? ' FC' : ''}`)
  } else if (entry.fc) {
    parts.push('FC')
  }
  if (
    Number.isFinite(entry.best) ||
    Number.isFinite(entry.cool) ||
    Number.isFinite(entry.good) ||
    Number.isFinite(entry.miss)
  ) {
    parts.push(
      `B:${entry.best ?? 0} C:${entry.cool ?? 0} G:${entry.good ?? 0} M:${entry.miss ?? 0}`
    )
  }
  const modKeys = decodeModKeys(entry.mod)
  if (modKeys.length > 0) {
    parts.push(modKeys.map((k) => modLabelFor(k)).join(' · '))
  }
  return parts.join(' · ')
}

export function RankingBars({
  items,
  highlightUid,
  podiumBanners = true,
  breakdownCharts,
  chartScores,
  topChartScores,
}: RankingBarsProps) {
  const { lang } = useI18n()
  const max = Math.max(...items.map((item) => toNumber(item.value)), 1)
  const [expandedUids, setExpandedUids] = useState<Record<number, boolean>>({})
  const scoreMap = chartScores ?? topChartScores

  const top3Uids = useMemo(
    () =>
      podiumBanners
        ? items
            .filter((item, index) => {
              const rank = item.rank ?? index + 1
              return rank <= 3 && typeof item.uid === 'number' && item.uid > 0
            })
            .map((item) => item.uid as number)
        : [],
    [items, podiumBanners]
  )
  const top3Key = top3Uids.join(',')

  useEffect(() => {
    setExpandedUids({})
  }, [top3Key])

  const {
    handleRowPointerEnter,
    handleRowPointerLeave,
    handleNamePointerEnter,
    handleNamePointerLeave,
    getRowBannerState,
    getPlayerNameColor,
    markBannerLoaded,
    markBannerFailed,
  } = usePlayerBanners(top3Uids, 220)

  const toggleExpanded = useCallback((uid: number) => {
    setExpandedUids((prev) => ({ ...prev, [uid]: !prev[uid] }))
  }, [])

  const hasAnyExpandable = useMemo(() => {
    if (!breakdownCharts || breakdownCharts.length === 0 || !scoreMap) {
      return false
    }
    return items.some((item) => {
      if (typeof item.uid !== 'number' || item.uid <= 0) return false
      const map = scoreMap[item.uid]
      return Boolean(map && breakdownCharts.some((c) => Boolean(map[c.cid])))
    })
  }, [breakdownCharts, scoreMap, items])

  const noRecordLabel = ct(lang, 'events.detail.ranking.noChartRecord')
  const breakdownAria = ct(lang, 'events.detail.ranking.chartScoresAria')
  const avgAccLabel = ct(lang, 'events.detail.ranking.avgAcc')
  const expandLabel = ct(lang, 'events.detail.ranking.expandScores')
  const collapseLabel = ct(lang, 'events.detail.ranking.collapseScores')

  const isSingleColScorecard = (breakdownCharts?.length ?? 0) <= 3

  return (
    <div className={`rank-board rank-board-event${hasAnyExpandable ? ' has-expandable' : ''}`}>
      <div className="rank-board-body stagger-rows">
        {items.map((item, index) => {
          const rank = item.rank ?? index + 1
          const uid = typeof item.uid === 'number' && item.uid > 0 ? item.uid : 0
          const val = toNumber(item.value)
          const percent = Math.round((val / max) * 100)
          const displayName = item.name ?? (uid ? `#${uid}` : '-')
          const isTop3 = podiumBanners && rank <= 3
          const isMe = Boolean(highlightUid && uid === highlightUid)
          const banner =
            podiumBanners && uid ? getRowBannerState(uid, isTop3) : { url: null, visible: false }

          const playerChartMap = uid ? scoreMap?.[uid] : undefined
          const matchedEntries =
            breakdownCharts && playerChartMap
              ? breakdownCharts
                  .map((c) => playerChartMap[c.cid])
                  .filter((e): e is EventChartPlayerScore => Boolean(e))
              : []
          const canExpand = Boolean(
            uid && breakdownCharts && breakdownCharts.length > 0 && matchedEntries.length > 0
          )
          const showMicroSummary = Boolean(isTop3 && canExpand)
          const isExpanded = Boolean(canExpand && expandedUids[uid])
          const drawerId = `event-rank-drawer-${uid}-${rank}`

          let avgAccText = ''
          let fcCount = 0
          if (showMicroSummary) {
            let accSum = 0
            let accCount = 0
            for (const entry of matchedEntries) {
              if (entry.acc !== undefined && Number.isFinite(entry.acc)) {
                accSum += entry.acc
                accCount += 1
              }
              if (entry.fc) fcCount += 1
            }
            if (accCount > 0) avgAccText = `${(accSum / accCount).toFixed(2)}%`
          }

          return (
            <div
              key={`${uid || 'row'}-${rank}-${index}`}
              data-rank={rank}
              data-uid={uid || undefined}
              className={[
                'rank-row',
                'event-rank-row',
                isTop3 ? 'is-top3' : '',
                isMe ? 'is-me' : '',
                banner.visible ? 'has-banner' : '',
                canExpand ? 'is-expandable' : '',
                isExpanded ? 'is-expanded' : '',
                'stagger-item',
              ]
                .filter(Boolean)
                .join(' ')}
              onPointerEnter={(ev) => {
                if (!uid) return
                if (podiumBanners) handleRowPointerEnter(uid, isTop3, ev.pointerType)
                else handleNamePointerEnter(uid, ev.pointerType)
              }}
              onPointerLeave={() => {
                if (!uid) return
                if (podiumBanners) handleRowPointerLeave(uid)
                else handleNamePointerLeave(uid)
              }}
            >
              {podiumBanners && banner.url && (
                <div
                  className={`rank-row-banner${banner.visible ? ' is-visible' : ''}`}
                  aria-hidden="true"
                >
                  <img
                    src={banner.url}
                    alt=""
                    referrerPolicy="no-referrer"
                    onLoad={() => markBannerLoaded(banner.url!)}
                    onError={() => markBannerFailed(banner.url!)}
                  />
                </div>
              )}

              <div className={`event-rank-main${uid ? ' is-clickable-player' : ''}`}>
                {uid > 0 && (
                  <Link
                    href={`/player/${uid}`}
                    className="event-rank-hitarea"
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                )}
                <div className="rank-cell-col">
                  <span
                    className={`rank-circle${rank === 1 ? ' is-top' : ''}${isTop3 ? ' is-podium' : ''}`}
                  >
                    {rank}
                  </span>
                </div>

                <div className="rank-cell-col">
                  <div className="table-player-cell">
                    <AvatarImage
                      src={
                        item.avatar
                          ? avatarUrl(item.avatar, uid || displayName, isTop3 ? 128 : 64)
                          : uid
                            ? avatarUidUrl(uid, isTop3 ? 128 : 64)
                            : undefined
                      }
                      seed={uid || displayName}
                      ringUid={uid}
                      showRing
                      alt={displayName}
                      className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                      width={isTop3 ? 52 : 28}
                      height={isTop3 ? 52 : 28}
                    />
                    {uid ? (() => {
                      const nameColor = getPlayerNameColor(uid)
                      return (
                        <Link
                          href={`/player/${uid}`}
                          className={`rank-player-name${isTop3 ? ' is-top3' : ''}${nameColor ? ' is-colored-name' : ''}`}
                          style={
                            nameColor
                              ? ({ '--player-name-color': nameColor } as CSSProperties)
                              : undefined
                          }
                          onPointerEnter={(ev) => handleNamePointerEnter(uid, ev.pointerType)}
                          onPointerLeave={() => handleNamePointerLeave(uid)}
                        >
                          {displayName}
                        </Link>
                      )
                    })() : (
                      <span className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}>
                        {displayName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="rank-cell-col event-rank-bar-col">
                  <div className="ranking-bar-track" aria-hidden="true">
                    <div className="ranking-bar-fill" style={{ inlineSize: `${percent}%` }} />
                  </div>

                  {showMicroSummary && breakdownCharts && (
                    <div className="event-rank-micro">
                      <div className="event-rank-micro-stats num">
                        {avgAccText && (
                          <span>
                            {avgAccLabel} <strong>{avgAccText}</strong>
                          </span>
                        )}
                        {fcCount > 0 && (
                          <>
                            {avgAccText && (
                              <span className="event-rank-micro-dot" aria-hidden="true">
                                ·
                              </span>
                            )}
                            <span>
                              <strong>{fcCount}</strong> FC
                            </span>
                          </>
                        )}
                      </div>

                      <div className="event-rank-micro-ranks num">
                        {breakdownCharts.map((chart) => {
                          const entry = playerChartMap?.[chart.cid]
                          const tooltip = buildChartTooltip(chart, entry, noRecordLabel)
                          if (!entry?.rank) {
                            return (
                              <Link
                                key={chart.cid}
                                href={`/chart/${chart.cid}`}
                                className="event-rank-micro-rank is-miss"
                                title={tooltip}
                                onClick={(ev) => ev.stopPropagation()}
                              >
                                —
                              </Link>
                            )
                          }
                          return (
                            <Link
                              key={chart.cid}
                              href={`/chart/${chart.cid}`}
                              className={`event-rank-micro-rank${
                                entry.rank === 1
                                  ? ' is-first'
                                  : entry.rank <= 3
                                    ? ' is-podium'
                                    : ''
                              }`}
                              title={tooltip}
                              onClick={(ev) => ev.stopPropagation()}
                            >
                              #{entry.rank}
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <strong className="rank-cell-col is-num table-score-val">
                  {val.toLocaleString()}
                </strong>

                {hasAnyExpandable && (
                  <div className="rank-cell-col event-rank-toggle-col">
                    {canExpand && (
                      <button
                        type="button"
                        className={`event-rank-toggle${isExpanded ? ' is-open' : ''}`}
                        data-stop-row-click="true"
                        aria-expanded={isExpanded}
                        aria-controls={drawerId}
                        aria-label={isExpanded ? collapseLabel : expandLabel}
                        title={isExpanded ? collapseLabel : expandLabel}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          toggleExpanded(uid)
                        }}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path
                            d="M4.25 6.5 8 10.25 11.75 6.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {canExpand && breakdownCharts && (
                <div
                  id={drawerId}
                  className={`event-rank-drawer${isExpanded ? ' is-open' : ''}`}
                  aria-hidden={!isExpanded}
                >
                  <div className="event-rank-drawer-inner">
                    <div className="event-rank-drawer-pad">
                      <div
                        className={`event-rank-scorecard${isSingleColScorecard ? ' is-single' : ''}`}
                        role="region"
                        aria-label={breakdownAria}
                      >
                        {breakdownCharts.map((chart, cIdx) => {
                          const entry = playerChartMap?.[chart.cid]
                          const chartTitle = chart.title || `#${chart.cid}`
                          const accText =
                            entry && entry.acc !== undefined && Number.isFinite(entry.acc)
                              ? `${entry.acc.toFixed(2)}%`
                              : ''
                          const scoreText =
                            entry && Number.isFinite(entry.score)
                              ? entry.score.toLocaleString()
                              : ''
                          const comboText =
                            entry && entry.combo !== undefined && Number.isFinite(entry.combo)
                              ? `${entry.combo.toLocaleString()}x`
                              : ''
                          const tooltip = buildChartTooltip(chart, entry, noRecordLabel)

                          return (
                            <Link
                              key={chart.cid}
                              href={`/chart/${chart.cid}`}
                              tabIndex={isExpanded ? undefined : -1}
                              className={`event-scorecard-row${entry ? '' : ' is-empty'}`}
                              title={tooltip}
                            >
                              <span className="event-scorecard-idx mono">
                                {String(cIdx + 1).padStart(2, '0')}
                              </span>
                              <span className="event-scorecard-title">{chartTitle}</span>
                              <span className="event-scorecard-lv num">
                                {entry && decodeModKeys(entry.mod).length > 0 && (
                                  <ModIcons
                                    value={entry.mod}
                                    size={15}
                                    variant="badge"
                                    className="event-scorecard-mods"
                                  />
                                )}
                                {chart.level !== undefined && chart.level > 0
                                  ? `Lv.${chart.level}`
                                  : ''}
                              </span>
                              <span className="event-scorecard-metrics num">
                                {entry ? (
                                  <>
                                    <span
                                      className={`event-scorecard-rank${entry.rank === 1 ? ' is-first' : ''}`}
                                    >
                                      {entry.rank ? `#${entry.rank}` : '—'}
                                    </span>
                                    <span className="event-scorecard-acc">{accText || '—'}</span>
                                    <span className="event-scorecard-score">
                                      {scoreText || '—'}
                                    </span>
                                    <span className="event-scorecard-badge">
                                      {entry.fc ? (
                                        <span className="event-scorecard-fc">FC</span>
                                      ) : (
                                        <span className="event-scorecard-combo">
                                          {comboText || '—'}
                                        </span>
                                      )}
                                    </span>
                                  </>
                                ) : (
                                  <span className="event-scorecard-dash">—</span>
                                )}
                              </span>
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default RankingBars
