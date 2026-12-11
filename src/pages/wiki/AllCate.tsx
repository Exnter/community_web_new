import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchSpecialList } from '../../network/pageWeb'
import { listOf, pageCountOf } from '../../utils/response'
import { vt } from '../../utils/v3Text'

type CateItem = { id: number | string; name?: string }
type Model = { items: CateItem[]; total: number }
const FALLBACK: Model = { items: [], total: 1 }

export default function AllCate() {
  const { lang } = useI18n()
  const [page, setPage] = useState(1)

  useEffect(() => {
    document.title = `${vt(lang, 'cate.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Model>(
    async () => {
      const resp = await fetchSpecialList('cate', page)
      return {
        items: listOf<CateItem>(resp, ['items', 'list']),
        total: pageCountOf(resp),
      }
    },
    [page],
    FALLBACK,
  )

  const items = data.items ?? []
  const total = Math.max(1, data.total || 1)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/wiki/2147" fallbackLabel="Wiki" />
          <div style={{ display: 'flex', gap: 8 }}>
            <Link href="/page/latest" className="btn-white btn-sm">
              {vt(lang, 'nav.latest')}
            </Link>
            <Link href="/page/all" className="btn-white btn-sm">
              {vt(lang, 'nav.allPages')}
            </Link>
          </div>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'cate.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'cate.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-cate-cloud" aria-busy="true">
            {Array.from({ length: 18 }).map((_, i) => (
              <div key={i} className="skel-block" style={{ inlineSize: 72 + (i % 4) * 24, blockSize: 32, borderRadius: 999 }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'cate.empty')}</p>
          </div>
        ) : (
          <div className="v3-cate-cloud">
            {items.map((item) => (
              <Link key={item.id} href={`/page/cate/${item.id}`} className="v3-cate-pill">
                {item.name}
              </Link>
            ))}
          </div>
        )}

        {total > 1 && !loading && (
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
              {page} / {total}
            </span>
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page >= total}
              onClick={() => setPage((p) => Math.min(total, p + 1))}
            >
              {vt(lang, 'talk.inbox.next')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
