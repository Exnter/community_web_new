import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { fetchStoreListV2, type RespStoreListItem } from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { coverUrl, modeLabelsFromMask } from '../utils/formatters'
import { getOrgParam } from '../utils/locale'
import { ct, MODE_OPTIONS } from '../utils/clarityText'
import RangeSlider from '../components/RangeSlider'
import LoadMoreButton from '../components/LoadMoreButton'
import { BeatmapSkeletonGrid } from '../components/Skeletons'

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

type ChartRow = {
  sid: number
  title: string
  artist: string
  cover: string
  length: number
  bpm: number
  modeLabels: string[]
  lastedit: number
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

const parseFiltersFromSearch = (searchStr: string): ChartFilters => {
  const params = new URLSearchParams(searchStr)
  const modeRaw = params.get('mode')
  const modeNum = modeRaw === null || modeRaw === '' ? -1 : Number(modeRaw)
  const freeRaw = params.get('free')
  const freeNum = freeRaw === null || freeRaw === '' ? -1 : Number(freeRaw)

  const typeRaw = params.get('type')
  const parsedTypes = typeRaw
    ? typeRaw
        .split(',')
        .map((v) => Number(v))
        .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 2)
    : []

  const sortRaw = params.get('sort')
  const sort: ChartFilters['sort'] =
    sortRaw === 'hot' || sortRaw === 'level' || sortRaw === 'time' ? sortRaw : 'time'
  const orderRaw = params.get('order')
  const order: ChartFilters['order'] = orderRaw === 'asc' ? 'asc' : 'desc'

  return {
    keyword: params.get('word') ?? params.get('keyword') ?? '',
    mode: Number.isFinite(modeNum) ? modeNum : -1,
    free: Number.isFinite(freeNum) ? freeNum : -1,
    types: parsedTypes.length ? parsedTypes : [2],
    levelMin: params.get('lvmin') ?? '',
    levelMax: params.get('lvmax') ?? '',
    bpmMin: params.get('bpmmin') ?? '',
    bpmMax: params.get('bpmmax') ?? '',
    lengthMin: params.get('lenmin') ?? '',
    lengthMax: params.get('lenmax') ?? '',
    sort,
    order,
  }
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
  const { location } = useRouter()

  const [filters, setFilters] = useState<ChartFilters>(() =>
    parseFiltersFromSearch(location.search)
  )
  const [charts, setCharts] = useState<ChartRow[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()
  const [showAdvanced, setShowAdvanced] = useState(false)

  const reqTokenRef = useRef(0)
  const orgParam = useMemo(() => getOrgParam(lang), [lang])

  const loadCharts = useCallback(
    async (reset: boolean, activeFilters: ChartFilters, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')

      const numOrUndef = (raw: string) => {
        if (raw.trim() === '') return undefined
        const n = Number(raw)
        return Number.isFinite(n) ? n : undefined
      }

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
            lvmin: numOrUndef(activeFilters.levelMin),
            lvmax: numOrUndef(activeFilters.levelMax),
            bpmmin: numOrUndef(activeFilters.bpmMin),
            bpmmax: numOrUndef(activeFilters.bpmMax),
            lenmin: numOrUndef(activeFilters.lengthMin),
            lenmax: numOrUndef(activeFilters.lengthMax),
          },
          { clientVersion: '6.3.22' }
        )
        if (token !== reqTokenRef.current) return

        if (resp.code !== 0 || !resp.data) {
          setError(t('charts.error.fetch'))
          if (reset) setCharts([])
          setHasMore(false)
          setNext(undefined)
          return
        }

        const mapped: ChartRow[] = resp.data.map((item: RespStoreListItem) => ({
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
        setError(t('charts.error.network'))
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

  // Re-sync whenever URL search changes (e.g. clicking a flyout filter link)
  useEffect(() => {
    const nextFilters = parseFiltersFromSearch(location.search)
    setFilters(nextFilters)
    loadCharts(true, nextFilters)
  }, [location.search, loadCharts])

  const applyFilters = (nextFilters: ChartFilters) => {
    setFilters(nextFilters)
    loadCharts(true, nextFilters)
  }

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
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
            <p className="page-head-sub num">
              {error ? error : t('charts.results.count', { count: charts.length })}
            </p>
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
          <button type="submit" className="btn-ink" disabled={loading}>
            {loading ? t('charts.loading') : t('charts.filter.apply')}
          </button>
          <button
            type="button"
            className="btn-white btn-stable"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? ct(lang, 'filter.advancedClose') : ct(lang, 'filter.advancedOpen')}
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
                  <button type="button" className="btn-ghost" onClick={resetAll}>
                    {t('charts.filter.reset')}
                  </button>
                  <button
                    type="button"
                    className="btn-ink btn-sm"
                    disabled={loading}
                    onClick={() => loadCharts(true, filters)}
                  >
                    {t('charts.filter.apply')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <BeatmapSkeletonGrid count={10} />
        ) : charts.length === 0 ? (
          <div className="empty-state">
            <p>{error || t('charts.results.empty')}</p>
            <button type="button" className="btn-ink btn-sm" onClick={resetAll}>
              {t('charts.filter.reset')}
            </button>
          </div>
        ) : (
          <div className="beatmap-grid stagger-list">
            {charts.map((item) => (
              <Link
                key={item.sid}
                href={`/song/${item.sid}`}
                className="bm-card stagger-item"
              >
                <div className="bm-thumb">
                  <img
                    src={item.cover}
                    alt={item.title}
                    width={92}
                    height={92}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="bm-body">
                  <div className="bm-title">{item.title}</div>
                  <div className="bm-sub">{item.artist}</div>
                  <div className="bm-meta">
                    {item.modeLabels.slice(0, 3).map((m) => (
                      <span key={m} className="pill-tag">
                        {m}
                      </span>
                    ))}
                    <span className="bm-meta-num mono num">
                      {formatDuration(item.length)} · {item.bpm ? `${item.bpm} BPM` : '—'}
                    </span>
                    <span className="bm-meta-num num" style={{ marginInlineStart: 'auto' }}>
                      {formatUpdated(item.lastedit)}
                    </span>
                  </div>
                </div>
              </Link>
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
