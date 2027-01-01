import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n, type Locale } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchLimitList } from '../../network/pageWeb'
import { avatarUidUrl } from '../../utils/formatters'
import { asString as s, asArray, num } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type LimitData = { items: Rec[]; total: number }
const FALLBACK: LimitData = { items: [], total: 1 }

const LIMIT_BITS = [1, 2, 4, 8, 16, 32, 64, 128] as const

const decodeLimits = (level: number, lang: Locale): string[] => {
  const tags: string[] = []
  for (const bit of LIMIT_BITS) {
    if ((level & bit) > 0) tags.push(vt(lang, `limit.type.${bit}`))
  }
  return tags
}

export default function Limit() {
  const { lang } = useI18n()
  const [page, setPage] = useState(1)

  useEffect(() => {
    document.title = `${vt(lang, 'limit.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<LimitData>(
    async () => {
      const res = (await fetchLimitList(page)) as Rec
      const d: Rec = (res?.data ?? {}) as Rec
      return {
        items: asArray<Rec>(d.list ?? d.items ?? d.data ?? res?.data ?? res),
        total: Math.max(1, num(d.total ?? d.pages ?? res?.total, 1)),
      }
    },
    [page],
    FALLBACK,
  )

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/page/all/player" fallbackLabel={vt(lang, 'limit.colUser')} />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'limit.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'limit.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: '28%', blockSize: 15 }} />
                <div className="skel-block" style={{ inlineSize: '34%', blockSize: 15 }} />
                <div className="skel-block" style={{ inlineSize: '20%', blockSize: 15, marginInlineStart: 'auto' }} />
              </div>
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'limit.empty')}</p>
          </div>
        ) : (
          <article className="v3-config-sheet">
            <div className="v3-config-head">
              <div className="v3-config-title-group">
                <h2 className="v3-config-title">{vt(lang, 'limit.title')}</h2>
                <span className="pill-tag mono num">{data.items.length}</span>
              </div>
            </div>

            <div className="v3-config-body">
              <div className="v3-config-grid-wrap">
                <div className="v3-config-cols is-limit is-readonly" aria-hidden="true">
                  <span>{vt(lang, 'limit.colUser')}</span>
                  <span>{vt(lang, 'limit.colType')}</span>
                  <span className="is-right">{vt(lang, 'limit.colRelease')}</span>
                </div>
                <div className="v3-config-rows">
                  {data.items.map((item: Rec, i: number) => {
                    const u: Rec = (item.user ?? item) as Rec
                    const uid = num(u.id ?? u.uid ?? item.uid ?? item.user_id, 0)
                    const name = s(u.username ?? item.username ?? item.name) || '—'
                    const tags = decodeLimits(num(item.level), lang)
                    const release = s(item.end_str ?? item.end ?? item.time_str) || '—'
                    const rowInner = (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                          {uid > 0 && (
                            <AvatarImage
                              src={avatarUidUrl(uid)}
                              seed={uid}
                              ringUid={uid}
                              showRing
                              alt={name}
                              width={30}
                              height={30}
                              className="avatar-img"
                            />
                          )}
                          <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{name}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {tags.length > 0 ? (
                            tags.map((tag) => (
                              <span key={tag} className="pill-tag">
                                {tag}
                              </span>
                            ))
                          ) : (
                            <span style={{ color: 'var(--ink-400)' }}>—</span>
                          )}
                        </div>
                        <div className="num is-right" style={{ whiteSpace: 'nowrap', color: 'var(--ink-500)' }}>
                          {release}
                        </div>
                      </>
                    )
                    return uid > 0 ? (
                      <Link
                        key={`${uid}-${i}`}
                        href={`/accounts/user/${uid}`}
                        className="v3-config-row is-limit is-readonly is-row-link"
                      >
                        {rowInner}
                      </Link>
                    ) : (
                      <div key={`${uid}-${i}`} className="v3-config-row is-limit is-readonly">
                        {rowInner}
                      </div>
                    )
                  })}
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
