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
import { coverUrl, modeLabelsFromMask } from '../../utils/formatters'
import { getOrgParam } from '../../utils/locale'
import { ct, MODE_OPTIONS } from '../../utils/clarityText'
import RangeSlider from '../../components/ClarityRangeSlider'
import LoadMoreButton from '../../components/LoadMoreButton'
import ModeIcon from '../../components/ModeIcon'
import BeatmapHoverCard, { type BeatmapCardItem } from '../../components/BeatmapHoverCard'
import { BeatmapSkeletonGrid } from '../../components/Skeletons'

type ChartFilters = {
  keyword: string
  mode: number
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

  const sortRaw = params.get('sort')
  const sort: ChartFilters['sort'] =
    sortRaw === 'hot' || sortRaw === 'level' || sortRaw === 'time' ? sortRaw : 'time'
  const orderRaw = params.get('order')
  const order: ChartFilters['order'] = orderRaw === 'asc' ? 'asc' : 'desc'

  return {
    keyword: params.get('word') ?? params.get('keyword') ?? '',
    mode: validMode,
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
  const { location, navigate } = useRouter()

  const [filters, setFilters] = useState<ChartFilters>(() =>
    parseFiltersFromSearch(location.search)
  )
  const [charts, setCharts] = useState<BeatmapCardItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [needLogin, setNeedLogin] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [openPopoverSid, setOpenPopoverSid] = useState<number | null>(null)

  useEffect(() => {
    document.title = `${t('charts.title')} · Malody V`
  }, [t])

  const handleRequestOpenPopover = useCallback((sid: number) => {
    setOpenPopoverSid(sid)
  }, [])

  const handleRequestClosePopover = useCallback((sid: number) => {
    setOpenPopoverSid((prev) => (prev === sid ? null : prev))
  }, [])

  const reqTokenRef = useRef(0)
  const lastSyncedSearchRef = useRef<string | null>(null)
  const orgParam = useMemo(() => getOrgParam(lang), [lang])

  const loadCharts = useCallback(
    async (reset: boolean, activeFilters: ChartFilters, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')
      setNeedLogin(false)

      const [lvmin, lvmax] = normalizeRangePair(activeFilters.levelMin, activeFilters.levelMax)
      const [bpmmin, bpmmax] = normalizeRangePair(activeFilters.bpmMin, activeFilters.bpmMax)
      const [lenmin, lenmax] = normalizeRangePair(activeFilters.lengthMin, activeFilters.lengthMax)

      try {
        const resp = await fetchStoreListV2(
          {
            from: reset ? 0 : (cursor ?? 0),
            sort: activeFilters.sort,
            order: activeFilters.order,
            org: orgParam,
            mode: activeFilters.mode !== -1 ? activeFilters.mode : undefined,
            free: activeFilters.free !== -1 ? activeFilters.free : undefined,
            type: activeFilters.types.length ? activeFilters.types.join(',') : undefined,
            word: activeFilters.keyword.trim() || undefined,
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
          if (reset) setCharts([])
          setHasMore(false)
          setNext(undefined)
          return
        }

        const mapped: BeatmapCardItem[] = resp.data.map((item: RespStoreListItem) => ({
          sid: item.sid,
          title: item.title,
          artist: item.artist,
          cover: coverUrl(item.cover),
          length: item.length,
          bpm: item.bpm,
          modeLabels: modeLabelsFromMask(item.mode),
          lastedit: item.lastedit,
        }))

        setCharts((prev) => (reset ? mapped : [...prev, ...mapped]))
        setHasMore(Boolean(resp.hasMore))
        setNext(resp.next)
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        if (err instanceof BizError && err.code === CODE_NOT_LOGIN) {
          setNeedLogin(true)
          setError(t('common.loginRequired'))
        } else {
          setError(t('charts.error.network'))
        }
        if (reset) setCharts([])
        setHasMore(false)
        setNext(undefined)
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else setLoadingMore(false)
        }
      }
    },
    [orgParam, t]
  )

  // Re-sync whenever URL search changes (e.g. clicking a flyout filter link or browser Back)
  useEffect(() => {
    if (lastSyncedSearchRef.current !== null && lastSyncedSearchRef.current === location.search) {
      lastSyncedSearchRef.current = null
      return
    }
    lastSyncedSearchRef.current = null
    const nextFilters = parseFiltersFromSearch(location.search)
    setFilters(nextFilters)
    loadCharts(true, nextFilters)
  }, [location.search, loadCharts, isLoggedIn])

  const syncUrlWithFilters = (nextFilters: ChartFilters) => {
    const nextSearch = buildSearchFromFilters(nextFilters)
    if (nextSearch !== location.search) {
      lastSyncedSearchRef.current = nextSearch
      navigate(`${location.pathname}${nextSearch}`, { replace: true, transition: false })
    }
  }

  const applyFilters = (nextFilters: ChartFilters) => {
    setFilters(nextFilters)
    syncUrlWithFilters(nextFilters)
    loadCharts(true, nextFilters)
  }

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    syncUrlWithFilters(filters)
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

  const resetAll = () => {
    setFilters(DEFAULT_FILTERS)
    syncUrlWithFilters(DEFAULT_FILTERS)
    loadCharts(true, DEFAULT_FILTERS)
  }

  const statusChoices: Array<{ value: number; label: string }> = [
    { value: 2, label: t('charts.filter.typeStable') },
    { value: 1, label: t('charts.filter.typeBeta') },
    { value: 0, label: t('charts.filter.typeAlpha') },
  ]

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('charts.title')}</h1>
            <p className="page-head-sub">{t('charts.desc')}</p>
          </div>
        </div>

        <form className="search-row" onSubmit={handleSearchSubmit}>
          <label className="floating-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ color: 'var(--ink-400)', flex: 'none' }} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={filters.keyword}
              placeholder={t('charts.filter.keywordPlaceholder')}
              onChange={(e) => setFilters((prev) => ({ ...prev, keyword: e.target.value }))}
            />
          </label>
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
          <div className="filter-bar">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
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

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(
                [
                  ['time', ct(lang, 'sort.time')],
                  ['hot', ct(lang, 'sort.hot')],
                  ['level', ct(lang, 'sort.level')],
                ] as Array<[ChartFilters['sort'], string]>
              ).map(([sKey, sLabel]) => (
                <button
                  key={sKey}
                  type="button"
                  className="chip"
                  aria-pressed={filters.sort === sKey}
                  onClick={() => applyFilters({ ...filters, sort: sKey })}
                >
                  {sLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Progressive Disclosure Drawer (Apple Curtain 0fr -> 1fr) */}
          <div className={`adv-drawer-shell${showAdvanced ? ' is-open' : ''}`}>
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
                    min={60}
                    max={400}
                    step={10}
                    minValue={filters.lengthMin}
                    maxValue={filters.lengthMax}
                    onMinChange={(v) => setFilters((prev) => ({ ...prev, lengthMin: v }))}
                    onMaxChange={(v) => setFilters((prev) => ({ ...prev, lengthMax: v }))}
                  />
                </div>

                <div className="adv-drawer-foot">
                  <button type="button" className="btn-ghost" onClick={resetAll}>
                    {t('charts.filter.reset')}
                  </button>
                  <button
                    type="button"
                    className="btn-ink btn-sm"
                    disabled={loading}
                    onClick={() => loadCharts(true, filters)}
                  >
                    {loading && <span className="loading-spinner" aria-hidden="true" />}
                    {t('charts.filter.apply')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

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
              <button type="button" className="btn-ink btn-sm" onClick={resetAll}>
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
                isOpen={openPopoverSid === item.sid}
                onRequestOpen={handleRequestOpenPopover}
                onRequestClose={handleRequestClosePopover}
                formatDuration={formatDuration}
                formatUpdated={formatUpdated}
              />
            ))}
          </div>
        )}

        {hasMore && !loading && (
          <LoadMoreButton
            label={t('charts.loadMore')}
            loadingLabel={t('charts.loading')}
            loading={loadingMore}
            onClick={() => loadCharts(false, filters, next)}
          />
        )}
      </section>
    </>
  )
}

export default ChartListPage
