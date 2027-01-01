import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { fetchGlobalRank, type RespGlobalRankItem } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { avatarUidUrl } from '../../utils/formatters'
import { MODE_OPTIONS } from '../../utils/clarityText'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import {
  useAdaptiveInfiniteScroll,
  type AdaptiveLoadPlan,
} from '../../hooks/useAdaptiveInfiniteScroll'
import { useStickyDock } from '../../hooks/useStickyDock'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'

type PlayerRankSnapshot = {
  rankType: RankType
  mode: number
  rows: RespGlobalRankItem[]
  hasMore: boolean
  next?: number
}
import AvatarImage from '../../components/AvatarImage'
import BackToTopButton from '../../components/BackToTopButton'
import LoadMoreButton from '../../components/LoadMoreButton'
import ModeIcon from '../../components/ModeIcon'
import { RankBoardSkeletonRows } from '../../components/Skeletons'
import { SubtabsBar } from '../../components/SubtabsBar'

type RankType = 'exp' | 'mm'

const parseInitial = (search: string): { rankType: RankType; mode: number } => {
  const params = new URLSearchParams(search)
  const typeParam = params.get('type')
  const modeRaw = params.get('mode')
  const parsedMode = modeRaw !== null && modeRaw !== '' ? Number(modeRaw) : 0
  return {
    rankType: typeParam === 'mm' ? 'mm' : 'exp',
    mode: MODE_OPTIONS.some((m) => m.value === parsedMode) ? parsedMode : 0,
  }
}

const useHorizontalScrollCue = (depsKey: string) => {
  const ref = useRef<HTMLDivElement>(null)
  const [cue, setCue] = useState({ left: false, right: false })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 4
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
      setCue((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
    }
    update()
    const raf = window.requestAnimationFrame(update)
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => {
      window.cancelAnimationFrame(raf)
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      ro?.disconnect()
    }
  }, [depsKey])

  const cueClass = [
    cue.left ? 'has-scroll-left' : '',
    cue.right ? 'has-scroll-right' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return { ref, cueClass }
}

export function PlayerRankPage() {
  const { lang, t } = useI18n()
  const { location, isRestoringBack } = useRouter()
  const { uid: sessionUid } = useAuth()

  const initialSnap = useMemo(() => {
    if (!isRestoringBack) return undefined
    const snap = readPageSnapshot<PlayerRankSnapshot>(`player-rank:${location.search}`)
    if (snap && snap.rows.length > 0) {
      seedPlayerBanners(snap.rows)
      return snap
    }
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [rankType, setRankType] = useState<RankType>(
    () => initialSnap?.rankType ?? parseInitial(location.search).rankType
  )
  const [mode, setMode] = useState<number>(
    () => initialSnap?.mode ?? parseInitial(location.search).mode
  )
  const [rows, setRows] = useState<RespGlobalRankItem[]>(() => initialSnap?.rows ?? [])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [hasMore, setHasMore] = useState(() => initialSnap?.hasMore ?? false)
  const [next, setNext] = useState<number | undefined>(() => initialSnap?.next)

  const restoredSearchRef = useRef<string | null>(initialSnap ? location.search : null)
  const restoredQueryRef = useRef<string | null>(
    initialSnap ? `${initialSnap.rankType}|${initialSnap.mode}` : null
  )

  const reqTokenRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const nextRef = useRef(next)
  nextRef.current = next
  const queryRef = useRef({ rankType, mode })
  queryRef.current = { rankType, mode }

  useEffect(() => {
    document.title = `${t('rank.title')} · Malody V`
  }, [t])

  usePageAmbient({
    mode: mode >= 0 ? mode : undefined,
  })

  useEffect(() => {
    if (restoredSearchRef.current !== null && restoredSearchRef.current === location.search) {
      return
    }
    restoredSearchRef.current = null
    const parsed = parseInitial(location.search)
    setRankType(parsed.rankType)
    setMode(parsed.mode)
  }, [location.search])

  const loadRank = useCallback(
    async (
      reset: boolean,
      targetType: RankType,
      targetMode: number,
      cursor?: number,
      plan?: AdaptiveLoadPlan,
    ) => {
      if (!reset && loadingMoreRef.current) return
      const token = ++reqTokenRef.current
      if (reset) {
        loadingMoreRef.current = false
        setLoading(true)
        setLoadingMore(false)
      } else {
        loadingMoreRef.current = true
        setLoadingMore(true)
      }
      setError('')
      setLoadMoreError(false)

      const desiredPages = reset ? 1 : Math.max(1, Math.min(3, plan?.pages ?? 1))
      let currentCursor = reset ? 0 : (cursor ?? 0)

      try {
        for (let pageIdx = 0; pageIdx < desiredPages; pageIdx += 1) {
          const resp = await fetchGlobalRank({
            mm: targetType === 'mm' ? 1 : 0,
            mode: targetMode,
            from: currentCursor,
            ver: 0,
          })
          if (token !== reqTokenRef.current) return
          if (resp.code !== 0 || !resp.data) {
            setError(t('rank.error.fetch'))
            if (reset) {
              setRows([])
              setHasMore(false)
              setNext(undefined)
            } else {
              setLoadMoreError(true)
            }
            return
          }
          seedPlayerBanners(resp.data)
          const pageRows = resp.data
          const isInitialChunk = reset && pageIdx === 0
          setRows((prev) => {
            if (isInitialChunk) return pageRows
            const seen = new Set(prev.map((r) => `${r.rank}-${r.uid}`))
            const fresh = pageRows.filter((r) => !seen.has(`${r.rank}-${r.uid}`))
            return fresh.length > 0 ? [...prev, ...fresh] : prev
          })

          const more = Boolean(resp.hasMore)
          setHasMore(more)
          setNext(resp.next)
          nextRef.current = resp.next

          if (
            !more ||
            resp.next === undefined ||
            resp.next === currentCursor ||
            pageRows.length === 0
          ) {
            break
          }
          currentCursor = resp.next
        }
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('rank.error.network'))
        if (!reset) setLoadMoreError(true)
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else {
            loadingMoreRef.current = false
            setLoadingMore(false)
          }
        }
      }
    },
    [t]
  )

  const handleAutoLoadMore = useCallback(
    (plan: AdaptiveLoadPlan) => {
      const { rankType: rt, mode: m } = queryRef.current
      void loadRank(false, rt, m, nextRef.current, plan)
    },
    [loadRank],
  )

  const { sentinelRef } = useAdaptiveInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    paused: loadMoreError,
    baseBatchSize: 40,
    maxPages: 3,
    onLoadMore: handleAutoLoadMore,
    resetKey: `${rankType}-${mode}`,
  })

  useEffect(() => {
    const qSig = `${rankType}|${mode}`
    if (restoredQueryRef.current !== null && restoredQueryRef.current === qSig) {
      return
    }
    restoredQueryRef.current = null
    loadRank(true, rankType, mode)
  }, [loadRank, mode, rankType])

  useEffect(() => {
    if (loading || rows.length === 0) return
    writePageSnapshot<PlayerRankSnapshot>(`player-rank:${location.search}`, {
      rankType,
      mode,
      rows,
      hasMore,
      next,
    })
  }, [location.search, rankType, mode, rows, hasMore, next, loading])

  const top3Uids = useMemo(
    () =>
      rows
        .filter((row, idx) => (row.rank ?? idx + 1) <= 3)
        .slice(0, 3)
        .map((row) => row.uid),
    [rows]
  )

  const {
    getRowBannerState,
    getPlayerNameColor,
    handleRowPointerEnter,
    handleRowPointerLeave,
    handleNamePointerEnter,
    handleNamePointerLeave,
    markBannerLoaded,
    markBannerFailed,
  } = usePlayerBanners(top3Uids, 220)

  const {
    anchorRef: dockAnchorRef,
    dockRef,
    isVisible: isDockVisible,
    phase: dockPhase,
  } = useStickyDock()

  const staticModesCue = useHorizontalScrollCue(lang)
  const stuckModesCue = useHorizontalScrollCue(`${lang}-${isDockVisible ? 1 : 0}`)
  const shortPlaysLabel =
    lang === 'zh-hant'
      ? '遊玩'
      : lang.startsWith('zh')
        ? '游玩'
        : lang === 'ja'
          ? 'プレイ'
          : 'Plays'

  const scrollToListTop = () => {
    if (typeof window === 'undefined' || window.scrollY <= 120) return
    window.scrollTo({ top: 0, behavior: window.scrollY > 1800 ? 'auto' : 'smooth' })
  }

  return (
    <>
      <section className="page-head has-sticky-dock">
        <div className="page-head-row">
          <div>
            <h1>{t('rank.title')}</h1>
            <p className="page-head-sub">{t('rank.desc')}</p>
          </div>
        </div>
      </section>

      <div ref={dockAnchorRef} className="sticky-filter-dock is-rank">
        <div className="rank-dock-inner">
          <SubtabsBar activeKey={rankType}>
            <button
              type="button"
              role="tab"
              className="subtab"
              aria-selected={rankType === 'exp'}
              onClick={() => {
                if (rankType !== 'exp') scrollToListTop()
                setRankType('exp')
              }}
            >
              {t('rank.table.score.exp')}
            </button>
            <button
              type="button"
              role="tab"
              className="subtab"
              aria-selected={rankType === 'mm'}
              onClick={() => {
                if (rankType !== 'mm') scrollToListTop()
                setRankType('mm')
              }}
            >
              {t('rank.table.score.mm')}
            </button>
          </SubtabsBar>

          <div
            ref={staticModesCue.ref}
            className={`rank-dock-modes${staticModesCue.cueClass ? ` ${staticModesCue.cueClass}` : ''}`}
          >
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className="chip"
                aria-pressed={mode === m.value}
                onClick={() => {
                  if (mode !== m.value) scrollToListTop()
                  setMode(m.value)
                }}
              >
                <ModeIcon mode={m.value} size={14} />
                {t(m.key)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="sticky-dock-shell is-stuck" aria-hidden={!isDockVisible || undefined}>
        <div className="sticky-dock-inner">
          <div
            ref={dockRef}
            className={`sticky-filter-dock is-rank is-stuck is-dock-${dockPhase}`}
          >
            <div className="rank-dock-inner">
              <div className="subtabs-line">
                <div className="subtabs-row" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className="subtab"
                    tabIndex={isDockVisible ? 0 : -1}
                    aria-selected={rankType === 'exp'}
                    onClick={() => {
                      if (rankType !== 'exp') scrollToListTop()
                      setRankType('exp')
                    }}
                  >
                    {t('rank.table.score.exp')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="subtab"
                    tabIndex={isDockVisible ? 0 : -1}
                    aria-selected={rankType === 'mm'}
                    onClick={() => {
                      if (rankType !== 'mm') scrollToListTop()
                      setRankType('mm')
                    }}
                  >
                    {t('rank.table.score.mm')}
                  </button>
                </div>
              </div>

              <span className="rank-dock-sep" aria-hidden="true" />

              <div
                ref={stuckModesCue.ref}
                className={`rank-dock-modes${stuckModesCue.cueClass ? ` ${stuckModesCue.cueClass}` : ''}`}
              >
                {MODE_OPTIONS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    className="chip"
                    tabIndex={isDockVisible ? 0 : -1}
                    aria-pressed={mode === m.value}
                    onClick={() => {
                      if (mode !== m.value) scrollToListTop()
                      setMode(m.value)
                    }}
                  >
                    <ModeIcon mode={m.value} size={14} />
                    {t(m.key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        <div className="table-scroll">
          <div className="rank-board rank-board-global" role="table" aria-label={t('rank.title')}>
            <div className="rank-board-head" role="row">
              <div className="rank-head-col" role="columnheader">#</div>
              <div className="rank-head-col" role="columnheader">{t('rank.table.player')}</div>
              <div className="rank-head-col is-num" role="columnheader">
                {rankType === 'mm' ? t('rank.table.score.mm') : t('rank.table.score.exp')}
              </div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.level')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.playcount')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.acc')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.combo')}</div>
            </div>

            <div className={`rank-board-body${!loading ? ' stagger-rows' : ''}`} role="rowgroup">
              {loading ? (
                <RankBoardSkeletonRows rows={10} cols={7} />
              ) : rows.length === 0 ? (
                <div className="rank-board-empty">{t('rank.table.empty')}</div>
              ) : (
                rows.map((row, idx) => {
                  const rankNo = row.rank ?? idx + 1
                  const isTop3 = rankNo <= 3
                  const isMe = Boolean(sessionUid && row.uid === sessionUid)
                  const banner = getRowBannerState(row.uid, isTop3)
                  const nameColor = getPlayerNameColor(row.uid)
                  const accText =
                    row.acc !== undefined && Number.isFinite(row.acc)
                      ? `${row.acc.toFixed(2)}%`
                      : '—'
                  return (
                    <div
                      key={`${row.rank}-${row.uid}`}
                      role="row"
                      data-rank={rankNo}
                      data-uid={row.uid}
                      className={[
                        'rank-row',
                        row.uid > 0 ? 'is-clickable' : '',
                        isTop3 ? 'is-top3' : '',
                        isMe ? 'is-me' : '',
                        banner.visible ? 'has-banner' : '',
                        idx < 20 ? 'stagger-item' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onPointerEnter={(ev) => handleRowPointerEnter(row.uid, isTop3, ev.pointerType)}
                      onPointerLeave={() => handleRowPointerLeave(row.uid)}
                    >
                      {row.uid > 0 && (
                        <Link
                          href={`/player/${row.uid}`}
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
                            src={avatarUidUrl(row.uid)}
                            seed={row.uid}
                            ringUid={row.uid}
                            showRing
                            alt={row.username}
                            className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                            width={isTop3 ? 52 : 28}
                            height={isTop3 ? 52 : 28}
                          />
                          <Link
                            href={`/player/${row.uid}`}
                            className={`rank-player-name${isTop3 ? ' is-top3' : ''}${nameColor ? ' is-colored-name' : ''}`}
                            style={
                              nameColor
                                ? ({ '--player-name-color': nameColor } as CSSProperties)
                                : undefined
                            }
                            onPointerEnter={(ev) => handleNamePointerEnter(row.uid, ev.pointerType)}
                            onPointerLeave={() => handleNamePointerLeave(row.uid)}
                          >
                            {row.username || `${t('rank.table.player')} ${row.uid}`}
                          </Link>
                        </div>
                      </div>

                      <div className="rank-cell-col is-num table-score-val" data-col="score" role="cell">
                        {Number.isFinite(row.value) ? row.value.toLocaleString() : '—'}
                      </div>
                      <div className="rank-cell-col is-num" data-col="level" data-label="Lv." role="cell">
                        {row.level ?? '—'}
                      </div>
                      <div
                        className="rank-cell-col is-num"
                        data-col="plays"
                        data-label={t('player.stat.playcount')}
                        data-short-label={shortPlaysLabel}
                        role="cell"
                      >
                        {typeof row.playcount === 'number' && Number.isFinite(row.playcount)
                          ? row.playcount.toLocaleString()
                          : '—'}
                      </div>
                      <div
                        className="rank-cell-col is-num"
                        data-col="acc"
                        data-label={t('player.stat.acc')}
                        role="cell"
                      >
                        {accText}
                      </div>
                      <div
                        className="rank-cell-col is-num"
                        data-col="combo"
                        data-label={t('player.stat.combo')}
                        role="cell"
                      >
                        {typeof row.combo === 'number' && Number.isFinite(row.combo)
                          ? row.combo.toLocaleString()
                          : '—'}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {!loading && rows.length > 0 && (hasMore || loadingMore) && (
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
                  void loadRank(false, rankType, mode, next)
                }}
              />
            ) : null}
          </div>
        )}
      </section>

      <BackToTopButton />
    </>
  )
}

export default PlayerRankPage
