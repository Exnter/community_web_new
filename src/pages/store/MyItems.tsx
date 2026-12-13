import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchMyItems, useStoreItem } from '../../network/pageContent'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { vt } from '../../utils/v3Text'

type MyItemRow = {
  item?: {
    id?: number | string
    name?: string
    detail?: string
    type?: number | string
  }
  id?: number | string
  name?: string
  detail?: string
  type?: number | string
  endtime_str?: string
  count?: number | string
}

export default function MyItems() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const { navigate } = useRouter()
  const { toast } = useToast()

  useEffect(() => {
    document.title = `${vt(lang, 'myItems.title')} · Malody V`
  }, [lang])

  const { data: rows, loading, reload } = useLoad<MyItemRow[]>(
    async () => {
      if (!isLoggedIn) return []
      return asArray<MyItemRow>(payloadOf(await fetchMyItems()))
    },
    [isLoggedIn],
    [] as MyItemRow[],
  )
  const displayRows: MyItemRow[] = rows
  const [busyId, setBusyId] = useState<string | null>(null)

  const handleUse = async (id: number | string) => {
    const sid = num(id, 0)
    if (sid === 1) {
      navigate('/upload/banner')
      return
    }
    if (sid === 2) {
      toast('Delete score in chart page')
      return
    }
    if (sid === 3) {
      navigate('/accounts/config/profile')
      return
    }
    if (busyId !== null) return
    setBusyId(String(id))
    try {
      const resp = await useStoreItem(id)
      const code = num(resp?.code, 0)
      if (code < 0) {
        const msg =
          code === -3
            ? 'No item available'
            : code === -2
              ? t('Operation failed')
              : 'Internal error'
        toast(msg, 'error')
      } else {
        toast(String(resp?.data?.msg ?? resp?.msg ?? 'Successful'), 'success')
        reload()
      }
    } catch {
      toast('Internal error', 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/store/all" fallbackLabel={vt(lang, 'store.title')} />
          <Link href="/store/all" className="btn-ink btn-sm">
            {vt(lang, 'myItems.goStore')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'myItems.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'myItems.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-store-grid" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="v3-store-card">
                <div className="skel-block" style={{ inlineSize: '42%', blockSize: 18 }} />
                <div className="skel-block" style={{ inlineSize: '84%', blockSize: 14 }} />
              </div>
            ))}
          </div>
        ) : displayRows.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'myItems.empty')}</p>
            <Link href="/store/all" className="btn-ink btn-sm" style={{ marginBlockStart: 12 }}>
              {vt(lang, 'myItems.goStore')}
            </Link>
          </div>
        ) : (
          <div className="v3-store-grid">
            {displayRows.map((row, idx) => {
              const it = row.item ?? row
              const id = it.id ?? ''
              const type = num(it.type, 0)
              return (
                <article className="v3-store-card" key={`${id}-${idx}`}>
                  <div className="v3-store-card-top">
                    <h2 className="v3-store-name">{it.name ?? ''}</h2>
                    <span className="pill-tag is-ink">{vt(lang, 'myItems.active')}</span>
                  </div>
                  <p className="v3-store-desc">{it.detail ?? ''}</p>
                  <div className="v3-store-foot">
                    <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                      {type === 1
                        ? vt(lang, 'store.expire', { date: row.endtime_str ?? '—' })
                        : vt(lang, 'store.left', { count: num(row.count, 0) })}
                    </span>
                    <button
                      type="button"
                      className="btn-ink btn-sm"
                      disabled={busyId !== null}
                      onClick={() => void handleUse(id)}
                    >
                      {vt(lang, 'myItems.use')}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </PageShell>
  )
}
