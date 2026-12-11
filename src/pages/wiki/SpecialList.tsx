import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchSpecialList } from '../../network/pageWeb'
import { asArray, num } from '../../utils/data'
import { vt } from '../../utils/v3Text'

type SpecialItem = { id: number | string; name?: string }
type Model = { items: SpecialItem[]; total: number }
const FALLBACK: Model = { items: [], total: 1 }

export default function SpecialList() {
  const { lang } = useI18n()
  const { name: rawName = 'cate' } = useParams()
  const name: 'cate' | 'tmpl' = rawName === 'tmpl' ? 'tmpl' : 'cate'
  const isTmpl = name === 'tmpl'
  const [page, setPage] = useState(1)

  useEffect(() => {
    document.title = `${vt(lang, isTmpl ? 'tmpl.title' : 'cate.title')} · Malody V`
  }, [lang, isTmpl])

  const { data, loading } = useLoad<Model>(
    async () => {
      const resp: any = await fetchSpecialList(name, page)
      const p: any = resp?.data ?? resp
      return {
        items: asArray<SpecialItem>(p?.items ?? p?.list ?? p),
        total: Math.max(1, num(p?.total, 1)),
      }
    },
    [name, page],
    FALLBACK,
  )

  const items = data.items ?? []
  const total = Math.max(1, data.total || 1)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/wiki/2147" fallbackLabel="Wiki" />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, isTmpl ? 'tmpl.title' : 'cate.title')}</h1>
            <p className="page-head-sub">{vt(lang, isTmpl ? 'tmpl.sub' : 'cate.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-cate-cloud" aria-busy="true">
            {Array.from({ length: 14 }).map((_, i) => (
              <div key={i} className="skel-block" style={{ inlineSize: 96, blockSize: 32, borderRadius: 999 }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'cate.empty')}</p>
          </div>
        ) : (
          <div className="v3-cate-cloud">
            {items.map((it) => (
              <Link
                key={it.id}
                href={isTmpl ? `/page/tmpl/${it.id}` : `/page/cate/${it.id}`}
                className="v3-cate-pill"
              >
                {it.name || `#${it.id}`}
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
