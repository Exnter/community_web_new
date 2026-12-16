import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchPlayerInfo, type RespPlayerInfoData } from '../../network/api'
import { buyStoreItem, fetchMyItems } from '../../network/pageContent'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { localizeStoreItem } from '../../utils/serverText'
import { vt } from '../../utils/v3Text'
import {
  isPassiveChartSlotItem,
  resolveChartSlotUsage,
  resolveStoreItemStatus,
  type StoreItemLike,
} from '../../utils/storeItems'

type StoreAllLoaded = {
  rows: StoreItemLike[]
  playerInfo?: RespPlayerInfoData
}

const EMPTY_LOADED: StoreAllLoaded = { rows: [] }

export default function StoreAll() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  useEffect(() => {
    document.title = `${vt(lang, 'store.title')} · Malody V`
  }, [lang])

  const { data: loaded, loading, reload } = useLoad<StoreAllLoaded>(
    async () => {
      const [itemsResp, playerResp] = await Promise.all([
        fetchMyItems().catch(() => undefined),
        isLoggedIn && uid && uid > 1
          ? fetchPlayerInfo({ uid }).catch(() => undefined)
          : Promise.resolve(undefined),
      ])
      const rows = itemsResp ? asArray<StoreItemLike>(payloadOf(itemsResp)) : []
      const playerInfo = (playerResp?.data ?? playerResp) as RespPlayerInfoData | undefined
      return { rows, playerInfo }
    },
    [isLoggedIn, uid],
    EMPTY_LOADED,
  )

  const displayRows = loaded.rows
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
            ? vt(lang, 'store.alreadyOwned')
            : code === -3
              ? vt(lang, 'store.goldNotEnough')
              : code === -2
                ? t('Operation failed')
                : vt(lang, 'common.internalError')
        toast(msg, 'error')
      } else {
        const spent = num(resp?.data?.price ?? resp?.price, price)
        toast(vt(lang, 'store.buySuccess', { price: spent.toLocaleString() }), 'success')
        reload()
      }
    } catch {
      toast(vt(lang, 'common.internalError'), 'error')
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
              const localized = localizeStoreItem(lang, {
                id,
                name: it.name,
                detail: it.detail,
              })
              const name = localized.name
              const price = num(it.price, 0)
              const isSlotItem = isPassiveChartSlotItem(row)
              const status = resolveStoreItemStatus(row)
              const slotUsage =
                isSlotItem && isLoggedIn
                  ? resolveChartSlotUsage({
                      playerInfo: loaded.playerInfo,
                      itemRow: row,
                    })
                  : undefined

              return (
                <article className="v3-store-card" key={`${id}-${idx}`}>
                  <div className="v3-store-card-top">
                    <h2 className="v3-store-name">{name}</h2>
                    <span className="pill-tag num">
                      {vt(lang, 'store.gold', { n: price.toLocaleString() })}
                    </span>
                  </div>
                  <p className="v3-store-desc">{localized.detail}</p>
                  <div className="v3-store-foot">
                    <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                      {isLoggedIn
                        ? isSlotItem
                          ? slotUsage && slotUsage.occupied !== undefined
                            ? vt(lang, 'myItems.slotUsage', {
                                occupied: slotUsage.occupied,
                                total: slotUsage.total ?? '—',
                              })
                            : ''
                          : status.isOwned
                            ? status.isTimed
                              ? vt(lang, 'store.expire', { date: status.expireStr || '—' })
                              : vt(lang, 'store.left', { count: status.leftCount })
                            : ''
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
