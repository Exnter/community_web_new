import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n, t as i18nT } from '../../i18n'
import { showNotify } from '../../lib/notify'
import Error404 from '../errors/Error404'
import { ModIcons, decodeModKeys } from '../../components/ModIcons'
import AvatarImage from '../../components/AvatarImage'
import ModeIcon from '../../components/ModeIcon'
import { RankBoardSkeletonRows } from '../../components/Skeletons'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import { useLoad } from '../../lib/useLoad'
import { fetchScorePage, operateScore } from '../../network/pageContent'
import { avatarUidUrl, avatarUrl, coverUrl, modeLabel } from '../../utils/formatters'
import { asString as s, num as n, asArray, floatFormat } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import type { WebResp } from '../../network/pageBase'
import { vt } from '../../utils/v3Text'
import { ct } from '../../utils/clarityText'
import { parsePositiveIntId } from '../../utils/security'
import { formatGradePill, normalizeJudgeLevel, resolveMGrade } from '../../utils/scoreGrade'
import { scoreOperationErrorKey, SCORE_OP_FALLBACK_KEY } from './scoreMessages'

type ScoreData = {
  chart: Rec
  list: Rec[]
  backId: string
  isAdmin: boolean
  total: number
}
const FALLBACK: ScoreData = { chart: {}, list: [], backId: '', isAdmin: false, total: 1 }

const parseOptionalNum = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined
  const parsed = Number(v)
  return Number.isFinite(parsed) ? parsed : undefined
}

export default function ScorePage() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: sessionUid } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const { replace } = useRouter()
  const { pathname, search } = useLocation()
  const m = pathname.match(/^\/score\/(\d+)\/?$/)
  const chartId = parsePositiveIntId(m?.[1]) ?? 0
  // 这里的分段是判定模式：常规（iOS/Android, pro=0）与 Pro（Windows & Mac, pro=1），默认常规。
  // /api/score/chart 仍按 from 过滤平台：常规=2、Pro=0。
  const qPro = new URLSearchParams(search).get('pro')
  const normalizedPro: 0 | 1 = qPro === '1' ? 1 : 0
  const from = normalizedPro === 1 ? 0 : 2

  const [page, setPage] = useState(1)
  const pageSizeRef = useRef<number>(20)

  useEffect(() => {
    setPage(1)
  }, [chartId, normalizedPro])

  const { data, loading, reload } = useLoad<ScoreData>(
    async () => {
      if (chartId <= 0) return FALLBACK
      const res = (await fetchScorePage(chartId, page, from)) as Rec
      const d: Rec =
        res?.data && !Array.isArray(res.data) && typeof res.data === 'object'
          ? (res.data as Rec)
          : {}
      const list = asArray<Rec>(d.data ?? d.list ?? d.items ?? res.data ?? res.list ?? res)
      // 上游 Phase 1 已内联 banner（未设为空串），预置后榜单不再逐条点查 /player/info
      seedPlayerBanners(list)
      if (page === 1 && list.length > 0) {
        pageSizeRef.current = list.length
      }
      return {
        chart: (d.chart ?? res.chart ?? {}) as Rec,
        list,
        backId: s(d.back_id ?? res.back_id),
        isAdmin: Boolean(d.isAdmin ?? res.isAdmin),
        total: Math.max(1, n(d.total ?? res.total, 1)),
      }
    },
    [chartId, page, from],
    FALLBACK,
  )

  const chart = data.chart
  const song: Rec = (chart.song ?? {}) as Rec
  const chartHref = `/chart/${data.backId || chartId}`

  useEffect(() => {
    document.title = `${s(song.title) || t('Ranking')} · Malody V`
  }, [song.title, t])

  const formatRelTime = useCallback(
    (ts?: number, fallbackStr?: string) => {
      if (ts && Number.isFinite(ts) && ts > 0) {
        const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - ts)
        const mins = Math.floor(diffSec / 60)
        if (mins <= 1) return t('chart.ranking.time.justNow')
        if (mins < 60) return t('chart.ranking.time.withinHour')
        const hours = Math.floor(mins / 60)
        if (hours < 24) return t('chart.ranking.time.withinDay')
        const days = Math.floor(hours / 24)
        if (days < 7) return t('chart.ranking.time.withinWeek')
        if (days < 30) return t('chart.ranking.time.withinMonth')
        return t('chart.ranking.time.days', { value: days })
      }
      return fallbackStr || '—'
    },
    [t],
  )

  const top3Uids = useMemo(() => {
    if (page !== 1) return []
    return data.list
      .slice(0, 3)
      .map((item) => {
        const u: Rec = (item.user ?? item) as Rec
        return n(item.user_id ?? item.uid ?? u.id, 0)
      })
      .filter((uid) => uid > 0)
  }, [data.list, page])

  const {
    handleRowPointerEnter,
    handleRowPointerLeave,
    getRowBannerState,
    markBannerLoaded,
    markBannerFailed,
  } = usePlayerBanners(top3Uids, 220)

  const notifyScoreError = (res?: WebResp): boolean => {
    const key = scoreOperationErrorKey(res?.code)
    if (!key) return false
    showNotify(i18nT(key), 'err')
    return true
  }

  const clearAll = async () => {
    if (!data.isAdmin || chartId <= 0) return
    const ok = await confirm({
      title: t('Clear All Records'),
      message: 'Clear all scores on this chart? This cannot be undone.',
      confirmLabel: t('Confirm'),
      danger: true,
    })
    if (!ok) return
    try {
      const res = await operateScore({ chart_id: chartId, type: 'clear' })
      if (notifyScoreError(res)) return
      toast('Cleared', 'success')
      reload()
    } catch {
      toast(t(SCORE_OP_FALLBACK_KEY), 'error')
    }
  }

  const deleteMy = async () => {
    if (!isLoggedIn || chartId <= 0) return
    const ok = await confirm({
      title: vt(lang, 'chart.action.deleteScoreConfirmTitle'),
      message: vt(lang, 'chart.action.deleteScoreConfirmMsg'),
      confirmLabel: vt(lang, 'chart.action.deleteMyScore'),
      danger: true,
    })
    if (!ok) return
    try {
      const res = await operateScore({ chart_id: chartId, from, type: 'delmy' })
      if (notifyScoreError(res)) return
      toast(vt(lang, 'chart.action.deleteScoreOk'), 'success')
      reload()
    } catch {
      toast(t(SCORE_OP_FALLBACK_KEY), 'error')
    }
  }

  const pageSize = Math.max(1, pageSizeRef.current)

  if (chartId <= 0) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={chartHref}
            fallbackLabel={vt(lang, 'talk.chart.back')}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isLoggedIn && (
              <button type="button" className="btn-danger-soft" onClick={() => void deleteMy()}>
                {vt(lang, 'chart.action.deleteMyScore')}
              </button>
            )}
            {data.isAdmin && (
              <button type="button" className="btn-danger-soft" onClick={() => void clearAll()}>
                {t('Clear All Records')}
              </button>
            )}
          </div>
        </div>

        <div className="page-head-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {song.cover && (
              <Link href={chartHref} style={{ flex: 'none', display: 'block' }}>
                <img
                  src={coverUrl(s(song.cover_url ?? song.cover))}
                  alt={s(song.title)}
                  style={{ inlineSize: 64, blockSize: 64, borderRadius: 14, objectFit: 'cover', display: 'block' }}
                  referrerPolicy="no-referrer"
                />
              </Link>
            )}
            <div>
              <h1>
                <Link href={chartHref} style={{ color: 'inherit', textDecoration: 'none' }}>
                  {s(song.title) || `Chart #${chartId}`}
                </Link>
              </h1>
              <p className="page-head-sub" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill-tag">
                  <ModeIcon mode={n(chart.mode, 0)} size={12} />
                  {modeLabel(n(chart.mode, 0))}
                </span>
                <span>{s(chart.version)}</span>
                {song.artist && <span>· {s(song.artist)}</span>}
              </p>
            </div>
          </div>
        </div>

        <div className="v3-chip-row">
          <button
            type="button"
            className="chip"
            aria-pressed={normalizedPro === 0}
            onClick={() => {
              setPage(1)
              replace(`/score/${chartId}`)
            }}
          >
            {ct(lang, 'chart.ranking.default')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={normalizedPro === 1}
            onClick={() => {
              setPage(1)
              replace(`/score/${chartId}?pro=1`)
            }}
          >
            {ct(lang, 'chart.ranking.pro')}
          </button>
        </div>
      </section>

      <section className="section-block">
        <div className="table-scroll">
          <div
            className="rank-board rank-board-chart"
            data-lang={lang}
            role="table"
            aria-label={t('chart.tab.ranking')}
          >
            <div className="rank-board-head" role="row">
              <div className="rank-head-col" role="columnheader">#</div>
              <div className="rank-head-col" role="columnheader">{t('chart.ranking.player')}</div>
              <div className="rank-head-col is-num" role="columnheader">MOD</div>
              <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.level')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.score')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.acc')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.combo')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.time')}</div>
            </div>

            <div className="rank-board-body" role="rowgroup">
              {loading ? (
                <RankBoardSkeletonRows rows={8} cols={8} />
              ) : data.list.length === 0 ? (
                <div className="rank-board-empty">{t('No Score Currently')}</div>
              ) : (
                data.list.map((item: Rec, idx: number) => {
                  const u: Rec = (item.user ?? item) as Rec
                  const uid = n(item.user_id ?? item.uid ?? u.id, 0)
                  const name = s(u.username ?? item.username) || `UID ${uid}`
                  const rankNo = parseOptionalNum(item.ranking) ?? (page - 1) * pageSize + idx + 1
                  const isTop3 = rankNo <= 3
                  const isMe = Boolean(sessionUid && uid > 0 && uid === sessionUid)

                  const scoreNum = parseOptionalNum(item.score)
                  const accNum = parseOptionalNum(item.acc)
                  const comboNum = parseOptionalNum(item.combo)
                  const isFc = Boolean(item.fc ?? item.full_combo ?? item.fullcombo)

                  const bestNum = parseOptionalNum(item.best)
                  const coolNum = parseOptionalNum(item.cool)
                  const goodNum = parseOptionalNum(item.good)
                  const missNum = parseOptionalNum(item.miss)
                  const hasCounts =
                    bestNum !== undefined ||
                    coolNum !== undefined ||
                    goodNum !== undefined ||
                    missNum !== undefined

                  const validJudge = normalizeJudgeLevel(item.judge)
                  const mGrade = resolveMGrade({
                    rank: item.rank,
                    acc: accNum,
                    best: bestNum,
                    cool: coolNum,
                    good: goodNum,
                    miss: missNum,
                    fc: isFc,
                  })
                  const gradeText = formatGradePill(validJudge, mGrade)
                  const isTopGrade = mGrade === 'M5'

                  const modVal = item.mod ?? item.mods
                  const modKeys = decodeModKeys(modVal)
                  const hasModField = modVal !== undefined && modVal !== null
                  const hasTooltip = hasCounts || hasModField
                  const timeNum = parseOptionalNum(item.time)
                  const timeStr = s(item.time_str)
                  const timeTitle =
                    timeStr ||
                    (timeNum && timeNum > 0 ? new Date(timeNum * 1000).toLocaleString() : undefined)

                  const avatarSrc = s(u.avatar)
                    ? avatarUrl(s(u.avatar), uid, isTop3 ? 128 : 64)
                    : uid > 0
                      ? avatarUidUrl(uid)
                      : undefined

                  const banner =
                    uid > 0 ? getRowBannerState(uid, isTop3) : { url: null, visible: false }

                  return (
                    <div
                      key={`${uid}-${rankNo}-${idx}`}
                      role="row"
                      data-rank={rankNo}
                      data-uid={uid || undefined}
                      className={[
                        'rank-row',
                        isTop3 ? 'is-top3' : '',
                        isMe ? 'is-me' : '',
                        banner.visible ? 'has-banner' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onPointerEnter={(ev) => {
                        if (uid > 0) handleRowPointerEnter(uid, isTop3, ev.pointerType)
                      }}
                      onPointerLeave={() => {
                        if (uid > 0) handleRowPointerLeave(uid)
                      }}
                    >
                      {banner.url && (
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

                      <div className="rank-cell-col" role="cell">
                        <span
                          className={`rank-circle${rankNo === 1 ? ' is-top' : ''}${isTop3 ? ' is-podium' : ''}`}
                        >
                          {rankNo}
                        </span>
                      </div>

                      <div className="rank-cell-col" role="cell">
                        <div className="table-player-cell">
                          <AvatarImage
                            src={avatarSrc}
                            seed={uid || name}
                            alt={name}
                            className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                            width={isTop3 ? 52 : 28}
                            height={isTop3 ? 52 : 28}
                          />
                          {uid > 0 ? (
                            <Link
                              href={`/player/${uid}`}
                              className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}
                            >
                              {name}
                            </Link>
                          ) : (
                            <span className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}>
                              {name}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="rank-cell-col is-num rank-mod-cell" role="cell">
                        {modKeys.length > 0 && <ModIcons value={modVal} size={24} />}
                      </div>

                      <div className="rank-cell-col is-num" role="cell">
                        <div className="grade-cell" tabIndex={hasTooltip ? 0 : undefined}>
                          {validJudge !== undefined && (
                            <span className={`judge-dot is-j${validJudge}`} />
                          )}
                          <span className={`pill-tag${isTopGrade ? ' is-ink' : ''}`}>
                            {gradeText}
                          </span>
                          {hasTooltip && (
                            <div className="grade-tooltip mono">
                              {hasCounts && (
                                <div>
                                  B:{bestNum ?? 0} · C:{coolNum ?? 0} · G:{goodNum ?? 0} · M:{missNum ?? 0}
                                </div>
                              )}
                              {hasModField && (
                                <ModIcons
                                  value={modVal}
                                  size={15}
                                  showLabels
                                  variant="tooltip"
                                  none
                                  noneLabel={t('chart.ranking.mod.none')}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="rank-cell-col is-num table-score-val" role="cell">
                        {scoreNum !== undefined ? scoreNum.toLocaleString() : '—'}
                      </div>

                      <div className="rank-cell-col is-num" role="cell">
                        {accNum !== undefined ? `${floatFormat(accNum, 2)}%` : '—'}
                      </div>

                      <div className="rank-cell-col is-num table-combo-cell" role="cell">
                        <span style={{ fontWeight: isFc ? 700 : 400 }}>
                          {comboNum !== undefined ? comboNum.toLocaleString() : 0}x
                        </span>
                        {isFc && (
                          <span className="pill-tag is-ink" style={{ marginInlineStart: 6 }}>
                            FC
                          </span>
                        )}
                      </div>

                      <div
                        className="rank-cell-col is-num table-time-cell"
                        role="cell"
                        title={timeTitle}
                      >
                        {formatRelTime(timeNum, timeStr)}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {data.total > 1 && !loading && (
          <div className="v3-pager">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {vt(lang, 'talk.inbox.prev')}
            </button>
            <span className="v3-pager-info num">
              {page} / {data.total}
            </span>
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page >= data.total}
              onClick={() => setPage((p) => Math.min(data.total, p + 1))}
            >
              {vt(lang, 'talk.inbox.next')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
