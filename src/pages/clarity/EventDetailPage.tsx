import { useEffect, useMemo, useState } from 'react'
import {
  fetchEventCharts,
  fetchEventDetail,
  fetchEventRanking,
  fetchRankingList,
  fetchStoreEvents,
  type RespEventChartItem,
  type RespEventChartScore,
  type RespRankingEventItem,
  type RespStoreEventItem,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { isOrgMember } from '../../utils/auth'
import { seedPlayerBanners } from '../../hooks/usePlayerBanners'
import { chartTypeBadge, coverUrl } from '../../utils/formatters'
import { formatChartModeLabel } from '../../utils/chartMode'
import { buildEventStatus, parseEventDate } from '../../utils/events'
import { parsePositiveIntId } from '../../utils/security'
import RankingBars, {
  type EventChartPlayerScore,
  type EventChartSummaryItem,
} from '../../components/RankingBars'
import ModeIcon from '../../components/ModeIcon'
import BeatmapCardBg, { pickBeatmapBgUrl } from '../../components/BeatmapCardBg'
import { BeatmapSkeletonGrid } from '../../components/Skeletons'

const MAX_EVENT_BREAKDOWN_CHARTS = 8
const BREAKDOWN_CONCURRENCY = 3

const parseEventId = (pathname: string, search: string): number | undefined => {
  const pathMatch = pathname.match(/\/score\/event\/(\d+)/)
  if (pathMatch) return parsePositiveIntId(pathMatch[1])
  const params = new URLSearchParams(search)
  return parsePositiveIntId(params.get('eid') ?? params.get('id'))
}

const getEventTypeKey = (type?: string | number): string => {
  const num = type !== undefined && type !== '' ? Number(type) : NaN
  if (num === 0) return 'events.type.default'
  if (num === 1) return 'events.type.section'
  if (num === 2) return 'events.type.newDefault'
  if (num === 3) return 'events.type.newSection'
  if (num === 4) return 'events.type.combo'
  return 'events.type.unknown'
}

export function EventDetailPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { uid: sessionUid, groups } = useAuth()

  const eventId = useMemo(
    () => parseEventId(location.pathname, location.search),
    [location.pathname, location.search]
  )
  const canManage = useMemo(() => isOrgMember(groups), [groups])

  const [info, setInfo] = useState<RespStoreEventItem | undefined>()
  const [infoLoading, setInfoLoading] = useState(false)
  const [infoReady, setInfoReady] = useState(false)
  const [infoError, setInfoError] = useState('')

  const [charts, setCharts] = useState<RespEventChartItem[]>([])
  const [chartsLoading, setChartsLoading] = useState(false)
  const [chartsError, setChartsError] = useState('')

  const [ranking, setRanking] = useState<RespRankingEventItem[]>([])
  const [rankingLoading, setRankingLoading] = useState(false)
  const [rankingError, setRankingError] = useState('')

  const [playerChartScores, setPlayerChartScores] = useState<
    Record<number, Record<number, EventChartPlayerScore>>
  >({})
  // 后端 ?withCharts=1 内联的单图成绩；非空时跳过逐图 /ranking/list 反查。
  const [inlineChartScores, setInlineChartScores] = useState<
    Record<string, Record<string, RespEventChartScore>> | null
  >(null)
  const [availableChartIds, setAvailableChartIds] = useState<number[]>([])

  useEffect(() => {
    if (!eventId) {
      setInfo(undefined)
      setInfoReady(false)
      setCharts([])
      setRanking([])
      setPlayerChartScores({})
      setInlineChartScores(null)
      setAvailableChartIds([])
      setInfoError(t('events.detail.error.missing'))
      setChartsError(t('events.detail.error.missing'))
      setRankingError(t('events.detail.error.missing'))
      return
    }

    let cancelled = false
    setInfo(undefined)
    setInfoReady(false)
    setRanking([])
    setPlayerChartScores({})
    setAvailableChartIds([])
    setInfoLoading(true)
    setChartsLoading(true)
    setRankingLoading(true)
    setInfoError('')
    setChartsError('')
    setRankingError('')

    const loadEventCharts = () => {
      fetchEventCharts({ eid: eventId })
        .then((resp) => {
          if (cancelled) return
          if (resp.code !== 0 || !resp.data) {
            setChartsError(t('events.detail.charts.error'))
            setCharts([])
          } else {
            setCharts(resp.data)
          }
        })
        .catch((err) => {
          console.error(err)
          if (!cancelled) setChartsError(t('events.detail.charts.error'))
        })
        .finally(() => {
          if (!cancelled) setChartsLoading(false)
        })
    }

    const scanEventInfo = async () => {
      try {
        // Phase 2 聚合：一次拿活动元信息 + 活动谱面，替代最多 10 次翻页 + 单图请求。
        try {
          const detail = await fetchEventDetail({ eid: eventId })
          if (cancelled) return
          if (detail.code === 0 && detail.data?.event && Array.isArray(detail.data.charts)) {
            setInfo(detail.data.event)
            setCharts(detail.data.charts)
            setChartsLoading(false)
            return
          }
        } catch {
          // 上游暂不支持 /event/detail 时静默回退到旧路径。
        }

        let from: number | undefined = 0
        let found: RespStoreEventItem | undefined
        let hasError = false

        for (let attempt = 0; attempt < 10 && !found; attempt++) {
          const resp = await fetchStoreEvents({ active: 0, from })
          if (cancelled) return
          if (resp.code !== 0 || !resp.data) {
            hasError = true
            break
          }
          found = resp.data.find((item) => item.eid === eventId)
          if (found || !resp.hasMore || resp.next === undefined) break
          from = resp.next
        }

        if (cancelled) return
        if (found) {
          setInfo(found)
        } else {
          setInfo(undefined)
          setInfoError(
            hasError ? t('events.error.fetch') : t('events.detail.error.notFound')
          )
        }
        loadEventCharts()
      } catch (err) {
        console.error(err)
        if (!cancelled) setInfoError(t('events.error.network'))
        loadEventCharts()
      } finally {
        if (!cancelled) {
          setInfoLoading(false)
          setInfoReady(true)
        }
      }
    }

    scanEventInfo()

    return () => {
      cancelled = true
    }
  }, [eventId, t])

  const rankingEventId = info?.scoreId ?? info?.scoreID ?? eventId

  usePageAmbient({
    imageUrl: info?.cover ? coverUrl(info.cover) : undefined,
    tone: 'event',
  })

  useEffect(() => {
    if (!infoReady || !rankingEventId) return
    let cancelled = false
    setRankingLoading(true)
    setRankingError('')

    fetchEventRanking({ eid: rankingEventId, withCharts: 1 })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setRankingError(t('events.detail.ranking.error'))
          setRanking([])
          setInlineChartScores(null)
        } else {
          seedPlayerBanners(resp.data)
          setRanking(resp.data ?? [])
          setInlineChartScores(
            resp.charts && Object.keys(resp.charts).length > 0 ? resp.charts : null
          )
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) {
          setRankingError(t('events.detail.ranking.error'))
          setInlineChartScores(null)
        }
      })
      .finally(() => {
        if (!cancelled) setRankingLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [infoReady, rankingEventId, t])

  const rankedUids = useMemo(
    () =>
      Array.from(
        new Set(ranking.filter((row) => row.uid > 0).map((row) => row.uid))
      ),
    [ranking]
  )

  const breakdownTargets = useMemo(
    () => charts.slice(0, MAX_EVENT_BREAKDOWN_CHARTS),
    [charts]
  )
  const targetCidsKey = breakdownTargets.map((c) => c.cid).join(',')
  const rankedUidsKey = rankedUids.join(',')

  useEffect(() => {
    setPlayerChartScores({})
    setAvailableChartIds([])
    if (breakdownTargets.length === 0 || rankedUids.length === 0) return

    let cancelled = false
    const controller = new AbortController()
    const uidSet = new Set(rankedUids)
    const nextScores: Record<number, Record<number, EventChartPlayerScore>> = {}
    const liveCids = new Set<number>()
    let matchedCount = 0

    // Phase 2：后端一次返回 uid -> cid 成绩，直接消费，0 次逐图反查。
    if (inlineChartScores && Object.keys(inlineChartScores).length > 0) {
      for (const [uidText, byCid] of Object.entries(inlineChartScores)) {
        const uid = Number(uidText)
        if (!uidSet.has(uid)) continue
        for (const [cidText, entry] of Object.entries(byCid)) {
          const cid = Number(cidText)
          if (!cid || !entry) continue
          if (!nextScores[uid]) nextScores[uid] = {}
          // 注意后端 grade 是 M 评级(0..5)，不是名次，不能塞进 EventChartPlayerScore.rank。
          nextScores[uid][cid] = {
            cid,
            score: entry.score,
            acc: entry.acc,
            combo: entry.combo,
            fc: entry.fc,
            rank: entry.ranking,
            judge: entry.judge,
            mod: entry.mod,
            best: entry.best,
            cool: entry.cool,
            good: entry.good,
            miss: entry.miss,
          }
          liveCids.add(cid)
          matchedCount += 1
        }
      }
      if (matchedCount > 0) {
        setPlayerChartScores(nextScores)
        setAvailableChartIds(
          breakdownTargets.filter((c) => liveCids.has(c.cid)).map((c) => c.cid)
        )
      }
      return
    }

    const queue = [...breakdownTargets]
    const worker = async () => {
      while (queue.length > 0 && !cancelled) {
        const chart = queue.shift()
        if (!chart) break
        try {
          const resp = await fetchRankingList(
            { cid: chart.cid, pro: 0, order: 0 },
            { priority: 'low', signal: controller.signal }
          )
          if (cancelled) return
          if (resp.code === 0 && Array.isArray(resp.data) && resp.data.length > 0) {
            liveCids.add(chart.cid)
            for (let i = 0; i < resp.data.length; i++) {
              const entry = resp.data[i]
              if (!uidSet.has(entry.uid)) continue
              if (!nextScores[entry.uid]) nextScores[entry.uid] = {}
              if (nextScores[entry.uid][chart.cid]) continue
              nextScores[entry.uid][chart.cid] = {
                cid: chart.cid,
                score: entry.score,
                acc: entry.acc,
                combo: entry.combo,
                fc: entry.fc,
                rank: entry.ranking ?? i + 1,
                judge: entry.judge,
                mod: entry.mod,
                best: entry.best,
                cool: entry.cool,
                good: entry.good,
                miss: entry.miss,
              }
              matchedCount += 1
            }
          }
        } catch {
          // Ignore aborted or unavailable chart ranking lookups
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(BREAKDOWN_CONCURRENCY, breakdownTargets.length) },
      () => worker()
    )

    Promise.all(workers).then(() => {
      if (cancelled) return
      if (matchedCount > 0) {
        setPlayerChartScores(nextScores)
        setAvailableChartIds(
          breakdownTargets.filter((c) => liveCids.has(c.cid)).map((c) => c.cid)
        )
      }
    })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [targetCidsKey, rankedUidsKey, inlineChartScores]) // eslint-disable-line react-hooks/exhaustive-deps

  const breakdownCharts = useMemo<EventChartSummaryItem[]>(() => {
    if (availableChartIds.length === 0) return []
    const allowed = new Set(availableChartIds)
    return breakdownTargets
      .filter((c) => allowed.has(c.cid))
      .map((c) => ({
        cid: c.cid,
        title: c.title,
        version: c.version,
        level: c.level,
        cover: c.cover,
        mode: c.mode,
      }))
  }, [availableChartIds, breakdownTargets])

  const formatDate = (ts?: string | number) => {
    const parsed = parseEventDate(ts)
    return parsed ? parsed.toLocaleDateString() : t('events.time.unknown')
  }

  const status = buildEventStatus(info?.start, info?.end)

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <BackLink fallback="/score/event" fallbackLabel={t('nav.events')} />
          {canManage && eventId && (
            <div className="detail-crumb-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Link href={`/score/event/edit?eid=${eventId}`} className="btn-white btn-sm">
                {t('events.edit.open')}
              </Link>
            </div>
          )}
        </div>

        {infoError ? (
          <div className="clarity-notice is-error">{infoError}</div>
        ) : (
          <div className="detail-hero-card">
            <div className="detail-banner-strip">
              <img
                src={coverUrl(info?.cover)}
                alt={info?.name ?? t('events.eyebrow')}
                referrerPolicy="no-referrer"
              />
              <div className="detail-banner-scrim">
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span className="pill-tag is-ink">{t(`events.status.${status}`)}</span>
                  <span className="pill-tag">{t(getEventTypeKey(info?.type))}</span>
                  {eventId && <span className="pill-tag mono">#{eventId}</span>}
                </div>
              </div>
            </div>

            <div className="detail-hero-body is-single">
              {infoLoading ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="skel-block" style={{ inlineSize: '50%', blockSize: 28 }} />
                  <div className="skel-block" style={{ inlineSize: '34%', blockSize: 14 }} />
                </div>
              ) : (
                <div>
                  <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)' }}>
                    {info?.name ?? t('events.name.untitled')}
                  </h1>
                  <p className="num" style={{ fontSize: 14, color: 'var(--ink-500)', marginBlockStart: 6 }}>
                    {formatDate(info?.start)} — {formatDate(info?.end)}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Event Charts */}
      <section className="section-block">
        <div className="section-bar">
          <h2>{t('events.detail.charts.title')}</h2>
        </div>

        {chartsError && <div className="clarity-notice is-error">{chartsError}</div>}

        {chartsLoading ? (
          <BeatmapSkeletonGrid count={4} />
        ) : charts.length === 0 ? (
          <div className="empty-state">
            <p>{t('events.detail.charts.empty')}</p>
          </div>
        ) : (
          <div className="beatmap-grid stagger-list">
            {charts.map((c) => {
              const badge = chartTypeBadge(c.type)
              const versionText = (c.version ?? '').trim()
              const hasLevelInVersion =
                typeof c.level === 'number' &&
                Number.isFinite(c.level) &&
                c.level > 0 &&
                new RegExp(`(?:^|[^a-z0-9])lv\\.?\\s*${c.level}(?!\\d)`, 'i').test(versionText)
              const showLevelPill =
                typeof c.level === 'number' &&
                Number.isFinite(c.level) &&
                c.level > 0 &&
                !hasLevelInVersion
              return (
                <Link
                  key={c.cid}
                  href={`/chart/${c.cid}`}
                  className="bm-card stagger-item"
                >
                  <BeatmapCardBg
                    bg={pickBeatmapBgUrl(c as Record<string, unknown>)}
                    cover={coverUrl(c.cover)}
                  />
                  <div className="bm-thumb">
                    <img
                      src={coverUrl(c.cover)}
                      alt={c.title ?? ''}
                      width={92}
                      height={92}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="bm-body">
                    <div className="bm-title">{c.title || `#${c.cid}`}</div>
                    <div className="bm-sub">{c.artist || '—'}</div>
                    <div className="bm-meta">
                      <span className="pill-tag">
                        <ModeIcon mode={c.mode} size={12} />
                        {formatChartModeLabel({ mode: c.mode, version: versionText })}
                      </span>
                      {versionText && <span className="pill-tag">{versionText}</span>}
                      {showLevelPill && (
                        <span className="pill-tag mono">Lv.{c.level}</span>
                      )}
                      {badge && (
                        <span className={badge.className}>
                          {badge.label}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </section>

      {/* Event Ranking */}
      <section className="section-block">
        <div className="section-bar">
          <h2>{t('events.detail.ranking.title')}</h2>
        </div>

        {rankingError && <div className="clarity-notice is-error">{rankingError}</div>}

        {rankingLoading ? (
          <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="skel-block" style={{ inlineSize: '100%', blockSize: 28 }} />
            <div className="skel-block" style={{ inlineSize: '86%', blockSize: 28 }} />
            <div className="skel-block" style={{ inlineSize: '74%', blockSize: 28 }} />
          </div>
        ) : ranking.length === 0 ? (
          <div className="empty-state">
            <p>{t('events.detail.ranking.empty')}</p>
          </div>
        ) : (
          <RankingBars
            highlightUid={sessionUid}
            podiumBanners
            breakdownCharts={breakdownCharts}
            chartScores={playerChartScores}
            items={ranking.map((row, idx) => ({
              uid: row.uid,
              name: row.username ?? `#${row.uid}`,
              value: row.score ?? 0,
              rank: row.index ?? idx + 1,
            }))}
          />
        )}
      </section>
    </>
  )
}

export default EventDetailPage
