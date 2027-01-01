import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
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
import ScoreGradeBadge from '../../components/ScoreGradeBadge'
import AvatarImage from '../../components/AvatarImage'
import ModeIcon from '../../components/ModeIcon'
import FloatingPageRail from '../../components/FloatingPageRail'
import LoadMoreButton from '../../components/LoadMoreButton'
import { RankBoardSkeletonRows } from '../../components/Skeletons'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import { useAdaptiveInfiniteScroll, type AdaptiveLoadPlan } from '../../hooks/useAdaptiveInfiniteScroll'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'

type ScorePageSnapshot = {
  meta: ScoreMeta
  pages: LoadedScorePage[]
  visiblePage: number
  pageSize: number
}
import { fetchScorePage, operateScore } from '../../network/pageContent'
import { avatarUidUrl, avatarUrl, coverUrl } from '../../utils/formatters'
import { formatChartModeLabel } from '../../utils/chartMode'
import { asString as s, num as n, asArray, floatFormat } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import type { WebResp } from '../../network/pageBase'
import { vt } from '../../utils/v3Text'
import { ct } from '../../utils/clarityText'
import { parsePositiveIntId } from '../../utils/security'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import { formatGradePill, normalizeJudgeLevel, resolveMGrade } from '../../utils/scoreGrade'
import { scoreOperationErrorKey, SCORE_OP_FALLBACK_KEY } from './scoreMessages'

type ScoreMeta = {
  chart: Rec
  backId: string
  isAdmin: boolean
  total: number
}
type LoadedScorePage = {
  page: number
  items: Rec[]
}
const EMPTY_META: ScoreMeta = { chart: {}, backId: '', isAdmin: false, total: 1 }

const parseOptionalNum = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined
  const parsed = Number(v)
  return Number.isFinite(parsed) ? parsed : undefined
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const parseScoreResponse = (res: Rec) => {
  const d: Rec =
    res?.data && !Array.isArray(res.data) && typeof res.data === 'object'
      ? (res.data as Rec)
      : {}
  const list = asArray<Rec>(d.data ?? d.list ?? d.items ?? res.data ?? res.list ?? res)
  // 上游 Phase 1 已内联 banner（未设为空串），预置后榜单不再逐条点查 /player/info
  seedPlayerBanners(list)
  return {
    list,
    meta: {
      chart: (d.chart ?? res.chart ?? {}) as Rec,
      backId: s(d.back_id ?? res.back_id),
      isAdmin: Boolean(d.isAdmin ?? res.isAdmin),
      total: Math.max(1, n(d.total ?? res.total, 1)),
    } as ScoreMeta,
  }
}

export default function ScorePage() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: sessionUid } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const { navigate, replace, isRestoringBack } = useRouter()
  const { pathname, search } = useLocation()
  const m = pathname.match(/^\/score\/(\d+)\/?$/)
  const chartId = parsePositiveIntId(m?.[1]) ?? 0
  // 这里的分段是判定模式：常规（iOS/Android, pro=0）与 Pro（Windows & Mac, pro=1），默认常规。
  // /api/score/chart 仍按 from 过滤平台：常规=2、Pro=0。
  const sp = new URLSearchParams(search)
  const qPro = sp.get('pro')
  const normalizedPro: 0 | 1 = qPro === '1' ? 1 : 0
  const from = normalizedPro === 1 ? 0 : 2
  const initialPageParam = Math.max(1, n(sp.get('page'), 1))

  const snapKey = `score-page:${chartId}:${from}:${initialPageParam}`
  const initialSnap = useMemo(() => {
    if (!isRestoringBack || chartId <= 0) return undefined
    const snap = readPageSnapshot<ScorePageSnapshot>(snapKey)
    return snap && snap.pages.length > 0 ? snap : undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [meta, setMeta] = useState<ScoreMeta>(() => initialSnap?.meta ?? EMPTY_META)
  const [pages, setPages] = useState<LoadedScorePage[]>(() => initialSnap?.pages ?? [])
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadingPrev, setLoadingPrev] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [visiblePage, setVisiblePage] = useState(() => initialSnap?.visiblePage ?? initialPageParam)
  const [resetNonce, setResetNonce] = useState(0)

  const pageSizeRef = useRef<number>(initialSnap?.pageSize ?? 25)
  const restoredSigRef = useRef<string | null>(initialSnap ? `${chartId}|${from}` : null)
  const reqTokenRef = useRef(0)
  const inFlightMoreRef = useRef(false)
  const pagesRef = useRef<LoadedScorePage[]>([])
  const totalRef = useRef<number>(1)
  const boardBodyRef = useRef<HTMLDivElement | null>(null)

  pagesRef.current = pages
  totalRef.current = meta.total

  const loadFromPage = useCallback(
    async (targetPage: number, opts?: { scrollTop?: boolean }) => {
      const safePage = Math.max(1, Math.trunc(targetPage))
      const token = ++reqTokenRef.current
      inFlightMoreRef.current = false
      setLoading(true)
      setLoadingMore(false)
      setLoadingPrev(false)
      setLoadMoreError(false)
      setVisiblePage(safePage)

      if (opts?.scrollTop && typeof window !== 'undefined') {
        window.scrollTo({
          top: 0,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        })
      }

      if (chartId <= 0) {
        setMeta(EMPTY_META)
        setPages([])
        setLoading(false)
        return
      }

      try {
        const res = (await fetchScorePage(chartId, safePage, from)) as Rec
        if (token !== reqTokenRef.current) return
        const parsed = parseScoreResponse(res)
        if (safePage === 1 && parsed.list.length > 0) {
          pageSizeRef.current = parsed.list.length
        }
        setMeta(parsed.meta)
        setPages([{ page: safePage, items: parsed.list }])
        setVisiblePage(Math.min(safePage, parsed.meta.total))
        setResetNonce((v) => v + 1)
      } catch {
        if (token !== reqTokenRef.current) return
        setPages([])
      } finally {
        if (token === reqTokenRef.current) {
          setLoading(false)
        }
      }
    },
    [chartId, from],
  )

  useEffect(() => {
    const sig = `${chartId}|${from}`
    if (restoredSigRef.current !== null && restoredSigRef.current === sig) {
      return
    }
    restoredSigRef.current = null
    void loadFromPage(initialPageParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartId, from])

  useEffect(() => {
    if (loading || pages.length === 0 || chartId <= 0) return
    writePageSnapshot<ScorePageSnapshot>(snapKey, {
      meta,
      pages,
      visiblePage,
      pageSize: pageSizeRef.current,
    })
  }, [snapKey, chartId, meta, pages, visiblePage, loading])

  const loadMorePages = useCallback(
    async (plan?: AdaptiveLoadPlan) => {
      if (chartId <= 0 || inFlightMoreRef.current) return
      const currentPages = pagesRef.current
      if (currentPages.length === 0) return
      const lastPage = currentPages[currentPages.length - 1].page
      if (lastPage >= totalRef.current) return

      const token = reqTokenRef.current
      const pagesToFetch = Math.max(1, Math.min(plan?.pages ?? 1, 2))
      inFlightMoreRef.current = true
      setLoadingMore(true)
      setLoadMoreError(false)

      try {
        let cursor = lastPage
        let latestTotal = totalRef.current
        const appended: LoadedScorePage[] = []

        for (let step = 0; step < pagesToFetch; step += 1) {
          const nextPage = cursor + 1
          if (nextPage > latestTotal) break
          const res = (await fetchScorePage(chartId, nextPage, from)) as Rec
          if (token !== reqTokenRef.current) return
          const parsed = parseScoreResponse(res)
          latestTotal = parsed.meta.total
          totalRef.current = latestTotal
          setMeta((prev) => ({
            ...prev,
            total: parsed.meta.total,
            isAdmin: prev.isAdmin || parsed.meta.isAdmin,
            backId: prev.backId || parsed.meta.backId,
          }))
          if (parsed.list.length === 0) break
          appended.push({ page: nextPage, items: parsed.list })
          cursor = nextPage
        }

        if (token !== reqTokenRef.current) return
        if (appended.length > 0) {
          setPages((prev) => {
            const seen = new Set(prev.map((p) => p.page))
            const fresh = appended.filter((p) => !seen.has(p.page))
            return fresh.length > 0 ? [...prev, ...fresh] : prev
          })
        }
      } catch {
        if (token !== reqTokenRef.current) return
        setLoadMoreError(true)
      } finally {
        if (token === reqTokenRef.current) {
          inFlightMoreRef.current = false
          setLoadingMore(false)
        }
      }
    },
    [chartId, from],
  )

  const handleLoadPrevPage = useCallback(async () => {
    const currentPages = pagesRef.current
    if (chartId <= 0 || loadingPrev || currentPages.length === 0) return
    const firstPage = currentPages[0].page
    if (firstPage <= 1) return

    const token = reqTokenRef.current
    const prevPage = firstPage - 1
    setLoadingPrev(true)
    try {
      const res = (await fetchScorePage(chartId, prevPage, from)) as Rec
      if (token !== reqTokenRef.current) return
      const parsed = parseScoreResponse(res)
      if (prevPage === 1 && parsed.list.length > 0) {
        pageSizeRef.current = parsed.list.length
      }
      setMeta((prev) => ({ ...prev, total: parsed.meta.total }))
      setPages((prev) =>
        prev.some((p) => p.page === prevPage)
          ? prev
          : [{ page: prevPage, items: parsed.list }, ...prev],
      )
      setVisiblePage(prevPage)
    } catch {
      toast(t(SCORE_OP_FALLBACK_KEY), 'error')
    } finally {
      if (token === reqTokenRef.current) setLoadingPrev(false)
    }
  }, [chartId, from, loadingPrev, t, toast])

  const handleJumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalRef.current, Math.trunc(targetPage)))
      const loaded = pagesRef.current
      if (loaded.length === 1 && loaded[0].page === clamped) {
        if (typeof window !== 'undefined') {
          window.scrollTo({
            top: 0,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          })
        }
        return
      }
      if (loaded.some((p) => p.page === clamped) && boardBodyRef.current) {
        const marker = boardBodyRef.current.querySelector<HTMLElement>(
          `[data-score-page="${clamped}"]`,
        )
        if (marker) {
          const top = Math.max(0, marker.getBoundingClientRect().top + window.scrollY - 96)
          window.scrollTo({
            top,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          })
          setVisiblePage(clamped)
          return
        }
      }
      void loadFromPage(clamped, { scrollTop: true })
    },
    [loadFromPage],
  )

  const startPage = pages.length > 0 ? pages[0].page : 1
  const lastLoadedPage = pages.length > 0 ? pages[pages.length - 1].page : 0
  const hasMore = pages.length > 0 && lastLoadedPage < meta.total

  const { sentinelRef } = useAdaptiveInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    paused: loadMoreError,
    baseBatchSize: pageSizeRef.current,
    maxPages: 2,
    resetKey: `${chartId}|${from}|${resetNonce}`,
    onLoadMore: (plan) => {
      void loadMorePages(plan)
    },
  })

  // Track which loaded page chunk is currently in view so the right-side page pill stays live
  useEffect(() => {
    if (typeof window === 'undefined' || pages.length === 0) return
    let rafId = 0

    const syncVisiblePage = () => {
      rafId = 0
      const body = boardBodyRef.current
      if (!body) return
      const markers = body.querySelectorAll<HTMLElement>('[data-score-page]')
      if (markers.length === 0) return
      const threshold = Math.max(180, window.innerHeight * 0.36)
      let active = Number(markers[0].dataset.scorePage) || startPage
      for (let i = 0; i < markers.length; i += 1) {
        const rect = markers[i].getBoundingClientRect()
        if (rect.top <= threshold) {
          active = Number(markers[i].dataset.scorePage) || active
        } else {
          break
        }
      }
      setVisiblePage((prev) => (prev === active ? prev : active))
    }

    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(syncVisiblePage)
    }

    syncVisiblePage()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [pages, startPage])

  const chart = meta.chart
  const song: Rec = (chart.song ?? {}) as Rec
  const chartHref = `/chart/${meta.backId || chartId}`
  const pageSize = Math.max(1, pageSizeRef.current)

  const flatRows = useMemo(
    () =>
      pages.flatMap((chunk) =>
        chunk.items.map((item, idx) => ({
          pageNum: chunk.page,
          isPageStart: idx === 0,
          item,
          rankNo: parseOptionalNum(item.ranking) ?? (chunk.page - 1) * pageSize + idx + 1,
          idxInPage: idx,
        })),
      ),
    [pages, pageSize],
  )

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
    return flatRows
      .filter((entry) => entry.rankNo <= 3)
      .slice(0, 3)
      .map(({ item }) => {
        const u: Rec = (item.user ?? item) as Rec
        return n(item.user_id ?? item.uid ?? u.id, 0)
      })
      .filter((uid) => uid > 0)
  }, [flatRows])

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

  const notifyScoreError = (res?: WebResp): boolean => {
    const key = scoreOperationErrorKey(res?.code)
    if (!key) return false
    showNotify(i18nT(key), 'err')
    return true
  }

  const clearAll = async () => {
    if (!meta.isAdmin || chartId <= 0) return
    const ok = await confirm({
      title: t('Clear All Records'),
      message: vt(lang, 'score.clearAllConfirm'),
      confirmLabel: t('Confirm'),
      danger: true,
    })
    if (!ok) return
    try {
      const res = await operateScore({ chart_id: chartId, type: 'clear' })
      if (notifyScoreError(res)) return
      toast(vt(lang, 'common.cleared'), 'success')
      void loadFromPage(1)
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
      void loadFromPage(startPage)
    } catch {
      toast(t(SCORE_OP_FALLBACK_KEY), 'error')
    }
  }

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
            {meta.isAdmin && (
              <button type="button" className="btn-danger-soft" onClick={() => void clearAll()}>
                {t('Clear All Records')}
              </button>
            )}
          </div>
        </div>

        <div className="page-head-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, minInlineSize: 0, maxInlineSize: '100%' }}>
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
            <div style={{ minInlineSize: 0, flex: '1 1 auto' }}>
              <h1 style={{ overflowWrap: 'anywhere' }}>
                <Link href={chartHref} style={{ color: 'inherit', textDecoration: 'none' }}>
                  {s(song.title) || `Chart #${chartId}`}
                </Link>
              </h1>
              <p className="page-head-sub" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill-tag">
                  <ModeIcon mode={n(chart.mode, 0)} size={12} />
                  {formatChartModeLabel({ mode: n(chart.mode, 0), version: s(chart.version) })}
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
              if (normalizedPro === 0) void loadFromPage(1, { scrollTop: true })
              else replace(`/score/${chartId}`)
            }}
          >
            {ct(lang, 'chart.ranking.default')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={normalizedPro === 1}
            onClick={() => {
              if (normalizedPro === 1) void loadFromPage(1, { scrollTop: true })
              else replace(`/score/${chartId}?pro=1`)
            }}
          >
            {ct(lang, 'chart.ranking.pro')}
          </button>
        </div>
      </section>

      <section className="section-block score-board-section">
        {!loading && startPage > 1 && (
          <div className="score-prev-bar">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={loadingPrev}
              onClick={() => void handleLoadPrevPage()}
            >
              {loadingPrev && <span className="loading-spinner" aria-hidden="true" />}
              ↑ {ct(lang, 'score.pageJump.loadPrev').replace('{{page}}', String(startPage - 1))}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={loadingPrev}
              onClick={() => void loadFromPage(1, { scrollTop: true })}
            >
              {ct(lang, 'score.pageJump.backFirst')}
            </button>
          </div>
        )}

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

            <div ref={boardBodyRef} className="rank-board-body" role="rowgroup">
              {loading ? (
                <RankBoardSkeletonRows rows={8} cols={8} />
              ) : flatRows.length === 0 ? (
                <div className="rank-board-empty">{t('No Score Currently')}</div>
              ) : (
                flatRows.map(({ pageNum, isPageStart, item, rankNo, idxInPage }) => {
                  const u: Rec = (item.user ?? item) as Rec
                  const uid = n(item.user_id ?? item.uid ?? u.id, 0)
                  const name = s(u.username ?? item.username) || `UID ${uid}`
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
                      key={`${pageNum}-${uid}-${rankNo}-${idxInPage}`}
                      role="row"
                      data-rank={rankNo}
                      data-uid={uid || undefined}
                      data-score-page={isPageStart ? pageNum : undefined}
                      className={[
                        'rank-row',
                        uid > 0 ? 'is-clickable' : '',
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
                      onClick={(ev) => {
                        if (uid > 0) handleInteractiveRowClick(ev, `/player/${uid}`, navigate)
                      }}
                    >
                      {uid > 0 && (
                        <Link
                          href={`/player/${uid}`}
                          className="rank-row-hitarea"
                          tabIndex={-1}
                          aria-hidden="true"
                        />
                      )}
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

                      <div className="rank-cell-col" data-col="rank" role="cell">
                        <span
                          className={`rank-circle${rankNo === 1 ? ' is-top' : ''}${isTop3 ? ' is-podium' : ''}`}
                        >
                          {rankNo}
                        </span>
                      </div>

                      <div className="rank-cell-col" data-col="player" role="cell">
                        <div className="table-player-cell">
                          <AvatarImage
                            src={avatarSrc}
                            seed={uid || name}
                            ringUid={uid}
                            showRing
                            alt={name}
                            className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                            width={isTop3 ? 52 : 28}
                            height={isTop3 ? 52 : 28}
                          />
                          {uid > 0 ? (() => {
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
                                {name}
                              </Link>
                            )
                          })() : (
                            <span className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}>
                              {name}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="rank-cell-col is-num rank-mod-cell" data-col="mod" role="cell">
                        {modKeys.length > 0 && <ModIcons value={modVal} size={24} />}
                      </div>

                      <div className="rank-cell-col is-num" data-col="grade" role="cell">
                        <ScoreGradeBadge
                          hasTooltip={hasTooltip}
                          ariaLabel={`${gradeText} ${t('chart.ranking.level')}`}
                          pill={
                            <>
                              {validJudge !== undefined && (
                                <span className={`judge-dot is-j${validJudge}`} />
                              )}
                              <span className={`pill-tag${isTopGrade ? ' is-ink' : ''}`}>
                                {gradeText}
                              </span>
                            </>
                          }
                          tooltip={
                            hasTooltip ? (
                              <>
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
                              </>
                            ) : undefined
                          }
                        />
                      </div>

                      <div className="rank-cell-col is-num table-score-val" data-col="score" role="cell">
                        {scoreNum !== undefined ? scoreNum.toLocaleString() : '—'}
                      </div>

                      <div className="rank-cell-col is-num" data-col="acc" role="cell">
                        {accNum !== undefined ? `${floatFormat(accNum, 2)}%` : '—'}
                      </div>

                      <div className="rank-cell-col is-num table-combo-cell" data-col="combo" role="cell">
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
                        data-col="time"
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

        {!loading && flatRows.length > 0 && (hasMore || loadingMore) && (
          <div ref={sentinelRef} className="auto-load-sentinel" aria-live="polite">
            {loadingMore ? (
              <div className="auto-load-indicator">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{t('rank.table.loading')}</span>
              </div>
            ) : loadMoreError && hasMore ? (
              <LoadMoreButton
                label={t('rank.table.loadMore')}
                loadingLabel={t('rank.table.loading')}
                loading={false}
                onClick={() => {
                  setLoadMoreError(false)
                  void loadMorePages()
                }}
              />
            ) : null}
          </div>
        )}
      </section>

      <FloatingPageRail
        currentPage={visiblePage}
        totalPages={meta.total}
        loading={loading}
        onJumpToPage={handleJumpToPage}
      />
    </PageShell>
  )
}
