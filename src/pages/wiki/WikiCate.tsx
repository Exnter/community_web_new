import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchWikiCategory, deleteWikiCategory, mergeWikiCategory } from '../../network/pageWeb'
import { isEditor } from '../../utils/auth'
import { asArray } from '../../utils/data'
import { vt } from '../../utils/v3Text'

type CateItem = { id?: number | string; title?: string }
type CateState = {
  id: number | string
  name: string
  items: CateItem[]
}

const EMPTY_CATE: CateState = { id: 0, name: '', items: [] }
const PER_PAGE = 30

export default function WikiCate() {
  const { lang } = useI18n()
  const { navigate } = useRouter()
  const { isLoggedIn, groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const params = useParams<{ id?: string }>()
  const rawCateId =
    params.id ??
    new URLSearchParams(window.location.search).get('id') ??
    window.location.pathname.match(/\/(\d+)\/?$/)?.[1] ??
    ''
  const cateId = /^\d+$/.test(rawCateId) ? rawCateId : ''

  const [page, setPage] = useState(1)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeTarget, setMergeTarget] = useState('')
  const canManage = isLoggedIn && isEditor(groups)

  const { data, loading } = useLoad<CateState>(
    async () => {
      if (!cateId) return EMPTY_CATE
      const resp: any = await fetchWikiCategory(cateId).catch(() => ({}))
      const d: any = resp?.data ?? resp ?? {}
      const cate: any = d.cate ?? d.category ?? {}
      return {
        id: cate.id ?? cateId,
        name: String(cate.name ?? d.name ?? ''),
        items: asArray<CateItem>(d.items ?? d.list ?? d),
      }
    },
    [cateId],
    EMPTY_CATE,
  )

  useEffect(() => {
    document.title = `${data.name || vt(lang, 'cate.title')} · Malody V`
  }, [lang, data.name])

  const total = Math.max(1, Math.ceil(data.items.length / PER_PAGE))
  const pageItems = data.items.slice((page - 1) * PER_PAGE, page * PER_PAGE)

  const handleDelete = async () => {
    const ok = await confirm({
      title: vt(lang, 'cate.delete'),
      message: `Delete category "${data.name || cateId}"?`,
      confirmLabel: vt(lang, 'cate.delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteWikiCategory(cateId)
      toast('Deleted', 'success')
      navigate('/page/all/cate')
    } catch {
      toast('Delete failed', 'error')
    }
  }

  const handleMerge = async () => {
    const to = Number(mergeTarget.trim())
    if (!to || to <= 0) return
    try {
      await mergeWikiCategory(cateId, to)
      toast('Merged', 'success')
      navigate(`/page/cate/${to}`)
    } catch {
      toast('Merge failed', 'error')
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/page/all/cate" fallbackLabel={vt(lang, 'cate.title')} />
          {canManage && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => setMergeOpen((v) => !v)}
              >
                {vt(lang, 'cate.merge')}
              </button>
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => void handleDelete()}
              >
                {vt(lang, 'cate.delete')}
              </button>
            </div>
          )}
        </div>

        <div className="page-head-row">
          <div>
            <h1>{data.name || `#${cateId}`}</h1>
            <p className="page-head-sub num">
              {lang.startsWith('zh')
                ? `共 ${data.items.length} 个条目`
                : lang === 'ja'
                  ? `全 ${data.items.length} 件`
                  : `${data.items.length} pages`}
            </p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {mergeOpen && (
          <div className="v3-composer-sheet" style={{ marginBlockEnd: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                className="v3-input num"
                style={{ maxInlineSize: 220 }}
                type="number"
                placeholder={
                  lang.startsWith('zh')
                    ? '目标分类 ID'
                    : lang === 'ja'
                      ? '統合先カテゴリ ID'
                      : 'Target Category ID'
                }
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
              />
              <button type="button" className="btn-ink" onClick={() => void handleMerge()}>
                {vt(lang, 'cate.merge')}
              </button>
              <button type="button" className="btn-white" onClick={() => setMergeOpen(false)}>
                {vt(lang, 'talk.thread.cancel')}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="v3-cate-cloud" aria-busy="true">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="skel-block" style={{ inlineSize: 96, blockSize: 32, borderRadius: 999 }} />
            ))}
          </div>
        ) : pageItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'cate.empty')}</p>
          </div>
        ) : (
          <div className="v3-cate-cloud">
            {pageItems.map((item, i) => (
              <Link
                key={`${item.id ?? 'i'}-${i}`}
                href={`/wiki/${item.id ?? 0}`}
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
