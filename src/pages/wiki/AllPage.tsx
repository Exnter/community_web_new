import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchAllPages } from '../../network/pageWeb'
import { listOf, pageCountOf } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import { useFeatureFlag } from '../../config/features'

type PageItem = { id: number | string; title?: string }
type Model = { items: PageItem[]; total: number }
const FALLBACK: Model = { items: [], total: 1 }

export default function AllPage() {
  const { lang } = useI18n()
  const showWikiCategories = useFeatureFlag('wikiCategories')
  const [sp] = useSearchParams()
  const [type, setType] = useState<'wiki' | 'song'>(() =>
    sp.get('type') === 'song' ? 'song' : 'wiki',
  )
  const [page, setPage] = useState(1)

  useEffect(() => {
    document.title = `${vt(lang, 'wikiAll.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Model>(
    async () => {
      const resp = await fetchAllPages(page, type)
      return {
        items: listOf<PageItem>(resp, ['items', 'list']),
        total: pageCountOf(resp, true),
      }
    },
    [page, type],
    FALLBACK,
  )

  const items = data.items ?? []
  const total = Math.max(1, data.total || 1)

  const switchType = (next: 'wiki' | 'song') => {
    if (next === type) return
    setType(next)
    setPage(1)
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/wiki/2147" fallbackLabel="Wiki" />
          <div style={{ display: 'flex', gap: 8 }}>
            {showWikiCategories && (
              <Link href="/page/all/cate" className="btn-white btn-sm">
                {vt(lang, 'nav.cate')}
              </Link>
            )}
            <Link href="/page/latest" className="btn-white btn-sm">
              {vt(lang, 'nav.latest')}
            </Link>
          </div>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'wikiAll.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'wikiAll.sub')}</p>
          </div>
        </div>

        <div className="v3-chip-row">
          <button
            type="button"
            className="chip"
            aria-pressed={type === 'wiki'}
            onClick={() => switchType('wiki')}
          >
            {vt(lang, 'wikiAll.tabWiki')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={type === 'song'}
            onClick={() => switchType('song')}
          >
            {vt(lang, 'wikiAll.tabSong')}
          </button>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-cate-cloud" aria-busy="true">
            {Array.from({ length: 18 }).map((_, i) => (
              <div key={i} className="skel-block" style={{ inlineSize: 100 + (i % 3) * 32, blockSize: 32, borderRadius: 999 }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'cate.empty')}</p>
          </div>
        ) : (
          <div className="v3-cate-cloud">
            {items.map((item) => (
              <Link
                key={item.id}
                href={type === 'song' ? `/song/${item.id}` : `/wiki/${item.id}`}
                className="v3-cate-pill"
              >
                {item.title || `#${item.id}`}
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
