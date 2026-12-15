import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  BizError,
  CODE_NOT_LOGIN,
  fetchStoreListV2,
  type RespStoreListItem,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { useAuth } from '../../context/AuthContext'
import { useRouter } from '../../context/RouterContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { coverUrl, modeLabelsFromMask } from '../../utils/formatters'
import { KEY_COUNT_OPTIONS, songMatchesKeyCounts } from '../../utils/chartMode'
import { getOrgParam } from '../../utils/locale'
import { ct, MODE_OPTIONS } from '../../utils/clarityText'
import RangeSlider from '../../components/ClarityRangeSlider'
import BackToTopButton from '../../components/BackToTopButton'
import DockFilterMenu, { type DockFilterOption } from '../../components/DockFilterMenu'
import LoadMoreButton from '../../components/LoadMoreButton'
import ModeIcon from '../../components/ModeIcon'
import BeatmapHoverCard, { type BeatmapCardItem } from '../../components/BeatmapHoverCard'
import { pickBeatmapBgUrl } from '../../components/BeatmapCardBg'
import { BeatmapSkeletonGrid } from '../../components/Skeletons'
import {
  useAdaptiveInfiniteScroll,
  type AdaptiveLoadPlan,
} from '../../hooks/useAdaptiveInfiniteScroll'
import { useStickyDock } from '../../hooks/useStickyDock'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'

type ChartListSnapshot = {
  filters: ChartFilters
  charts: BeatmapCardItem[]
  hasMore: boolean
  next?: number
  showAdvanced: boolean
  orgParam: number
  isLoggedIn: boolean
}

type ChartFilters = {
  keyword: string
  mode: number
  keyCounts: number[]
  free: number
  types: number[]
  levelMin: string
  levelMax: string
  bpmMin: string
  bpmMax: string
  lengthMin: string
  lengthMax: string
  sort: 'time' | 'hot' | 'level'
  order: 'desc' | 'asc'
}

const DEFAULT_FILTERS: ChartFilters = {
  keyword: '',
  mode: -1,
  keyCounts: [],
  free: -1,
  types: [2],
  levelMin: '',
  levelMax: '',
  bpmMin: '',
  bpmMax: '',
  lengthMin: '',
  lengthMax: '',
  sort: 'time',
  order: 'desc',
}

const VALID_MODE_VALUES = new Set(MODE_OPTIONS.map((m) => m.value))
const VALID_KEY_COUNTS = new Set<number>(KEY_COUNT_OPTIONS)

const parseRangeParam = (raw: string | null, min: number, max: number): string => {
  if (raw === null || raw.trim() === '') return ''
  const num = Number(raw.trim())
  if (!Number.isFinite(num)) return ''
  const clamped = Math.min(Math.max(Math.round(num), min), max)
  return String(clamped)
}

const parseFiltersFromSearch = (searchStr: string): ChartFilters => {
  const params = new URLSearchParams(searchStr)
  const modeRaw = params.get('mode')
  const modeNum = modeRaw === null || modeRaw === '' ? -1 : Number(modeRaw)
  const validMode = VALID_MODE_VALUES.has(modeNum) ? modeNum : -1

  const freeRaw = params.get('free')
  const freeNum = freeRaw === null || freeRaw === '' ? -1 : Number(freeRaw)
  const validFree = freeNum === 0 || freeNum === 1 ? freeNum : -1

  const typeRaw = params.get('type')
  const parsedTypes = typeRaw
    ? Array.from(
        new Set(
          typeRaw
            .split(',')
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 2)
        )
      )
    : []

  const keysRaw = params.get('keys')
  const parsedKeyCounts =
    validMode === 0 && keysRaw
      ? Array.from(
          new Set(
            keysRaw
              .split(',')
              .map((v) => Number(v.trim()))
              .filter((n) => VALID_KEY_COUNTS.has(n))
          )
        ).sort((a, b) => a - b)
      : []

  const sortRaw = params.get('sort')
  const sort: ChartFilters['sort'] =
    sortRaw === 'hot' || sortRaw === 'level' || sortRaw === 'time' ? sortRaw : 'time'
  const orderRaw = params.get('order')
  const order: ChartFilters['order'] = orderRaw === 'asc' ? 'asc' : 'desc'

  return {
    keyword: params.get('word') ?? params.get('keyword') ?? '',
    mode: validMode,
    keyCounts: parsedKeyCounts,
    free: validFree,
    types: parsedTypes.length ? parsedTypes : [2],
    levelMin: parseRangeParam(params.get('lvmin'), 0, 100),
    levelMax: parseRangeParam(params.get('lvmax'), 0, 100),
    bpmMin: parseRangeParam(params.get('bpmmin'), 0, 2000),
    bpmMax: parseRangeParam(params.get('bpmmax'), 0, 2000),
    lengthMin: parseRangeParam(params.get('lenmin'), 0, 3600),
    lengthMax: parseRangeParam(params.get('lenmax'), 0, 3600),
    sort,
    order,
  }
}

const buildSearchFromFilters = (f: ChartFilters): string => {
  const sp = new URLSearchParams()
  if (f.keyword.trim()) sp.set('word', f.keyword.trim())
  if (f.mode !== -1) sp.set('mode', String(f.mode))
  if (f.mode === 0 && f.keyCounts.length > 0) {
    const sortedKeys = [...f.keyCounts].sort((a, b) => a - b)
    sp.set('keys', sortedKeys.join(','))
  }
  if (f.free !== -1) sp.set('free', String(f.free))
  const sortedTypes = [...f.types].sort((a, b) => a - b)
  if (!(sortedTypes.length === 1 && sortedTypes[0] === 2) && sortedTypes.length > 0) {
    sp.set('type', sortedTypes.join(','))
  }
  if (f.levelMin.trim()) sp.set('lvmin', f.levelMin.trim())
  if (f.levelMax.trim()) sp.set('lvmax', f.levelMax.trim())
  if (f.bpmMin.trim()) sp.set('bpmmin', f.bpmMin.trim())
  if (f.bpmMax.trim()) sp.set('bpmmax', f.bpmMax.trim())
  if (f.lengthMin.trim()) sp.set('lenmin', f.lengthMin.trim())
  if (f.lengthMax.trim()) sp.set('lenmax', f.lengthMax.trim())
  if (f.sort !== 'time') sp.set('sort', f.sort)
  if (f.order !== 'desc') sp.set('order', f.order)
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

const normalizeRangePair = (minStr: string, maxStr: string): [number | undefined, number | undefined] => {
  const a = minStr.trim() === '' ? undefined : Number(minStr)
  const b = maxStr.trim() === '' ? undefined : Number(maxStr)
  const validA = a !== undefined && Number.isFinite(a) && a >= 0 ? a : undefined
  const validB = b !== undefined && Number.isFinite(b) && b >= 0 ? b : undefined
  if (validA !== undefined && validB !== undefined && validA > validB) {
    return [validB, validA]
  }
  return [validA, validB]
}

const formatDuration = (sec?: number) => {
  if (!sec || !Number.isFinite(sec)) return '—'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const formatUpdated = (ts?: number) => {
  if (!ts) return '—'
  const date = new Date(ts * 1000)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString()
}

export function ChartListPage() {
  const { lang, t } = useI18n()
  const { isLoggedIn, openAuth } = useAuth()
  const { location, navigate, isRestoringBack } = useRouter()
  const orgParam = useMemo(() => getOrgParam(lang), [lang])

  const initialSnap = useMemo(() => {
    if (!isRestoringBack) return undefined
    const snap = readPageSnapshot<ChartListSnapshot>(`chart-list:${location.search}`)
    if (
      snap &&
      snap.charts.length > 0 &&
      snap.orgParam === orgParam &&
      snap.isLoggedIn === isLoggedIn
    ) {
      return snap
    }
    return undefined
    // Read once on mount when returning via Back/POP
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [filters, setFilters] = useState<ChartFilters>(
    () => initialSnap?.filters ?? parseFiltersFromSearch(location.search)
  )
  const [charts, setCharts] = useState<BeatmapCardItem[]>(() => initialSnap?.charts ?? [])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [needLogin, setNeedLogin] = useState(false)
  const [hasMore, setHasMore] = useState(() => initialSnap?.hasMore ?? false)
  const [next, setNext] = useState<number | undefined>(() => initialSnap?.next)
  const [showAdvanced, setShowAdvanced] = useState(() => initialSnap?.showAdvanced ?? false)
  const [showFloatingAdvanced, setShowFloatingAdvanced] = useState(false)
  const [openDockMenu, setOpenDockMenu] = useState<'mode' | 'sort' | null>(null)
  const [staticMobileMenu, setStaticMobileMenu] = useState<'mode' | 'sort' | null>(null)
  const [openPopoverSid, setOpenPopoverSid] = useState<number | null>(null)
  const [resetNonce, setResetNonce] = useState(0)
  const modeRailRef = useRef<HTMLDivElement>(null)
  const [modeScrollCue, setModeScrollCue] = useState({ left: false, right: false })

  const restoredSigRef = useRef<string | null>(
    initialSnap ? `${location.search}|${orgParam}|${isLoggedIn}` : null
  )

  useEffect(() => {
    document.title = `${t('charts.title')} · Malody V`
  }, [t])

  useEffect(() => {
    const el = modeRailRef.current
    if (!el) return
    const sync = () => {
      const maxScroll = el.scrollWidth - el.clientWidth
      const nextLeft = el.scrollLeft > 4
      const nextRight = maxScroll - el.scrollLeft > 4
      setModeScrollCue((prev) =>
        prev.left === nextLeft && prev.right === nextRight
          ? prev
          : { left: nextLeft, right: nextRight },
      )
    }
    sync()
    el.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync, { passive: true })
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(sync)
      ro.observe(el)
    }
    return () => {
      el.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      ro?.disconnect()
    }
  }, [lang])

  usePageAmbient({
    mode: filters.mode >= 0 ? filters.mode : undefined,
  })

  const handleRequestOpenPopover = useCallback((sid: number) => {
    setOpenPopoverSid(sid)
  }, [])

  const handleRequestClosePopover = useCallback((sid: number) => {
    setOpenPopoverSid((prev) => (prev === sid ? null : prev))
  }, [])

  const reqTokenRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const lastSyncedSearchRef = useRef<string | null>(null)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const nextRef = useRef(next)
  nextRef.current = next

  const loadCharts = useCallback(
    async (
      reset: boolean,
      activeFilters: ChartFilters,
      cursor?: number,
      plan?: AdaptiveLoadPlan,
    ) => {
      if (!reset && loadingMoreRef.current) return
      const token = ++reqTokenRef.current
      if (reset) {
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
      setNeedLogin(false)

      const [lvmin, lvmax] = normalizeRangePair(activeFilters.levelMin, activeFilters.levelMax)
      const [bpmmin, bpmmax] = normalizeRangePair(activeFilters.bpmMin, activeFilters.bpmMax)
      const [lenmin, lenmax] = normalizeRangePair(activeFilters.lengthMin, activeFilters.lengthMax)

      const activeKeys = activeFilters.mode === 0 ? activeFilters.keyCounts : []
      const useKeyFilter = activeKeys.length > 0
      const trimmedKeyword = activeFilters.keyword.trim()
      // Single key count without an extra keyword can leverage backend `word=${k}k` index directly,
      // then verify exact chart key counts via `withCharts=1` to eliminate false title/artist hits.
      const singleKeyShortcutWord =
        useKeyFilter && activeKeys.length === 1 && !trimmedKeyword ? `${activeKeys[0]}k` : undefined
      const effectiveWord = trimmedKeyword || singleKeyShortcutWord

      const desiredPages = reset ? 1 : Math.max(1, Math.min(3, plan?.pages ?? 1))
      const maxScanPages = useKeyFilter
        ? singleKeyShortcutWord
          ? Math.max(desiredPages, 3)
          : 4
        : desiredPages
      const desiredItems = reset ? 20 : Math.max(20, plan?.targetItems ?? desiredPages * 20)
      let currentCursor = reset ? 0 : (cursor ?? 0)
      let collected = 0

      try {
        for (let pageIdx = 0; pageIdx < maxScanPages; pageIdx += 1) {
          const remaining = Math.max(20, desiredItems - collected)
          const pageLimit = useKeyFilter
            ? Math.max(40, remaining)
            : reset
              ? undefined
              : remaining
          const resp = await fetchStoreListV2(
            {
              from: currentCursor,
              limit: pageLimit,
              sort: activeFilters.sort,
              order: activeFilters.order,
              org: orgParam,
              mode: activeFilters.mode !== -1 ? activeFilters.mode : undefined,
              free: activeFilters.free !== -1 ? activeFilters.free : undefined,
              type: activeFilters.types.length ? activeFilters.types.join(',') : undefined,
              word: effectiveWord || undefined,
              withCharts: useKeyFilter ? 1 : undefined,
              lvmin,
              lvmax,
              bpmmin,
              bpmmax,
              lenmin,
              lenmax,
            },
            { clientVersion: '6.3.22' }
          )
          if (token !== reqTokenRef.current) return

          if (resp.code === CODE_NOT_LOGIN) {
            setNeedLogin(true)
            setError(t('common.loginRequired'))
            if (reset) setCharts([])
            setHasMore(false)
            setNext(undefined)
            return
          }

          if (resp.code !== 0 || !resp.data) {
            setError(t('charts.error.fetch'))
            if (reset) {
              setCharts([])
              setHasMore(false)
              setNext(undefined)
            } else {
              setLoadMoreError(true)
            }
            return
          }

          const rawBatch = resp.data
          const filteredBatch = useKeyFilter
            ? rawBatch.filter((item) =>
                songMatchesKeyCounts(item.charts, activeKeys, activeFilters.types),
              )
            : rawBatch

          const mapped: BeatmapCardItem[] = filteredBatch.map((item: RespStoreListItem) => ({
            sid: item.sid,
            title: item.title,
            artist: item.artist,
            cover: coverUrl(item.cover),
            bg: pickBeatmapBgUrl(item),
            length: item.length,
            bpm: item.bpm,
            modeLabels: modeLabelsFromMask(item.mode),
            lastedit: item.lastedit,
          }))

          const isInitialChunk = reset && pageIdx === 0
          setCharts((prev) => {
            if (isInitialChunk) return mapped
            const seen = new Set(prev.map((c) => c.sid))
            const fresh = mapped.filter((c) => !seen.has(c.sid))
            return fresh.length > 0 ? [...prev, ...fresh] : prev
          })

          const more = Boolean(resp.hasMore)
          setHasMore(more)
          setNext(resp.next)
          nextRef.current = resp.next

          collected += mapped.length
          if (
            !more ||
            resp.next === undefined ||
            resp.next === currentCursor ||
            rawBatch.length === 0 ||
            collected >= desiredItems
          ) {
            break
          }
          currentCursor = resp.next
        }
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        if (err instanceof BizError && err.code === CODE_NOT_LOGIN) {
          setNeedLogin(true)
          setError(t('common.loginRequired'))
          if (reset) setCharts([])
          setHasMore(false)
          setNext(undefined)
        } else {
          setError(t('charts.error.network'))
          if (reset) {
            setCharts([])
            setHasMore(false)
            setNext(undefined)
          } else {
            setLoadMoreError(true)
          }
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
    [orgParam, t]
  )

  const handleAutoLoadMore = useCallback(
    (plan: AdaptiveLoadPlan) => {
      void loadCharts(false, filtersRef.current, nextRef.current, plan)
    },
    [loadCharts],
  )

  const { sentinelRef } = useAdaptiveInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    paused: loadMoreError || needLogin,
    baseBatchSize: 20,
    maxPages: 3,
    onLoadMore: handleAutoLoadMore,
    resetKey: resetNonce,
  })

  // Re-sync whenever URL search changes (e.g. clicking a flyout filter link or browser Back)
  useEffect(() => {
    const sig = `${location.search}|${orgParam}|${isLoggedIn}`
    if (restoredSigRef.current !== null && restoredSigRef.current === sig) {
      return
    }
    restoredSigRef.current = null
    if (lastSyncedSearchRef.current !== null && lastSyncedSearchRef.current === location.search) {
      lastSyncedSearchRef.current = null
      return
    }
    lastSyncedSearchRef.current = null
    const nextFilters = parseFiltersFromSearch(location.search)
    setFilters(nextFilters)
    loadCharts(true, nextFilters)
  }, [location.search, loadCharts, isLoggedIn, orgParam])

  useEffect(() => {
    if (loading || charts.length === 0) return
    writePageSnapshot<ChartListSnapshot>(`chart-list:${location.search}`, {
      filters,
      charts,
      hasMore,
      next,
      showAdvanced,
      orgParam,
      isLoggedIn,
    })
  }, [location.search, filters, charts, hasMore, next, showAdvanced, orgParam, isLoggedIn, loading])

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
  const openSortMenu = useCallback(() => setOpenDockMenu('sort'), [])
  const closeSortMenu = useCallback(
    () => setOpenDockMenu((cur) => (cur === 'sort' ? null : cur)),
    [],
  )
  const openStaticModeMenu = useCallback(() => setStaticMobileMenu('mode'), [])
  const closeStaticModeMenu = useCallback(
    () => setStaticMobileMenu((cur) => (cur === 'mode' ? null : cur)),
    [],
  )
  const openStaticSortMenu = useCallback(() => setStaticMobileMenu('sort'), [])
  const closeStaticSortMenu = useCallback(
    () => setStaticMobileMenu((cur) => (cur === 'sort' ? null : cur)),
    [],
  )

  const scrollToListTop = () => {
    if (typeof window === 'undefined' || window.scrollY <= 120) return
    window.scrollTo({ top: 0, behavior: window.scrollY > 1800 ? 'auto' : 'smooth' })
  }

  const syncUrlWithFilters = (nextFilters: ChartFilters) => {
    const nextSearch = buildSearchFromFilters(nextFilters)
    if (nextSearch !== location.search) {
      lastSyncedSearchRef.current = nextSearch
      navigate(`${location.pathname}${nextSearch}`, { replace: true, transition: false })
    }
  }

  const applyFilters = (nextFilters: ChartFilters) => {
    const normalized: ChartFilters =
      nextFilters.mode === 0
        ? nextFilters
        : nextFilters.keyCounts.length > 0
          ? { ...nextFilters, keyCounts: [] }
          : nextFilters
    setFilters(normalized)
    syncUrlWithFilters(normalized)
    scrollToListTop()
    loadCharts(true, normalized)
  }

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    syncUrlWithFilters(filters)
    scrollToListTop()
    loadCharts(true, filters)
  }

  const toggleType = (typeVal: number) => {
    const exists = filters.types.includes(typeVal)
    if (exists && filters.types.length <= 1) return
    const nextTypes = exists
      ? filters.types.filter((v) => v !== typeVal)
      : [...filters.types, typeVal]
    applyFilters({ ...filters, types: nextTypes })
  }

  const toggleKeyCount = (keyVal: number) => {
    if (filters.mode !== 0) return
    const exists = filters.keyCounts.includes(keyVal)
    const nextKeyCounts = exists
      ? filters.keyCounts.filter((v) => v !== keyVal)
      : [...filters.keyCounts, keyVal].sort((a, b) => a - b)
    applyFilters({ ...filters, keyCounts: nextKeyCounts })
  }

  const resetAll = (closeFloatingDrawer = false) => {
    setFilters(DEFAULT_FILTERS)
    syncUrlWithFilters(DEFAULT_FILTERS)
    if (closeFloatingDrawer) setShowFloatingAdvanced(false)
    scrollToListTop()
    loadCharts(true, DEFAULT_FILTERS)
  }

  const statusChoices: Array<{ value: number; label: string }> = [
    { value: 2, label: t('charts.filter.typeStable') },
    { value: 1, label: t('charts.filter.typeBeta') },
    { value: 0, label: t('charts.filter.typeAlpha') },
  ]

  const hasActiveAdvanced = useMemo(() => {
    const isDefaultTypes = filters.types.length === 1 && filters.types[0] === 2
    return (
      !isDefaultTypes ||
      (filters.mode === 0 && filters.keyCounts.length > 0) ||
      filters.free !== -1 ||
      filters.order !== 'desc' ||
      filters.levelMin.trim() !== '' ||
      filters.levelMax.trim() !== '' ||
      filters.bpmMin.trim() !== '' ||
      filters.bpmMax.trim() !== '' ||
      filters.lengthMin.trim() !== '' ||
      filters.lengthMax.trim() !== ''
    )
  }, [filters])

  const modeMenuOptions = useMemo<Array<DockFilterOption<number>>>(
    () => [
      { value: -1, label: t('charts.mode.all'), fullWidth: true },
      ...MODE_OPTIONS.map((m) => ({
        value: m.value,
        label: t(m.key),
        icon: <ModeIcon mode={m.value} size={14} />,
      })),
    ],
    [t],
  )

  const sortMenuOptions = useMemo<Array<DockFilterOption<ChartFilters['sort']>>>(
    () => [
      { value: 'time', label: ct(lang, 'sort.time') },
      { value: 'hot', label: ct(lang, 'sort.hot') },
      { value: 'level', label: ct(lang, 'sort.level') },
    ],
    [lang],
  )

  const activeModeLabel = useMemo(() => {
    if (filters.mode === -1) return t('charts.mode.all')
    const found = MODE_OPTIONS.find((m) => m.value === filters.mode)
    return found ? t(found.key) : t('charts.mode.all')
  }, [filters.mode, t])

  const activeSortLabel = useMemo(() => {
    const found = sortMenuOptions.find((s) => s.value === filters.sort)
    return found ? found.label : ct(lang, 'sort.time')
  }, [filters.sort, lang, sortMenuOptions])

  const handleClearFloatingKeyword = () => {
    const sp = new URLSearchParams(location.search)
    const appliedWord = sp.get('word') ?? sp.get('keyword') ?? ''
    if (appliedWord) {
      applyFilters({ ...filters, keyword: '' })
    } else {
      setFilters((prev) => ({ ...prev, keyword: '' }))
    }
  }

  const renderAdvancedDrawer = (isFloating: boolean) => {
    const advOpen = isFloating ? showFloatingAdvanced : showAdvanced
    return (
      /* Progressive Disclosure Drawer (Apple Curtain 0fr -> 1fr) */
      <div className={`adv-drawer-shell${advOpen ? ' is-open' : ''}`}>
        <div className="adv-drawer-inner">
          <div className="adv-drawer">
            <div className="adv-filter-row">
              <div className="adv-filter-cluster">
                <span className="form-label">{t('charts.filter.type')}</span>
                {statusChoices.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    className="chip"
                    aria-pressed={filters.types.includes(st.value)}
                    onClick={() => toggleType(st.value)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <span className="adv-filter-sep" aria-hidden="true" />

              <div className="adv-filter-cluster">
                <span className="form-label">{t('charts.filter.free')}</span>
                {(
                  [
                    [-1, t('charts.filter.freeAll')],
                    [0, t('charts.filter.freeNormal')],
                    [1, t('charts.filter.freeStyle')],
                  ] as Array<[number, string]>
                ).map(([fVal, fLabel]) => (
                  <button
                    key={fVal}
                    type="button"
                    className="chip"
                    aria-pressed={filters.free === fVal}
                    onClick={() => applyFilters({ ...filters, free: fVal })}
                  >
                    {fLabel}
                  </button>
                ))}
              </div>

              <span className="adv-filter-sep" aria-hidden="true" />

              <div className="adv-filter-cluster">
                <span className="form-label">{t('charts.filter.order')}</span>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={filters.order === 'desc'}
                  onClick={() => applyFilters({ ...filters, order: 'desc' })}
                >
                  {ct(lang, 'order.desc')}
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={filters.order === 'asc'}
                  onClick={() => applyFilters({ ...filters, order: 'asc' })}
                >
                  {ct(lang, 'order.asc')}
                </button>
              </div>
            </div>

            {filters.mode === 0 && (
              <>
                <div className="adv-drawer-divider" aria-hidden="true" />
                <div className="adv-filter-row is-key-row">
                  <div className="adv-filter-cluster">
                    <span className="form-label">{ct(lang, 'filter.keyCount')}</span>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={filters.keyCounts.length === 0}
                      onClick={() => {
                        if (filters.keyCounts.length > 0) {
                          applyFilters({ ...filters, keyCounts: [] })
                        }
                      }}
                    >
                      {ct(lang, 'filter.keyCountAll')}
                    </button>
                    {KEY_COUNT_OPTIONS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        className="chip mono num"
                        aria-pressed={filters.keyCounts.includes(k)}
                        onClick={() => toggleKeyCount(k)}
                      >
                        {k}K
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="adv-drawer-divider" aria-hidden="true" />

            <div className="range-grid">
              <RangeSlider
                label={t('charts.filter.level')}
                min={1}
                max={40}
                step={1}
                minValue={filters.levelMin}
                maxValue={filters.levelMax}
                onMinChange={(v) => setFilters((prev) => ({ ...prev, levelMin: v }))}
                onMaxChange={(v) => setFilters((prev) => ({ ...prev, levelMax: v }))}
              />
              <RangeSlider
                label={t('charts.filter.bpm')}
                min={100}
                max={300}
                step={5}
                minValue={filters.bpmMin}
                maxValue={filters.bpmMax}
                onMinChange={(v) => setFilters((prev) => ({ ...prev, bpmMin: v }))}
                onMaxChange={(v) => setFilters((prev) => ({ ...prev, bpmMax: v }))}
              />
              <RangeSlider
                label={t('charts.filter.length')}
                min={25}
                max={400}
                step={5}
                minValue={filters.lengthMin}
                maxValue={filters.lengthMax}
                onMinChange={(v) => setFilters((prev) => ({ ...prev, lengthMin: v }))}
                onMaxChange={(v) => setFilters((prev) => ({ ...prev, lengthMax: v }))}
              />
            </div>

            <div className="adv-drawer-foot">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => resetAll(isFloating)}
              >
                {t('charts.filter.reset')}
              </button>
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={loading}
                onClick={() => {
                  if (isFloating) setShowFloatingAdvanced(false)
                  scrollToListTop()
                  loadCharts(true, filters)
                }}
              >
                {loading && <span className="loading-spinner" aria-hidden="true" />}
                {t('charts.filter.apply')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const hasAnyMobileFilter =
    hasActiveAdvanced ||
    filters.mode !== -1 ||
    filters.keyword.trim() !== '' ||
    filters.sort !== 'time'

  const renderStaticControls = () => (
    <>
      <form className="search-row is-foldable" onSubmit={handleSearchSubmit}>
        <div className="floating-search has-mobile-inline-actions">
          <button
            type="submit"
            className="search-inline-submit"
            aria-label={t('search.submit')}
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
            aria-label={t('charts.filter.keyword')}
            value={filters.keyword}
            placeholder={t('charts.filter.keywordPlaceholder')}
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
          {loading ? t('charts.loading') : t('search.submit')}
        </button>
        <button
          type="button"
          className="btn-white btn-stable adv-toggle-btn"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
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
            ariaLabel={t('charts.filter.mode')}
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
            onSelect={(mode) => applyFilters({ ...filters, mode })}
          />
          <DockFilterMenu
            value={filters.sort}
            options={sortMenuOptions}
            ariaLabel={t('charts.filter.sort')}
            triggerIcon={(
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 4.25h7.5M2.5 8h5.5M2.5 11.75h3.5M12 3.5v9M10 10.5l2 2 2-2" />
              </svg>
            )}
            triggerLabel={activeSortLabel}
            open={staticMobileMenu === 'sort'}
            dockVisible
            layout="single"
            align="start"
            portal
            className={`is-inline${filters.sort !== 'time' ? ' is-filtered' : ''}`}
            onOpen={openStaticSortMenu}
            onClose={closeStaticSortMenu}
            onSelect={(sort) => applyFilters({ ...filters, sort })}
          />
          {hasAnyMobileFilter && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => resetAll(false)}
            >
              {t('charts.filter.reset')}
            </button>
          )}
        </div>

        <div className="filter-bar desktop-expanded-filters">
          <div
            ref={modeRailRef}
            className={`filter-bar-modes mode-chip-rail${modeScrollCue.left ? ' has-scroll-left' : ''}${modeScrollCue.right ? ' has-scroll-right' : ''}`}
          >
            <button
              type="button"
              className="chip"
              aria-pressed={filters.mode === -1}
              onClick={() => applyFilters({ ...filters, mode: -1 })}
            >
              {t('charts.mode.all')}
            </button>
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className="chip"
                aria-pressed={filters.mode === m.value}
                onClick={() => applyFilters({ ...filters, mode: m.value })}
              >
                <ModeIcon mode={m.value} size={14} />
                {t(m.key)}
              </button>
            ))}
          </div>

          <div className="filter-bar-sorts">
            {sortMenuOptions.map((s) => (
              <button
                key={s.value}
                type="button"
                className="chip"
                aria-pressed={filters.sort === s.value}
                onClick={() => applyFilters({ ...filters, sort: s.value })}
              >
                {s.label}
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
        <form className="dock-search-form" onSubmit={handleSearchSubmit}>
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
              aria-label={t('charts.filter.keyword')}
              placeholder={t('charts.filter.keywordPlaceholder')}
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
              className={`dock-adv-icon-btn${hasActiveAdvanced ? ' has-active-filters' : ''}`}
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
            {loading ? t('charts.loading') : t('search.submit')}
          </button>
        </form>

        <div className="dock-filter-menus">
          <DockFilterMenu
            value={filters.mode}
            options={modeMenuOptions}
            ariaLabel={t('charts.filter.mode')}
            triggerIcon={filters.mode !== -1 ? <ModeIcon mode={filters.mode} size={14} /> : undefined}
            triggerLabel={activeModeLabel}
            open={openDockMenu === 'mode'}
            dockVisible={isDockVisible}
            layout="grid2"
            onOpen={openModeMenu}
            onClose={closeModeMenu}
            onSelect={(mode) => applyFilters({ ...filters, mode })}
          />
          <DockFilterMenu
            value={filters.sort}
            options={sortMenuOptions}
            ariaLabel={t('charts.filter.sort')}
            triggerIcon={(
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 4.25h7.5M2.5 8h5.5M2.5 11.75h3.5M12 3.5v9M10 10.5l2 2 2-2" />
              </svg>
            )}
            triggerLabel={activeSortLabel}
            open={openDockMenu === 'sort'}
            dockVisible={isDockVisible}
            layout="single"
            onOpen={openSortMenu}
            onClose={closeSortMenu}
            onSelect={(sort) => applyFilters({ ...filters, sort })}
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
            <h1>{t('charts.title')}</h1>
            <p className="page-head-sub">{t('charts.desc')}</p>
          </div>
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
        {error && charts.length > 0 && (
          <div className="clarity-notice is-error">{error}</div>
        )}
        {loading ? (
          <BeatmapSkeletonGrid count={10} />
        ) : charts.length === 0 ? (
          <div className="empty-state">
            <p>{error || t('charts.results.empty')}</p>
            {needLogin ? (
              <button
                type="button"
                className="btn-ink btn-sm"
                onClick={() => openAuth('signin')}
              >
                {t('topbar.signIn')}
              </button>
            ) : (
              <button type="button" className="btn-ink btn-sm" onClick={() => resetAll(false)}>
                {t('charts.filter.reset')}
              </button>
            )}
          </div>
        ) : (
          <div className="beatmap-grid stagger-list">
            {charts.map((item) => (
              <BeatmapHoverCard
                key={item.sid}
                item={item}
                activeMode={filters.mode}
                activeKeyCounts={filters.mode === 0 ? filters.keyCounts : []}
                isOpen={openPopoverSid === item.sid}
                onRequestOpen={handleRequestOpenPopover}
                onRequestClose={handleRequestClosePopover}
                formatDuration={formatDuration}
                formatUpdated={formatUpdated}
              />
            ))}
          </div>
        )}

        {!loading && charts.length > 0 && (hasMore || loadingMore) && (
          <div ref={sentinelRef} className="auto-load-sentinel" aria-live="polite">
            {loadingMore ? (
              <div className="auto-load-indicator">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{t('charts.loading')}</span>
              </div>
            ) : loadMoreError && hasMore ? (
              <LoadMoreButton
                label={t('charts.loadMore')}
                loadingLabel={t('charts.loading')}
                loading={false}
                onClick={() => {
                  setLoadMoreError(false)
                  void loadCharts(false, filters, next)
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

export default ChartListPage
