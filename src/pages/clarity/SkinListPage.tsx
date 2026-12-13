import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { fetchSkinList, type RespSkinListItem } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { coverUrl, modeLabelsFromMask } from '../../utils/formatters'
import { ct, MODE_OPTIONS } from '../../utils/clarityText'
import {
  useAdaptiveInfiniteScroll,
  type AdaptiveLoadPlan,
} from '../../hooks/useAdaptiveInfiniteScroll'
import { useStickyDock } from '../../hooks/useStickyDock'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'

type SkinListSnapshot = {
  filters: SkinFilters
  skins: RespSkinListItem[]
  hasMore: boolean
  next?: number
  appliedKeyword: string
}
import LoadMoreButton from '../../components/LoadMoreButton'
import BackToTopButton from '../../components/BackToTopButton'
import DockFilterMenu, { type DockFilterOption } from '../../components/DockFilterMenu'
import ModeIcon from '../../components/ModeIcon'
import { CardSkeletonGrid3 } from '../../components/Skeletons'

type SkinFilters = {
  mode: number
  keyword: string
}

const parseInitialFilters = (search: string): SkinFilters => {
  const params = new URLSearchParams(search)
  const modeRaw = params.get('mode')
  const modeNum = modeRaw !== null && modeRaw !== '' ? Number(modeRaw) : -1
  return {
    mode: Number.isFinite(modeNum) ? modeNum : -1,
    keyword: params.get('word') ?? params.get('kw') ?? '',
  }
}

export function SkinListPage() {
  const { lang, t } = useI18n()
  const { location, isRestoringBack } = useRouter()
  const { isLoggedIn } = useAuth()

  const initialSnap = useMemo(() => {
    if (!isRestoringBack) return undefined
    const snap = readPageSnapshot<SkinListSnapshot>(`skin-list:${location.search}`)
    return snap && snap.skins.length > 0 ? snap : undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [filters, setFilters] = useState<SkinFilters>(
    () => initialSnap?.filters ?? parseInitialFilters(location.search)
  )
  const [skins, setSkins] = useState<RespSkinListItem[]>(() => initialSnap?.skins ?? [])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [hasMore, setHasMore] = useState(() => initialSnap?.hasMore ?? false)
  const [next, setNext] = useState<number | undefined>(() => initialSnap?.next)
  const [resetNonce, setResetNonce] = useState(0)
  const [openDockMenu, setOpenDockMenu] = useState(false)
  const appliedKeywordRef = useRef(initialSnap?.appliedKeyword ?? filters.keyword)
  const restoredSearchRef = useRef<string | null>(initialSnap ? location.search : null)

  const reqTokenRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const nextRef = useRef(next)
  nextRef.current = next

  useEffect(() => {
    document.title = `${t('skins.title')} · Malody V`
  }, [t])

  usePageAmbient({
    mode: filters.mode >= 0 ? filters.mode : undefined,
  })

  const loadSkins = useCallback(
    async (
      reset: boolean,
      active: SkinFilters,
      cursor?: number,
      plan?: AdaptiveLoadPlan,
    ) => {
      if (!reset && loadingMoreRef.current) return
      const token = ++reqTokenRef.current
      if (reset) {
        appliedKeywordRef.current = active.keyword
        loadingMoreRef.current = false
        setLoading(true)
        setLoadingMore(false)
        setResetNonce((n) => n + 1)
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
          const resp = await fetchSkinList({
            mode: active.mode,
            from: currentCursor,
            word: active.keyword.trim() || undefined,
          })
          if (token !== reqTokenRef.current) return
          if (resp.code !== 0 || !resp.data) {
            setError(t('skins.error.fetch'))
            if (reset) {
              setSkins([])
              setHasMore(false)
              setNext(undefined)
            } else {
              setLoadMoreError(true)
            }
            return
          }

          const pageRows = resp.data
          const isInitialChunk = reset && pageIdx === 0
          setSkins((prev) => {
            if (isInitialChunk) return pageRows
            const seen = new Set(prev.map((s) => s.id))
            const fresh = pageRows.filter((s) => !seen.has(s.id))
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
        setError(t('skins.error.network'))
        if (reset) {
          setSkins([])
          setHasMore(false)
          setNext(undefined)
        } else {
          setLoadMoreError(true)
        }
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
      void loadSkins(false, filtersRef.current, nextRef.current, plan)
    },
    [loadSkins],
  )

  const { sentinelRef } = useAdaptiveInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    paused: loadMoreError,
    baseBatchSize: 20,
    maxPages: 3,
    onLoadMore: handleAutoLoadMore,
    resetKey: resetNonce,
  })

  useEffect(() => {
    if (restoredSearchRef.current !== null && restoredSearchRef.current === location.search) {
      return
    }
    restoredSearchRef.current = null
    const nextFilters = parseInitialFilters(location.search)
    setFilters(nextFilters)
    loadSkins(true, nextFilters)
  }, [loadSkins, location.search])

  useEffect(() => {
    if (loading || skins.length === 0) return
    writePageSnapshot<SkinListSnapshot>(`skin-list:${location.search}`, {
      filters,
      skins,
      hasMore,
      next,
      appliedKeyword: appliedKeywordRef.current,
    })
  }, [location.search, filters, skins, hasMore, next, loading])

  const {
    anchorRef: dockAnchorRef,
    dockRef,
    isVisible: isDockVisible,
    phase: dockPhase,
  } = useStickyDock({ pinned: openDockMenu })

  useEffect(() => {
    if (dockPhase !== 'visible') {
      setOpenDockMenu(false)
    }
  }, [dockPhase])

  const openModeMenu = useCallback(() => setOpenDockMenu(true), [])
  const closeModeMenu = useCallback(() => setOpenDockMenu(false), [])

  const scrollToListTop = () => {
    if (typeof window === 'undefined' || window.scrollY <= 120) return
    window.scrollTo({ top: 0, behavior: window.scrollY > 1800 ? 'auto' : 'smooth' })
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    scrollToListTop()
    loadSkins(true, filters)
  }

  const handleModeClick = (mode: number) => {
    const nextFilters = { ...filters, mode }
    setFilters(nextFilters)
    scrollToListTop()
    loadSkins(true, nextFilters)
  }

  const handleReset = () => {
    const clean = { mode: -1, keyword: '' }
    setFilters(clean)
    scrollToListTop()
    loadSkins(true, clean)
  }

  const handleClearFloatingKeyword = () => {
    const nextFilters = { ...filters, keyword: '' }
    setFilters(nextFilters)
    if (appliedKeywordRef.current.trim()) {
      scrollToListTop()
      loadSkins(true, nextFilters)
    }
  }

  const modeMenuOptions = useMemo<Array<DockFilterOption<number>>>(
    () => [
      { value: -1, label: t('skins.mode.all'), fullWidth: true },
      ...MODE_OPTIONS.map((m) => ({
        value: m.value,
        label: t(m.key),
        icon: <ModeIcon mode={m.value} size={14} />,
      })),
    ],
    [t],
  )

  const activeModeLabel = useMemo(() => {
    if (filters.mode === -1) return t('skins.mode.all')
    const found = MODE_OPTIONS.find((m) => m.value === filters.mode)
    return found ? t(found.key) : t('skins.mode.all')
  }, [filters.mode, t])

  const renderStaticControls = () => (
    <>
      <form className="search-row" onSubmit={handleSubmit}>
        <label className="floating-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ color: 'var(--ink-400)', flex: 'none' }} aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={filters.keyword}
            placeholder={t('skins.filter.keywordPlaceholder')}
            onChange={(e) => setFilters((prev) => ({ ...prev, keyword: e.target.value }))}
          />
        </label>
        <button type="submit" className="btn-ink chart-search-submit" disabled={loading}>
          {loading && <span className="loading-spinner" aria-hidden="true" />}
          {loading ? t('skins.loading') : t('skins.filter.apply')}
        </button>
        <button type="button" className="btn-white" onClick={handleReset}>
          {t('skins.filter.reset')}
        </button>
      </form>

      <div className="filter-group">
        <div className="filter-bar">
          <div className="filter-bar-modes">
            <button
              type="button"
              className="chip"
              aria-pressed={filters.mode === -1}
              onClick={() => handleModeClick(-1)}
            >
              {t('skins.mode.all')}
            </button>
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className="chip"
                aria-pressed={filters.mode === m.value}
                onClick={() => handleModeClick(m.value)}
              >
                <ModeIcon mode={m.value} size={14} />
                {t(m.key)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )

  const renderFloatingControls = () => (
    <div className="dock-search-bar">
      <form className="dock-search-form" onSubmit={handleSubmit}>
        <div className={`floating-search${filters.keyword.length > 0 ? ' has-trailing-action' : ''}`}>
          {loading ? (
            <span className="loading-spinner dock-search-spinner" aria-hidden="true" />
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" style={{ color: 'var(--ink-400)', flex: 'none' }} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
          )}
          <input
            type="search"
            value={filters.keyword}
            aria-label={t('skins.filter.keyword')}
            placeholder={t('skins.filter.keywordPlaceholder')}
            tabIndex={isDockVisible ? 0 : -1}
            onChange={(e) => setFilters((prev) => ({ ...prev, keyword: e.target.value }))}
          />
          {filters.keyword.length > 0 && (
            <button
              type="button"
              className="dock-clear-icon-btn"
              aria-label={ct(lang, 'common.clearSearch')}
              title={ct(lang, 'common.clearSearch')}
              tabIndex={isDockVisible ? 0 : -1}
              onClick={handleClearFloatingKeyword}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" />
              </svg>
            </button>
          )}
        </div>
        <button
          type="submit"
          className="btn-ink dock-search-submit"
          disabled={loading}
          tabIndex={isDockVisible ? 0 : -1}
        >
          {loading && <span className="loading-spinner" aria-hidden="true" />}
          {loading ? t('skins.loading') : t('skins.filter.apply')}
        </button>
      </form>

      <div className="dock-filter-menus">
        <DockFilterMenu
          value={filters.mode}
          options={modeMenuOptions}
          ariaLabel={t('skins.filter.mode')}
          triggerIcon={filters.mode !== -1 ? <ModeIcon mode={filters.mode} size={14} /> : undefined}
          triggerLabel={activeModeLabel}
          open={openDockMenu}
          dockVisible={isDockVisible}
          layout="grid2"
          onOpen={openModeMenu}
          onClose={closeModeMenu}
          onSelect={handleModeClick}
        />
      </div>
    </div>
  )

  return (
    <>
      <section className="page-head has-sticky-dock">
        <div className="page-head-row">
          <div>
            <h1>{t('skins.title')}</h1>
            <p className="page-head-sub">{t('skins.desc')}</p>
          </div>
          {isLoggedIn && (
            <Link href="/store/skin/entry" className="btn-white btn-sm">
              {t('Submit my skin')}
            </Link>
          )}
        </div>
      </section>

      <div ref={dockAnchorRef} className="sticky-filter-dock is-charts">
        {renderStaticControls()}
      </div>

      <div className="sticky-dock-shell is-stuck" aria-hidden={!isDockVisible || undefined}>
        <div className="sticky-dock-inner">
          <div
            ref={dockRef}
            className={`sticky-filter-dock is-charts is-stuck is-dock-${dockPhase}`}
          >
            {renderFloatingControls()}
          </div>
        </div>
      </div>

      <section className="section-block">
        {error && skins.length > 0 && (
          <div className="clarity-notice is-error">{error}</div>
        )}

        {loading ? (
          <CardSkeletonGrid3 count={6} />
        ) : skins.length === 0 ? (
          <div className="empty-state">
            <p>{error || t('skins.results.empty')}</p>
          </div>
        ) : (
          <div className="news-grid-3 stagger-list">
            {skins.map((item, idx) => {
              const modes = modeLabelsFromMask(item.mode).slice(0, 3)
              const priceLabel = !item.price
                ? t('skins.price.free')
                : t('skins.price.value', { value: item.price })
              const updatedText = item.time
                ? new Date(item.time * 1000).toLocaleDateString()
                : t('charts.card.updatedUnknown')

              return (
                <Link
                  key={item.id}
                  href={`/store/skin/detail/${item.id}`}
                  className={`news-card${idx < 18 ? ' stagger-item' : ''}`}
                >
                  <div className="news-card-media">
                    <img
                      src={coverUrl(item.cover)}
                      alt={item.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="media-date-pill num">{priceLabel}</span>
                    {item.buy && (
                      <span className="media-badge-right">{t('skins.badge.owned')}</span>
                    )}
                  </div>
                  <div className="news-card-body">
                    <strong>{item.name}</strong>
                    <span className="news-card-author">
                      {item.creator
                        ? t('skins.creator', { name: item.creator })
                        : t('skins.creator.unknown')}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBlockStart: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {modes.map((m) => (
                          <span key={m} className="pill-tag">
                            <ModeIcon mode={m} size={12} />
                            {m}
                          </span>
                        ))}
                      </div>
                      <span className="num" style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>
                        {item.hot !== undefined && item.hot !== null ? `${item.hot} · ` : ''}
                        {updatedText}
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {!loading && skins.length > 0 && (hasMore || loadingMore) && (
          <div ref={sentinelRef} className="auto-load-sentinel" aria-live="polite">
            {loadingMore ? (
              <div className="auto-load-indicator">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{t('skins.loading')}</span>
              </div>
            ) : loadMoreError && hasMore ? (
              <LoadMoreButton
                label={t('skins.loadMore')}
                loadingLabel={t('skins.loading')}
                loading={false}
                onClick={() => {
                  setLoadMoreError(false)
                  void loadSkins(false, filters, next)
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

export default SkinListPage
