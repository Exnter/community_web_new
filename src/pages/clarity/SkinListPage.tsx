import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchSkinList, type RespSkinListItem } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { coverUrl, modeLabelsFromMask } from '../../utils/formatters'
import { MODE_OPTIONS } from '../../utils/clarityText'
import LoadMoreButton from '../../components/LoadMoreButton'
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
  const { t } = useI18n()
  const { location } = useRouter()
  const { isLoggedIn } = useAuth()

  const [filters, setFilters] = useState<SkinFilters>(() =>
    parseInitialFilters(location.search)
  )
  const [skins, setSkins] = useState<RespSkinListItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()

  const reqTokenRef = useRef(0)

  const loadSkins = useCallback(
    async (reset: boolean, active: SkinFilters, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')

      try {
        const resp = await fetchSkinList({
          mode: active.mode,
          from: reset ? 0 : (cursor ?? 0),
          word: active.keyword.trim() || undefined,
        })
        if (token !== reqTokenRef.current) return
        if (resp.code !== 0 || !resp.data) {
          setError(t('skins.error.fetch'))
          if (reset) setSkins([])
          setHasMore(false)
          setNext(undefined)
          return
        }
        setSkins((prev) => (reset ? resp.data! : [...prev, ...resp.data!]))
        setHasMore(Boolean(resp.hasMore))
        setNext(resp.next)
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('skins.error.network'))
        if (reset) setSkins([])
        setHasMore(false)
        setNext(undefined)
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else setLoadingMore(false)
        }
      }
    },
    [t]
  )

  useEffect(() => {
    const nextFilters = parseInitialFilters(location.search)
    setFilters(nextFilters)
    loadSkins(true, nextFilters)
  }, [loadSkins, location.search])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    loadSkins(true, filters)
  }

  const handleModeClick = (mode: number) => {
    const nextFilters = { ...filters, mode }
    setFilters(nextFilters)
    loadSkins(true, nextFilters)
  }

  const handleReset = () => {
    const clean = { mode: -1, keyword: '' }
    setFilters(clean)
    loadSkins(true, clean)
  }

  return (
    <>
      <section className="page-head">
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

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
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
      </section>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        {loading ? (
          <CardSkeletonGrid3 count={6} />
        ) : skins.length === 0 ? (
          <div className="empty-state">
            <p>{t('skins.results.empty')}</p>
          </div>
        ) : (
          <div className="news-grid-3 stagger-list">
            {skins.map((item) => {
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
                  className="news-card stagger-item"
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

        {hasMore && !loading && (
          <LoadMoreButton
            label={t('skins.loadMore')}
            loadingLabel={t('skins.loading')}
            loading={loadingMore}
            onClick={() => loadSkins(false, filters, next)}
          />
        )}
      </section>
    </>
  )
}

export default SkinListPage
