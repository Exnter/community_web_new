import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { buyStoreItem, fetchMyItems } from '../../network/pageContent'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { vt } from '../../utils/v3Text'

type StoreItemRow = {
  item?: {
    id?: number | string
    name?: string
    price?: number | string
    detail?: string
    type?: number | string
  }
  id?: number | string
  name?: string
  price?: number | string
  detail?: string
  type?: number | string
  buy?: { endtime_str?: string; count?: number | string }
  endtime_str?: string
  count?: number | string
}

export default function StoreAll() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  useEffect(() => {
    document.title = `${vt(lang, 'store.title')} · Malody V`
  }, [lang])

  const { data: rows, loading, reload } = useLoad<StoreItemRow[]>(
    async () => {
      return asArray<StoreItemRow>(payloadOf(await fetchMyItems()))
    },
    [isLoggedIn],
    [] as StoreItemRow[],
  )
  const displayRows: StoreItemRow[] = rows
  const [buyingId, setBuyingId] = useState<string | null>(null)

  const handleBuy = async (id: number | string, name: string, price: number) => {
    if (buyingId !== null) return
    const ok = await confirm({
      title: vt(lang, 'store.buyConfirmTitle'),
      message: vt(lang, 'store.buyConfirmMsg', { name, price: price.toLocaleString() }),
      confirmLabel: vt(lang, 'store.buy'),
    })
    if (!ok) return
    setBuyingId(String(id))
    try {
      const resp = await buyStoreItem(id)
      const code = num(resp?.code, 0)
      if (code < 0) {
        const msg =
          code === -4
            ? 'You already have it!'
            : code === -3
              ? 'Gold not enough'
              : code === -2
                ? t('Operation failed')
                : 'Internal error'
        toast(msg, 'error')
      } else {
        const spent = num(resp?.data?.price ?? resp?.price, price)
        toast(vt(lang, 'store.buySuccess', { price: spent.toLocaleString() }), 'success')
        reload()
      }
    } catch {
      toast('Internal error', 'error')
    } finally {
      setBuyingId(null)
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/store/skin" fallbackLabel={vt(lang, 'skinEntry.backSkins')} />
          {isLoggedIn && (
            <Link href="/store/my" className="btn-white btn-sm">
              {vt(lang, 'store.myItemsBtn')}
            </Link>
          )}
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'store.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'store.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-store-grid" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="v3-store-card">
                <div className="skel-block" style={{ inlineSize: '46%', blockSize: 18 }} />
                <div className="skel-block" style={{ inlineSize: '86%', blockSize: 14 }} />
                <div className="skel-block" style={{ inlineSize: '30%', blockSize: 32, marginBlockStart: 8 }} />
              </div>
            ))}
          </div>
        ) : displayRows.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'store.empty')}</p>
          </div>
        ) : (
          <div className="v3-store-grid">
            {displayRows.map((row, idx) => {
              const it = row.item ?? row
              const id = it.id ?? ''
              const name = String(it.name ?? '')
              const price = num(it.price, 0)
              const type = num(it.type, 0)
              return (
                <article className="v3-store-card" key={`${id}-${idx}`}>
                  <div className="v3-store-card-top">
                    <h2 className="v3-store-name">{name}</h2>
                    <span className="pill-tag num">
                      {vt(lang, 'store.gold', { n: price.toLocaleString() })}
                    </span>
                  </div>
                  <p className="v3-store-desc">{it.detail ?? ''}</p>
                  <div className="v3-store-foot">
                    <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                      {row.buy
                        ? type === 1
                          ? vt(lang, 'store.expire', { date: row.buy.endtime_str ?? '—' })
                          : vt(lang, 'store.left', { count: num(row.buy.count, 0) })
                        : ''}
                    </span>
                    {isLoggedIn && (
                      <button
                        type="button"
                        className="btn-ink btn-sm"
                        disabled={buyingId !== null}
                        onClick={() => void handleBuy(id, name, price)}
                      >
                        {vt(lang, 'store.buy')}
                      </button>
                    )}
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
