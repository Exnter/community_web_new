import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { fetchSkinList as fetchStoreSkinList } from '../../network/pageContent'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { modeLabel } from '../../utils/formatters'
import { ct, MODE_OPTIONS } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import {
  SKIN_LIST_PAGE_SIZE,
  SKIN_PLATFORMS,
  SKIN_STATUS_FILTERS,
  normalizeSkinCoverUrl,
  parseStoreSkinList,
  resolveSkinCardStatus,
  skinModeIdToBit,
  skinStatusBadge,
  type SkinStatusFilter,
  type StoreSkinListItem,
} from '../../utils/skinMeta'
import {
  useAdaptiveInfiniteScroll,
  type AdaptiveLoadPlan,
} from '../../hooks/useAdaptiveInfiniteScroll'
import { useStickyDock } from '../../hooks/useStickyDock'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'
import LoadMoreButton from '../../components/LoadMoreButton'
import BackToTopButton from '../../components/BackToTopButton'
import DockFilterMenu, { type DockFilterOption } from '../../components/DockFilterMenu'
import ModeIcon from '../../components/ModeIcon'
import { CardSkeletonGrid3 } from '../../components/Skeletons'

type SkinFilters = {
  mode: number
  status: SkinStatusFilter
  platform: number
  author: string
  keyword: string
  showBuy: boolean
}

type SkinListSnapshot = {
  filters: SkinFilters
  skins: StoreSkinListItem[]
  total: number
  hasMore: boolean
  nextPage: number
  showAdvanced: boolean
  isLoggedIn: boolean
}

const VALID_MODE_IDS = new Set(MODE_OPTIONS.map((m) => m.value))

const parseStatusParam = (raw: string | null): SkinStatusFilter => {
  if (raw === '0') return 0
  if (raw === '1') return 1
  if (raw === '2') return 2
  return 2
}

const parseInitialFilters = (search: string): SkinFilters => {
  const params = new URLSearchParams(search)
  const modeRaw = params.get('mode')
  const modeNum = modeRaw !== null && modeRaw !== '' ? Number(modeRaw) : -1
  const mode = Number.isInteger(modeNum) && VALID_MODE_IDS.has(modeNum) ? modeNum : -1
  const platRaw = Number(params.get('platform') ?? '0')
  const platform = Number.isInteger(platRaw) && platRaw > 0 && platRaw <= 31 ? platRaw : 0
  return {
    mode,
    status: parseStatusParam(params.get('status')),
    platform,
    author: params.get('author') ?? '',
    keyword: params.get('kw') ?? params.get('word') ?? '',
    showBuy: params.get('show_buy') === '1',
  }
}

const buildSearchFromFilters = (filters: SkinFilters): string => {
  const params = new URLSearchParams()
  if (filters.showBuy) {
    params.set('show_buy', '1')
  } else {
    if (filters.mode >= 0) params.set('mode', String(filters.mode))
    if (filters.status !== 2) params.set('status', String(filters.status))
    if (filters.platform > 0) params.set('platform', String(filters.platform))
    if (filters.author.trim()) params.set('author', filters.author.trim())
    if (filters.keyword.trim()) params.set('kw', filters.keyword.trim())
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

const DEFAULT_FILTERS: SkinFilters = {
  mode: -1,
  status: 2,
  platform: 0,
  author: '',
  keyword: '',
  showBuy: false,
}

export function SkinListPage() {
  const { lang, t } = useI18n()
  const { location, navigate, isRestoringBack } = useRouter()
  const { isLoggedIn } = useAuth()

  const initialSnap = useMemo(() => {
    if (!isRestoringBack) return undefined
    const snap = readPageSnapshot<SkinListSnapshot>(`skin-list:${location.search}`)
    if (!snap || snap.skins.length === 0) return undefined
    if (snap.isLoggedIn !== isLoggedIn) return undefined
    return snap
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [filters, setFilters] = useState<SkinFilters>(
    () => initialSnap?.filters ?? parseInitialFilters(location.search),
  )
  const [skins, setSkins] = useState<StoreSkinListItem[]>(() => initialSnap?.skins ?? [])
  const [totalCount, setTotalCount] = useState<number>(() => initialSnap?.total ?? 0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [hasMore, setHasMore] = useState(() => initialSnap?.hasMore ?? false)
  const [nextPage, setNextPage] = useState<number>(() => initialSnap?.nextPage ?? 1)
  const [resetNonce, setResetNonce] = useState(0)
  const [showAdvanced, setShowAdvanced] = useState(() => initialSnap?.showAdvanced ?? false)
  const [showFloatingAdvanced, setShowFloatingAdvanced] = useState(false)
  const [openDockMenu, setOpenDockMenu] = useState<'mode' | 'status' | null>(null)
  const [staticMobileMenu, setStaticMobileMenu] = useState<'mode' | 'status' | null>(null)

  const appliedKeywordRef = useRef(filters.keyword)
  const lastSyncedSearchRef = useRef<string | null>(initialSnap ? location.search : null)
  const restoredLoginRef = useRef<boolean | null>(initialSnap ? isLoggedIn : null)

  const reqTokenRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const nextPageRef = useRef(nextPage)
  nextPageRef.current = nextPage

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
      startPage?: number,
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
      let currentPage = reset ? 1 : (startPage ?? 1)
      const effectiveShowBuy = active.showBuy && isLoggedIn

      try {
        for (let pageIdx = 0; pageIdx < desiredPages; pageIdx += 1) {
          const modeBit = effectiveShowBuy ? undefined : skinModeIdToBit(active.mode)
          const resp = await fetchStoreSkinList({
            page: currentPage,
            ...(effectiveShowBuy
              ? { show_buy: 1 }
              : {
                  mode: modeBit,
                  platform: active.platform > 0 ? active.platform : undefined,
                  status: active.status,
                  author: active.author.trim() || undefined,
                  kw: active.keyword.trim() || undefined,
                }),
          })
          if (token !== reqTokenRef.current) return
          if (resp && typeof resp.code === 'number' && resp.code < 0) {
            setError(t('skins.error.fetch'))
            if (reset) {
              setSkins([])
              setTotalCount(0)
              setHasMore(false)
              setNextPage(1)
            } else {
              setLoadMoreError(true)
            }
            return
          }

          const parsed = parseStoreSkinList(resp)
          const pageRows = parsed.items
          const isInitialChunk = reset && pageIdx === 0
          setTotalCount(parsed.total)
          setSkins((prev) => {
            if (isInitialChunk) return pageRows
            const seen = new Set(prev.map((s) => s.id))
            const fresh = pageRows.filter((s) => !seen.has(s.id))
            return fresh.length > 0 ? [...prev, ...fresh] : prev
          })

          const more =
            pageRows.length > 0 &&
            (parsed.total > currentPage * SKIN_LIST_PAGE_SIZE ||
              (parsed.total === 0 && pageRows.length >= SKIN_LIST_PAGE_SIZE))
          const upcomingPage = currentPage + 1
          setHasMore(more)
          setNextPage(upcomingPage)
          nextPageRef.current = upcomingPage

          if (!more) break
          currentPage = upcomingPage
        }
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('skins.error.network'))
        if (reset) {
          setSkins([])
          setTotalCount(0)
          setHasMore(false)
          setNextPage(1)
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
    [isLoggedIn, t],
  )

  const handleAutoLoadMore = useCallback(
    (plan: AdaptiveLoadPlan) => {
      void loadSkins(false, filtersRef.current, nextPageRef.current, plan)
    },
    [loadSkins],
  )

  const { sentinelRef } = useAdaptiveInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    paused: loadMoreError,
    baseBatchSize: SKIN_LIST_PAGE_SIZE,
    maxPages: 3,
    onLoadMore: handleAutoLoadMore,
    resetKey: resetNonce,
  })

  useEffect(() => {
    if (
      lastSyncedSearchRef.current !== null &&
      lastSyncedSearchRef.current === location.search &&
      (restoredLoginRef.current === null || restoredLoginRef.current === isLoggedIn)
    ) {
      lastSyncedSearchRef.current = null
      restoredLoginRef.current = null
      return
    }
    lastSyncedSearchRef.current = null
    restoredLoginRef.current = null
    const parsed = parseInitialFilters(location.search)
    const nextFilters: SkinFilters = !isLoggedIn && parsed.showBuy
      ? { ...parsed, showBuy: false }
      : parsed
    setFilters(nextFilters)
    loadSkins(true, nextFilters)
  }, [loadSkins, location.search, isLoggedIn])

  useEffect(() => {
    if (loading || skins.length === 0) return
    writePageSnapshot<SkinListSnapshot>(`skin-list:${location.search}`, {
      filters,
      skins,
      total: totalCount,
      hasMore,
      nextPage,
      showAdvanced,
      isLoggedIn,
    })
  }, [location.search, filters, skins, totalCount, hasMore, nextPage, showAdvanced, isLoggedIn, loading])

  const {
    anchorRef: dockAnchorRef,
    dockRef,
    isVisible: isDockVisible,
    phase: dockPhase,
  } = useStickyDock({ pinned: showFloatingAdvanced || openDockMenu !== null })

  useEffect(() => {
    if (dockPhase !== 'visible') {
      setOpenDockMenu(null)
    } else {
      setStaticMobileMenu(null)
    }
    if (dockPhase === 'hidden') {
      setShowFloatingAdvanced(false)
    }
  }, [dockPhase])

  const openModeMenu = useCallback(() => setOpenDockMenu('mode'), [])
  const closeModeMenu = useCallback(
    () => setOpenDockMenu((cur) => (cur === 'mode' ? null : cur)),
    [],
  )
  const openStatusMenu = useCallback(() => setOpenDockMenu('status'), [])
  const closeStatusMenu = useCallback(
    () => setOpenDockMenu((cur) => (cur === 'status' ? null : cur)),
    [],
  )
  const openStaticModeMenu = useCallback(() => setStaticMobileMenu('mode'), [])
  const closeStaticModeMenu = useCallback(
    () => setStaticMobileMenu((cur) => (cur === 'mode' ? null : cur)),
    [],
  )
  const openStaticStatusMenu = useCallback(() => setStaticMobileMenu('status'), [])
  const closeStaticStatusMenu = useCallback(
    () => setStaticMobileMenu((cur) => (cur === 'status' ? null : cur)),
    [],
  )

  const scrollToListTop = () => {
    if (typeof window === 'undefined' || window.scrollY <= 120) return
    window.scrollTo({ top: 0, behavior: window.scrollY > 1800 ? 'auto' : 'smooth' })
  }

  const syncUrlWithFilters = (nextFilters: SkinFilters) => {
    const nextSearch = buildSearchFromFilters(nextFilters)
    if (nextSearch !== location.search) {
      lastSyncedSearchRef.current = nextSearch
      navigate(`${location.pathname}${nextSearch}`, { replace: true, transition: false })
    }
  }

  const applyFilters = (nextFilters: SkinFilters) => {
    setFilters(nextFilters)
    syncUrlWithFilters(nextFilters)
    scrollToListTop()
    loadSkins(true, nextFilters)
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setShowFloatingAdvanced(false)
    applyFilters({ ...filters, showBuy: false })
  }

  const handleModeClick = (mode: number) => {
    applyFilters({ ...filters, mode, showBuy: false })
  }

  const handleStatusClick = (status: SkinStatusFilter) => {
    applyFilters({ ...filters, status, showBuy: false })
  }

  const handleTogglePlatform = (bit: number) => {
    const nextPlatform = (filters.platform & bit) !== 0 ? filters.platform & ~bit : filters.platform | bit
    applyFilters({ ...filters, platform: nextPlatform, showBuy: false })
  }

  const handleReset = (fromFloating = false) => {
    if (fromFloating) setShowFloatingAdvanced(false)
    applyFilters(DEFAULT_FILTERS)
  }

  const handleToggleShowBuy = () => {
    if (!isLoggedIn) return
    setShowAdvanced(false)
    setShowFloatingAdvanced(false)
    applyFilters({ ...filters, showBuy: !filters.showBuy })
  }

  const handleClearFloatingKeyword = () => {
    const nextFilters: SkinFilters = { ...filters, keyword: '', showBuy: false }
    if (appliedKeywordRef.current.trim()) {
      applyFilters(nextFilters)
    } else {
      setFilters(nextFilters)
    }
  }

  const statusLabel = useCallback(
    (s: SkinStatusFilter) => {
      if (s === 2) return vt(lang, 'skin.status.stable')
      if (s === 1) return vt(lang, 'skin.status.beta')
      return vt(lang, 'skin.status.all')
    },
    [lang],
  )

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

  const statusMenuOptions = useMemo<Array<DockFilterOption<SkinStatusFilter>>>(
    () =>
      SKIN_STATUS_FILTERS.map((st) => ({
        value: st,
        label: statusLabel(st),
        icon:
          st === 2 ? (
            <span className="skin-status-dot is-stable" aria-hidden="true" />
          ) : st === 1 ? (
            <span className="skin-status-dot is-beta" aria-hidden="true" />
          ) : undefined,
      })),
    [statusLabel],
  )

  const activeModeLabel = useMemo(() => {
    if (filters.mode === -1) return t('skins.mode.all')
    const found = MODE_OPTIONS.find((m) => m.value === filters.mode)
    return found ? t(found.key) : t('skins.mode.all')
  }, [filters.mode, t])

  const activeStatusLabel = useMemo(
    () => statusLabel(filters.status),
    [filters.status, statusLabel],
  )

  const modeModesRef = useRef<HTMLDivElement>(null)
  const [modeScrollCue, setModeScrollCue] = useState({ left: false, right: false })

  useEffect(() => {
    const el = modeModesRef.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 4
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
      setModeScrollCue((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      )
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
  }, [lang])

  const modeScrollCueClass = [
    modeScrollCue.left ? 'has-scroll-left' : '',
    modeScrollCue.right ? 'has-scroll-right' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const hasActiveAdvanced = filters.platform > 0 || filters.author.trim() !== ''
  const hasActiveSkinFilter =
    filters.mode !== -1 ||
    filters.status !== 2 ||
    hasActiveAdvanced ||
    filters.keyword.trim() !== '' ||
    filters.showBuy

  const renderAdvancedDrawer = (isFloating: boolean) => {
    const advOpen = isFloating ? showFloatingAdvanced : showAdvanced
    return (
      <div className={`adv-drawer-shell${advOpen ? ' is-open' : ''}`}>
        <div className="adv-drawer-inner">
          <div className="adv-drawer">
            <div className="adv-filter-row">
              <div className="adv-filter-cluster">
                <span className="form-label">{vt(lang, 'skin.platform.label')}</span>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={filters.platform === 0}
                  onClick={() => {
                    if (filters.platform !== 0) {
                      applyFilters({ ...filters, platform: 0, showBuy: false })
                    }
                  }}
                >
                  {vt(lang, 'skin.platform.all')}
                </button>
                {SKIN_PLATFORMS.map((p) => (
                  <button
                    key={p.bit}
                    type="button"
                    className="chip"
                    aria-pressed={(filters.platform & p.bit) !== 0}
                    onClick={() => handleTogglePlatform(p.bit)}
                  >
                    {vt(lang, p.v3Key)}
                  </button>
                ))}
              </div>
            </div>

            <div className="adv-drawer-divider" aria-hidden="true" />

            <div className="adv-filter-row skin-adv-author-row">
              <div className="adv-filter-cluster skin-adv-author-cluster">
                <span className="form-label">{vt(lang, 'skin.filter.author')}</span>
                <input
                  type="search"
                  className="v3-input skin-adv-author-input"
                  value={filters.author}
                  placeholder={vt(lang, 'skin.filter.authorPlaceholder')}
                  aria-label={vt(lang, 'skin.filter.author')}
                  onChange={(e) => setFilters((prev) => ({ ...prev, author: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (isFloating) setShowFloatingAdvanced(false)
                      applyFilters({ ...filters, showBuy: false })
                    }
                  }}
                />
              </div>
            </div>

            <div className="adv-drawer-foot">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => handleReset(isFloating)}
              >
                {t('skins.filter.reset')}
              </button>
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={loading}
                onClick={() => {
                  if (isFloating) setShowFloatingAdvanced(false)
                  applyFilters({ ...filters, showBuy: false })
                }}
              >
                {loading && <span className="loading-spinner" aria-hidden="true" />}
                {t('skins.filter.apply')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderStaticControls = () => (
    <>
      <form className="search-row is-foldable" onSubmit={handleSubmit}>
        <div className="floating-search has-mobile-inline-actions">
          <button
            type="submit"
            className="search-inline-submit"
            aria-label={t('skins.filter.apply')}
            disabled={loading}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ color: 'var(--ink-400)', flex: 'none' }} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
          </button>
          <input
            type="search"
            enterKeyHint="search"
            aria-label={t('skins.filter.keyword')}
            value={filters.keyword}
            placeholder={t('skins.filter.keywordPlaceholder')}
            onChange={(e) => setFilters((prev) => ({ ...prev, keyword: e.target.value }))}
          />
          <span className="search-mobile-inline-actions">
            {filters.keyword.length > 0 && (
              <button
                type="button"
                className="dock-clear-icon-btn"
                aria-label={ct(lang, 'common.clearSearch')}
                title={ct(lang, 'common.clearSearch')}
                onClick={handleClearFloatingKeyword}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className={`dock-adv-icon-btn${showAdvanced ? ' is-open' : ''}${hasActiveAdvanced ? ' has-active has-active-filters' : ''}`}
              aria-expanded={showAdvanced}
              aria-label={showAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
              title={showAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
              onClick={() => {
                setStaticMobileMenu(null)
                setShowAdvanced((v) => !v)
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 5.5h17l-6.6 7.4v5.1l-3.8 1.7v-6.8L3.5 5.5z" />
              </svg>
              {hasActiveAdvanced && <span className="dock-adv-dot" aria-hidden="true" />}
            </button>
          </span>
        </div>
        <button type="submit" className="btn-ink chart-search-submit" disabled={loading}>
          {loading && <span className="loading-spinner" aria-hidden="true" />}
          {loading ? t('skins.loading') : t('skins.filter.apply')}
        </button>
        <button
          type="button"
          className="btn-white btn-stable adv-toggle-btn"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
          {hasActiveAdvanced && <span className="dock-adv-dot is-inline" aria-hidden="true" />}
          <svg
            className="adv-toggle-chevron"
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 6.25 8 10.25 12 6.25"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </form>

      <div className="filter-group">
        <div className="mobile-folded-filters">
          <DockFilterMenu
            value={filters.mode}
            options={modeMenuOptions}
            ariaLabel={t('skins.filter.mode')}
            triggerIcon={filters.mode !== -1 ? <ModeIcon mode={filters.mode} size={14} /> : undefined}
            triggerLabel={activeModeLabel}
            open={staticMobileMenu === 'mode'}
            dockVisible
            layout="grid2"
            align="start"
            portal
            className={`is-inline${filters.mode !== -1 ? ' is-filtered' : ''}`}
            onOpen={openStaticModeMenu}
            onClose={closeStaticModeMenu}
            onSelect={handleModeClick}
          />
          <DockFilterMenu
            value={filters.status}
            options={statusMenuOptions}
            ariaLabel={vt(lang, 'skin.status.label')}
            triggerIcon={
              filters.status === 2 ? (
                <span className="skin-status-dot is-stable" aria-hidden="true" />
              ) : filters.status === 1 ? (
                <span className="skin-status-dot is-beta" aria-hidden="true" />
              ) : undefined
            }
            triggerLabel={activeStatusLabel}
            open={staticMobileMenu === 'status'}
            dockVisible
            layout="single"
            align="start"
            portal
            className={`is-inline${filters.status !== 2 ? ' is-filtered' : ''}`}
            onOpen={openStaticStatusMenu}
            onClose={closeStaticStatusMenu}
            onSelect={handleStatusClick}
          />
          {hasActiveSkinFilter && (
            <button type="button" className="btn-ghost" onClick={() => handleReset(false)}>
              {t('skins.filter.reset')}
            </button>
          )}
        </div>

        <div className="filter-bar desktop-expanded-filters">
          <div
            ref={modeModesRef}
            className={`filter-bar-modes mode-chip-rail${modeScrollCueClass ? ` ${modeScrollCueClass}` : ''}`}
          >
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

          <div className="filter-bar-sorts" role="group" aria-label={vt(lang, 'skin.status.label')}>
            {SKIN_STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                className="chip"
                aria-pressed={filters.status === st}
                onClick={() => handleStatusClick(st)}
              >
                {st === 2 && <span className="skin-status-dot is-stable" aria-hidden="true" />}
                {st === 1 && <span className="skin-status-dot is-beta" aria-hidden="true" />}
                {statusLabel(st)}
              </button>
            ))}
          </div>
        </div>

        {renderAdvancedDrawer(false)}
      </div>
    </>
  )

  const renderFloatingControls = () => (
    <>
      <div className="dock-search-bar">
        <form className="dock-search-form" onSubmit={handleSubmit}>
          <div className="floating-search has-trailing-action">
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
            <button
              type="button"
              className={`dock-adv-icon-btn${showFloatingAdvanced ? ' is-open' : ''}${hasActiveAdvanced ? ' has-active has-active-filters' : ''}`}
              aria-expanded={showFloatingAdvanced}
              aria-label={showFloatingAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
              title={showFloatingAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
              tabIndex={isDockVisible ? 0 : -1}
              onClick={() => {
                setOpenDockMenu(null)
                setShowFloatingAdvanced((v) => !v)
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 5.5h17l-6.6 7.4v5.1l-3.8 1.7v-6.8L3.5 5.5z" />
              </svg>
              {hasActiveAdvanced && <span className="dock-adv-dot" aria-hidden="true" />}
            </button>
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
            open={openDockMenu === 'mode'}
            dockVisible={isDockVisible}
            layout="grid2"
            onOpen={openModeMenu}
            onClose={closeModeMenu}
            onSelect={handleModeClick}
          />
          <DockFilterMenu
            value={filters.status}
            options={statusMenuOptions}
            ariaLabel={vt(lang, 'skin.status.label')}
            triggerIcon={
              filters.status === 2 ? (
                <span className="skin-status-dot is-stable" aria-hidden="true" />
              ) : filters.status === 1 ? (
                <span className="skin-status-dot is-beta" aria-hidden="true" />
              ) : undefined
            }
            triggerLabel={activeStatusLabel}
            open={openDockMenu === 'status'}
            dockVisible={isDockVisible}
            layout="single"
            onOpen={openStatusMenu}
            onClose={closeStatusMenu}
            onSelect={handleStatusClick}
          />
        </div>
      </div>

      {renderAdvancedDrawer(true)}
    </>
  )

  return (
    <>
      <section className="page-head has-sticky-dock">
        <div className="page-head-row">
          <div>
            <h1>{t('skins.title')}</h1>
            <p className="page-head-sub">
              {filters.showBuy && isLoggedIn
                ? vt(lang, 'skin.filter.ownedHint')
                : t('skins.desc')}
              {!loading && totalCount > 0 && (
                <span className="skin-total-count num">
                  {' · '}
                  {vt(lang, 'skin.filter.totalCount', { count: totalCount.toLocaleString() })}
                </span>
              )}
            </p>
          </div>
          {isLoggedIn && (
            <div className="skin-head-actions">
              <button
                type="button"
                className={filters.showBuy ? 'btn-ink btn-sm' : 'btn-white btn-sm'}
                aria-pressed={filters.showBuy}
                onClick={handleToggleShowBuy}
              >
                {vt(lang, 'skin.filter.ownedOnly')}
              </button>
              <Link href="/store/skin/entry" className="btn-white btn-sm">
                {t('Submit my skin')}
              </Link>
            </div>
          )}
        </div>
      </section>

      {!(filters.showBuy && isLoggedIn) && (
        <>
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
        </>
      )}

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
              const visibleModes = item.modes.slice(0, 3)
              const extraModeCount = Math.max(0, item.modes.length - visibleModes.length)
              const priceLabel = !item.price
                ? t('skins.price.free')
                : t('skins.price.value', { value: item.price })
              const resolvedStatus = resolveSkinCardStatus(
                item.status,
                filters.status,
                filters.showBuy && isLoggedIn,
              )
              const statusBadge = skinStatusBadge(resolvedStatus)

              return (
                <Link
                  key={item.id}
                  href={`/store/skin/detail/${item.id}`}
                  className={`news-card${idx < 18 ? ' stagger-item' : ''}`}
                >
                  <div className="news-card-media">
                    <img
                      src={normalizeSkinCoverUrl(item.cover)}
                      alt={item.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="media-date-pill num">{priceLabel}</span>
                    {filters.showBuy && isLoggedIn ? (
                      <span className="media-badge-right">{t('skins.badge.owned')}</span>
                    ) : statusBadge ? (
                      <span className={`media-status-badge ${statusBadge.className}`}>
                        {statusBadge.label}
                      </span>
                    ) : null}
                  </div>
                  <div className="news-card-body">
                    <div className="skin-card-title-row">
                      <strong>{item.name}</strong>
                      {item.mav && <span className="skin-mav-tag">Malody V</span>}
                    </div>
                    <span className="news-card-author">
                      {item.authorName
                        ? t('skins.creator', { name: item.authorName })
                        : t('skins.creator.unknown')}
                    </span>
                    <div className="skin-card-foot">
                      <div className="skin-card-modes">
                        {visibleModes.map((modeId) => (
                          <span key={modeId} className="pill-tag">
                            <ModeIcon mode={modeId} size={12} />
                            {modeLabel(modeId)}
                          </span>
                        ))}
                        {extraModeCount > 0 && (
                          <span className="pill-tag num">+{extraModeCount}</span>
                        )}
                      </div>
                      <span className="skin-card-meta num">
                        {filters.showBuy && isLoggedIn && item.boughtAt ? (
                          item.boughtAt
                        ) : item.sales !== undefined ? (
                          <>
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M12 3v12m0 0-4-4m4 4 4-4" />
                              <path d="M5 19h14" />
                            </svg>
                            <span>{item.sales}</span>
                          </>
                        ) : null}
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
                  void loadSkins(false, filters, nextPage)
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
