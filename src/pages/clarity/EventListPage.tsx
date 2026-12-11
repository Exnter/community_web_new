import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchStoreEvents, type RespStoreEventItem } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { isOrgMember } from '../../utils/auth'
import { coverUrl } from '../../utils/formatters'
import { buildEventStatus, parseEventDate } from '../../utils/events'
import LoadMoreButton from '../../components/LoadMoreButton'
import { CardSkeletonGrid3 } from '../../components/Skeletons'
import { SubtabsBar } from '../../components/SubtabsBar'

const parseActiveParam = (search: string): boolean => {
  const val = new URLSearchParams(search).get('active')
  return val === '0' ? false : true
}

export function EventListPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { isLoggedIn, groups } = useAuth()

  const canManage = useMemo(() => isLoggedIn && isOrgMember(groups), [isLoggedIn, groups])
  const [activeOnly, setActiveOnly] = useState<boolean>(() =>
    parseActiveParam(location.search)
  )
  const [events, setEvents] = useState<RespStoreEventItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()

  const reqTokenRef = useRef(0)

  useEffect(() => {
    setActiveOnly(parseActiveParam(location.search))
  }, [location.search])

  const loadEvents = useCallback(
    async (reset: boolean, onlyActive: boolean, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')

      try {
        const resp = await fetchStoreEvents({
          active: onlyActive ? 1 : 0,
          from: reset ? 0 : (cursor ?? 0),
        })
        if (token !== reqTokenRef.current) return
        if (resp.code !== 0 || !resp.data) {
          setError(t('events.error.fetch'))
          if (reset) setEvents([])
          setHasMore(false)
          setNext(undefined)
          return
        }
        setEvents((prev) => (reset ? resp.data! : [...prev, ...resp.data!]))
        setHasMore(Boolean(resp.hasMore))
        setNext(resp.next)
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('events.error.network'))
        if (reset) setEvents([])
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
    loadEvents(true, activeOnly)
  }, [activeOnly, loadEvents])

  const formatDate = (ts?: string | number) => {
    const parsed = parseEventDate(ts)
    return parsed ? parsed.toLocaleDateString() : t('events.time.unknown')
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('events.title')}</h1>
            <p className="page-head-sub">{t('events.desc')}</p>
          </div>
          {canManage && (
            <Link href="/score/event/edit" className="btn-ink">
              + {t('events.create')}
            </Link>
          )}
        </div>

        <SubtabsBar activeKey={activeOnly}>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={activeOnly}
            onClick={() => setActiveOnly(true)}
          >
            {t('events.filter.activeOnly')}
          </button>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={!activeOnly}
            onClick={() => setActiveOnly(false)}
          >
            {t('events.listTitle')}
          </button>
        </SubtabsBar>
      </section>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        {loading ? (
          <CardSkeletonGrid3 count={6} />
        ) : events.length === 0 ? (
          <div className="empty-state">
            <p>{t('events.results.empty')}</p>
          </div>
        ) : (
          <div className="news-grid-3 stagger-list">
            {events.map((item) => {
              const status = buildEventStatus(item.start, item.end)
              const href = item.wiki
                ? `/wiki/${item.wiki}`
                : `/score/event?eid=${item.eid}`
              return (
                <Link key={item.eid} href={href} className="news-card stagger-item">
                  <div className="news-card-media">
                    <img
                      src={coverUrl(item.cover)}
                      alt={item.name ?? ''}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="media-date-pill">
                      {t(`events.status.${status}`)}
                    </span>
                  </div>
                  <div className="news-card-body">
                    <strong>{item.name ?? t('events.name.untitled')}</strong>
                    <span className="news-card-author num">
                      {formatDate(item.start)} — {formatDate(item.end)}
                    </span>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {hasMore && !loading && (
          <LoadMoreButton
            label={t('events.loadMore')}
            loadingLabel={t('events.loading')}
            loading={loadingMore}
            onClick={() => loadEvents(false, activeOnly, next)}
          />
        )}
      </section>
    </>
  )
}

export default EventListPage
