import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import AvatarImage from '../../components/AvatarImage'
import ModeIcon from '../../components/ModeIcon'
import { useLoad } from '../../lib/useLoad'
import { fetchEventRank } from '../../network/pageContent'
import { avatarUrl, coverUrl, modeLabel } from '../../utils/formatters'
import { asString as s, num as n, asArray } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import { parsePositiveIntId } from '../../utils/security'

type EventRankData = {
  record: Rec
  charts: Rec[]
  list: Rec[]
  cover: string
  total: number
}
const FALLBACK: EventRankData = { record: {}, charts: [], list: [], cover: '', total: 1 }

export default function EventRank() {
  const { lang, t } = useI18n()
  const { pathname } = useLocation()
  const m = pathname.match(/^\/score\/event_rank\/(\d+)\/?$/)
  const eid = parsePositiveIntId(m?.[1]) ?? 0
  const [page, setPage] = useState(1)

  const { data, loading } = useLoad<EventRankData>(
    async () => {
      if (eid <= 0) return FALLBACK
      const res = (await fetchEventRank(eid, page)) as Rec
      const d: Rec =
        res?.data && !Array.isArray(res.data) && typeof res.data === 'object'
          ? (res.data as Rec)
          : {}
      return {
        record: (d.record ?? res.record ?? {}) as Rec,
        charts: asArray<Rec>(d.charts ?? res.charts ?? d.data ?? []),
        list: asArray<Rec>(d.list ?? d.rank ?? res.list ?? []),
        cover: s(d.cover ?? res.cover),
        total: Math.max(1, n(d.total ?? res.total, 1)),
      }
    },
    [eid, page],
    FALLBACK,
  )

  const record = data.record

  useEffect(() => {
    if (eid > 0) {
      document.title = `${s(record.name) || t('Event record')} · Malody V`
    }
  }, [eid, record.name, t])

  if (eid <= 0) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/score/event" fallbackLabel={t('nav.events')} />
          {eid > 0 && (
            <Link href={`/score/event?eid=${eid}`} className="btn-white btn-sm">
              #{eid} →
            </Link>
          )}
        </div>

        <div className="page-head-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {data.cover && (
              <img
                src={coverUrl(data.cover)}
                alt={s(record.name)}
                style={{ inlineSize: 72, blockSize: 72, borderRadius: 16, objectFit: 'cover' }}
              />
            )}
            <div>
              <h1>{s(record.name) || t('Event record')}</h1>
              {(record.start_time || record.end_time) && (
                <p className="page-head-sub num">
                  {s(record.start_time)} — {s(record.end_time)} (UTC)
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {data.charts.length > 0 && (
          <div className="v3-daily-grid">
            {data.charts.map((item: Rec, i: number) => {
              const chart: Rec = (item.chart ?? item) as Rec
              const song: Rec = (chart.song ?? {}) as Rec
              const modeId = n(chart.mode, 0)
              const chartId = n(chart.id, 0)
              const cardInner = (
                <>
                  <img
                    className="v3-daily-cover"
                    src={coverUrl(s(song.cover_url ?? song.cover))}
                    alt={s(song.title)}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="v3-daily-body">
                    <div className="v3-daily-title">{s(song.title)}</div>
                    <div className="v3-daily-meta">
                      <span className="pill-tag">
                        <ModeIcon mode={modeId} size={12} />
                        {modeLabel(modeId)}
                      </span>
                      <span>{s(chart.version)}</span>
                      {Boolean(item.finish) && <span className="pill-tag is-ink">{vt(lang, 'common.complete')}</span>}
                    </div>
                  </div>
                </>
              )
              return chartId > 0 ? (
                <Link href={`/chart/${chartId}`} className="v3-daily-card" key={`${chartId}-${i}`}>
                  {cardInner}
                </Link>
              ) : (
                <article className="v3-daily-card" key={`chart-${i}`}>
                  {cardInner}
                </article>
              )
            })}
          </div>
        )}

        {loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: '52%', blockSize: 16 }} />
              </div>
            ))}
          </div>
        ) : (
          <article className="v3-config-sheet">
            <div className="v3-config-head">
              <div className="v3-config-title-group">
                <h2 className="v3-config-title">{t('Ranking')}</h2>
                <span className="pill-tag mono num">{data.list.length}</span>
              </div>
            </div>

            <div className="v3-config-body">
              <div className="v3-config-grid-wrap">
                <div className="v3-config-cols is-eventrank is-readonly" aria-hidden="true">
                  <span>#</span>
                  <span>{t('Player')}</span>
                  <span className="is-right">{t('Score')}</span>
                </div>
                <div className="v3-config-rows">
                  {data.list.length === 0 ? (
                    <div className="v3-config-empty">{t('No data')}</div>
                  ) : (
                    data.list.map((item: Rec, i: number) => {
                      const uid = n(item.user_id ?? item.uid ?? item.user, 0)
                      const name = s(item.user_id__username ?? item.username ?? item.name) || `UID ${uid}`
                      const rank = (page - 1) * 20 + i + 1
                      const rowInner = (
                        <>
                          <div>
                            <span className={`rank-circle${rank === 1 ? ' is-top' : ''}${rank <= 3 ? ' is-podium' : ''}`}>
                              {rank}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                            <AvatarImage
                              src={avatarUrl(s(item.avatar), uid, 64)}
                              seed={uid || name}
                              ringUid={uid}
                              showRing
                              alt={name}
                              width={32}
                              height={32}
                              className="avatar-img"
                            />
                            <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{name}</span>
                          </div>
                          <div className="num is-right" style={{ fontWeight: 600, color: 'var(--ink-900)' }}>
                            {n(item.total ?? item.score, 0).toLocaleString()}
                          </div>
                        </>
                      )
                      return uid > 0 ? (
                        <Link
                          key={`${uid}-${i}`}
                          href={`/accounts/user/${uid}`}
                          className="v3-config-row is-eventrank is-readonly is-row-link"
                        >
                          {rowInner}
                        </Link>
                      ) : (
                        <div key={`${uid}-${i}`} className="v3-config-row is-eventrank is-readonly">
                          {rowInner}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          </article>
        )}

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
