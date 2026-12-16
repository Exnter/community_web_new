import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchPlayerInfo, type RespPlayerInfoData } from '../../network/api'
import { fetchMyItems, useStoreItem } from '../../network/pageContent'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { localizeStoreItem } from '../../utils/serverText'
import { vt } from '../../utils/v3Text'
import {
  CHANGE_NAME_ITEM_ID,
  CHART_SLOT_ITEM_ID,
  CUSTOM_BANNER_ITEM_ID,
  REMOVE_SCORE_ITEM_ID,
  resolveChartSlotUsage,
  resolveStoreItemStatus,
  type StoreItemLike,
} from '../../utils/storeItems'

type MyItemsLoaded = {
  rows: StoreItemLike[]
  playerInfo?: RespPlayerInfoData
}

const EMPTY_LOADED: MyItemsLoaded = { rows: [] }

export default function MyItems() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid } = useAuth()
  const { toast } = useToast()

  useEffect(() => {
    document.title = `${vt(lang, 'myItems.title')} · Malody V`
  }, [lang])

  const { data: loaded, loading, reload } = useLoad<MyItemsLoaded>(
    async () => {
      if (!isLoggedIn) return EMPTY_LOADED
      const [itemsResp, playerResp] = await Promise.all([
        fetchMyItems().catch(() => undefined),
        uid && uid > 1 ? fetchPlayerInfo({ uid }).catch(() => undefined) : Promise.resolve(undefined),
      ])
      const rows = itemsResp ? asArray<StoreItemLike>(payloadOf(itemsResp)) : []
      const playerInfo = (playerResp?.data ?? playerResp) as RespPlayerInfoData | undefined
      return { rows, playerInfo }
    },
    [isLoggedIn, uid],
    EMPTY_LOADED,
  )

  const visibleItems = loaded.rows
    .map((row) => ({ row, status: resolveStoreItemStatus(row) }))
    .filter(({ status }) => status.isOwned)
  const [busyId, setBusyId] = useState<string | null>(null)

  const handleUse = async (row: StoreItemLike) => {
    const it = row.item ?? row
    const id = it.id ?? ''
    const sid = num(id, 0)
    const status = resolveStoreItemStatus(row)
    if (
      sid === CHART_SLOT_ITEM_ID ||
      sid === CUSTOM_BANNER_ITEM_ID ||
      status.isPassive ||
      status.isTimed ||
      !status.canActivelyUse
    ) {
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
            ? vt(lang, 'myItems.noItemAvailable')
            : code === -2
              ? t('Operation failed')
              : vt(lang, 'common.internalError')
        toast(msg, 'error')
      } else {
        toast(String(resp?.data?.msg ?? resp?.msg ?? vt(lang, 'myItems.useSuccess')), 'success')
        reload()
      }
    } catch {
      toast(vt(lang, 'common.internalError'), 'error')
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
        ) : visibleItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'myItems.empty')}</p>
            <Link href="/store/all" className="btn-ink btn-sm" style={{ marginBlockStart: 12 }}>
              {vt(lang, 'myItems.goStore')}
            </Link>
          </div>
        ) : (
          <div className="v3-store-grid">
            {visibleItems.map(({ row, status }, idx) => {
              const it = row.item ?? row
              const id = it.id ?? ''
              const localized = localizeStoreItem(lang, {
                id,
                name: it.name,
                detail: it.detail,
              })

              if (status.isPassive) {
                const usage = resolveChartSlotUsage({
                  playerInfo: loaded.playerInfo,
                  itemRow: row,
                })
                const occupiedText = usage.occupied !== undefined ? String(usage.occupied) : '—'
                const totalText = usage.total !== undefined ? String(usage.total) : '—'
                const isFull =
                  usage.occupied !== undefined &&
                  usage.total !== undefined &&
                  usage.total > 0 &&
                  usage.occupied >= usage.total

                return (
                  <article className="v3-store-card" key={`${id}-${idx}`}>
                    <div className="v3-store-card-top">
                      <h2 className="v3-store-name">{localized.name}</h2>
                      <span className="pill-tag">{vt(lang, 'myItems.passive')}</span>
                    </div>
                    <p className="v3-store-desc">{localized.detail}</p>
                    <div className="v3-store-foot">
                      <span
                        className="num"
                        style={{
                          fontSize: 12.5,
                          color: isFull ? 'var(--danger-ink)' : 'var(--ink-500)',
                        }}
                      >
                        {vt(lang, 'myItems.slotUsage', {
                          occupied: occupiedText,
                          total: totalText,
                        })}
                      </span>
                      <Link href="/store/all" className="btn-ghost btn-sm">
                        {vt(lang, 'myItems.slotExpand')}
                      </Link>
                    </div>
                  </article>
                )
              }

              const sid = num(id, 0)
              return (
                <article className="v3-store-card" key={`${id}-${idx}`}>
                  <div className="v3-store-card-top">
                    <h2 className="v3-store-name">{localized.name}</h2>
                    <span className="pill-tag is-ink">{vt(lang, 'myItems.active')}</span>
                  </div>
                  <p className="v3-store-desc">{localized.detail}</p>
                  <div className="v3-store-foot">
                    <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                      {status.isTimed
                        ? vt(lang, 'store.expire', { date: status.expireStr || '—' })
                        : vt(lang, 'store.left', { count: status.leftCount })}
                    </span>
                    {sid === CUSTOM_BANNER_ITEM_ID || status.isTimed ? (
                      <Link href="/accounts/config/profile" className="btn-ghost btn-sm">
                        {vt(lang, 'myItems.editBanner')}
                      </Link>
                    ) : sid === CHANGE_NAME_ITEM_ID ? (
                      <Link href="/accounts/config/profile" className="btn-ghost btn-sm">
                        {vt(lang, 'myItems.renameAction')}
                      </Link>
                    ) : sid === REMOVE_SCORE_ITEM_ID ? (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => toast(vt(lang, 'myItems.deleteScoreHint'))}
                      >
                        {vt(lang, 'myItems.howToUse')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-ink btn-sm"
                        disabled={busyId !== null}
                        onClick={() => void handleUse(row)}
                      >
                        {vt(lang, 'myItems.use')}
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
