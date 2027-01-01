import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import BackLink from '../../components/BackLink'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import UploadProgress from '../../components/UploadProgress'
import { asArray, num } from '../../utils/data'
import { useLoad } from '../../lib/useLoad'
import { fetchPlayerInfo, type RespPlayerInfoData } from '../../network/api'
import { buyStoreItem, deleteBanner, fetchMyItems } from '../../network/pageContent'
import { invalidatePlayerBanner } from '../../hooks/usePlayerBanners'
import { payloadOf, type Rec } from '../../utils/response'
import { sanitizeExternalUrl } from '../../utils/security'
import { localizeStoreItem } from '../../utils/serverText'
import {
  CUSTOM_BANNER_ITEM_ID,
  resolveBannerEntitlement,
  type StoreItemLike,
} from '../../utils/storeItems'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import { onUpyunSubmit } from './upyunSubmit'
import {
  EMPTY_UPLOAD,
  IMG_HOST,
  fileChangeHandler,
  loadUploadPage,
  signFieldsOf,
} from './uploadCommon'

type BannerStoreMeta = {
  items: StoreItemLike[]
  gold?: number
}

const EMPTY_META: BannerStoreMeta = { items: [] }

const fillTemplate = (tpl: string, vars: Record<string, string | number>): string =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`,
  )

export default function UploadBanner() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [deleted, setDeleted] = useState(false)
  const [buying, setBuying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [meta, setMeta] = useState<BannerStoreMeta>(EMPTY_META)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const buyLockRef = useRef(false)
  const deleteLockRef = useRef(false)

  useEffect(() => {
    document.title = `${vt(lang, 'upload.title.banner')} · Malody V`
  }, [lang])

  const { data, reload: reloadUploadPage } = useLoad<Rec>(
    () => (isLoggedIn ? loadUploadPage('banner') : Promise.resolve(EMPTY_UPLOAD)),
    [isLoggedIn],
    EMPTY_UPLOAD,
  )

  const refreshMeta = useCallback(async () => {
    if (!isLoggedIn) {
      setMeta(EMPTY_META)
      return
    }
    const [itemsResp, playerResp] = await Promise.all([
      fetchMyItems().catch(() => undefined),
      uid && uid > 1 ? fetchPlayerInfo({ uid }).catch(() => undefined) : Promise.resolve(undefined),
    ])
    const items = itemsResp ? asArray<StoreItemLike>(payloadOf(itemsResp)) : []
    const pInfo = (playerResp?.data ?? playerResp) as RespPlayerInfoData | undefined
    const gold =
      typeof pInfo?.gold === 'number' && Number.isFinite(pInfo.gold)
        ? Math.floor(pInfo.gold)
        : undefined
    setMeta({ items, gold })
  }, [isLoggedIn, uid])

  useEffect(() => {
    void refreshMeta()
  }, [refreshMeta])

  const entitlement = useMemo(() => resolveBannerEntitlement(meta.items), [meta.items])
  const bannerItem = useMemo(() => {
    const it = entitlement.itemRow?.item ?? entitlement.itemRow
    return localizeStoreItem(lang, {
      id: CUSTOM_BANNER_ITEM_ID,
      name: it?.name,
      detail: it?.detail,
    })
  }, [entitlement.itemRow, lang])

  const needsPurchase = isLoggedIn && entitlement.known && !entitlement.hasEntitlement
  const shortfall =
    entitlement.price !== undefined && meta.gold !== undefined
      ? Math.max(0, entitlement.price - meta.gold)
      : 0
  const insufficientGold = shortfall > 0

  const toUid = String(data.to_uid ?? '')
  const rawBanner = deleted ? '' : String(data.banner ?? '')
  const banner = rawBanner
    ? (sanitizeExternalUrl(rawBanner, { allowProtocolRelative: true }) ?? '')
    : ''
  const { policy, signature } = signFieldsOf(data)
  const onFile = fileChangeHandler(setFile)

  const handleQuickBuy = async () => {
    if (buying || buyLockRef.current || insufficientGold) return
    buyLockRef.current = true
    const price = entitlement.price
    let ok = false
    try {
      ok = await confirm({
        title: fillTemplate(ct(lang, 'player.banner.needBuyTitle'), { name: bannerItem.name }),
        message:
          price !== undefined
            ? vt(lang, 'store.buyConfirmMsg', {
                name: bannerItem.name,
                price: price.toLocaleString(),
              })
            : fillTemplate(ct(lang, 'player.banner.needBuyDesc'), { name: bannerItem.name }),
        confirmLabel:
          price !== undefined
            ? fillTemplate(ct(lang, 'player.banner.quickBuy'), { price: price.toLocaleString() })
            : ct(lang, 'player.banner.quickBuyPlain'),
      })
    } finally {
      if (!ok) buyLockRef.current = false
    }
    if (!ok) return
    setBuying(true)
    try {
      const resp = await buyStoreItem(CUSTOM_BANNER_ITEM_ID)
      const code =
        typeof resp === 'object' && resp !== null && resp.code !== undefined
          ? Number(resp.code)
          : -1
      if (code !== 0) {
        const msg =
          code === -4
            ? vt(lang, 'store.alreadyOwned')
            : code === -3
              ? vt(lang, 'store.goldNotEnough')
              : code === -2
                ? t('Operation failed')
                : vt(lang, 'common.internalError')
        toast(msg, 'error')
        if (code === -4 || code === -3) {
          await refreshMeta()
        }
        return
      }
      const spent = num(resp?.data?.price ?? resp?.price, price ?? 0)
      toast(vt(lang, 'store.buySuccess', { price: spent.toLocaleString() }), 'success')
      await refreshMeta()
      reloadUploadPage()
    } catch {
      toast(vt(lang, 'common.internalError'), 'error')
    } finally {
      buyLockRef.current = false
      setBuying(false)
    }
  }

  const handleDelete = async () => {
    if (!isLoggedIn || deleting || deleteLockRef.current) return
    deleteLockRef.current = true
    let ok = false
    try {
      ok = await confirm({
        title: t('Delete'),
        message: vt(lang, 'upload.banner.removeConfirm'),
        confirmLabel: t('Delete'),
        danger: true,
      })
    } finally {
      if (!ok) deleteLockRef.current = false
    }
    if (!ok) return
    setDeleting(true)
    try {
      await deleteBanner()
      setDeleted(true)
      if (uid && uid > 1) invalidatePlayerBanner(uid)
      toast(vt(lang, 'upload.banner.removed'), 'success')
    } catch {
      toast(vt(lang, 'common.deleteFailed'), 'error')
    } finally {
      deleteLockRef.current = false
      setDeleting(false)
    }
  }

  const uploadDisabled = !isLoggedIn || needsPurchase || progress !== null

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback="/accounts/config/profile"
            fallbackLabel={t('Cancel')}
            fixedLabel={t('Cancel')}
          />
        </div>
        <h1>{vt(lang, 'upload.title.banner')}</h1>
        <p className="page-head-sub">{vt(lang, 'upload.sub')}</p>
      </section>

      <section className="section-block">
        <div className="v3-editor-sheet" style={{ maxInlineSize: 680 }}>
          {!isLoggedIn && (
            <div className="clarity-notice is-error" role="alert">
              <span>{t('player.edit.login')}</span>
              <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
                {t('topbar.signIn')}
              </button>
            </div>
          )}

          {needsPurchase && (
            <div className="upload-banner-gate" role="region" aria-label={bannerItem.name}>
              <div className="upload-banner-gate-copy">
                <strong>
                  {fillTemplate(ct(lang, 'player.banner.needBuyTitle'), { name: bannerItem.name })}
                </strong>
                <p>
                  {bannerItem.detail ||
                    fillTemplate(ct(lang, 'player.banner.needBuyDesc'), { name: bannerItem.name })}
                </p>
                <div className="upload-banner-gate-meta num">
                  {entitlement.price !== undefined && (
                    <span>
                      {ct(lang, 'player.banner.priceLabel')}{' '}
                      {vt(lang, 'store.gold', { n: entitlement.price.toLocaleString() })}
                    </span>
                  )}
                  {meta.gold !== undefined && (
                    <span>
                      {ct(lang, 'player.banner.balanceLabel')}{' '}
                      {vt(lang, 'store.gold', { n: meta.gold.toLocaleString() })}
                    </span>
                  )}
                  {insufficientGold && (
                    <span className="is-shortfall">
                      {fillTemplate(ct(lang, 'player.banner.shortfall'), {
                        shortfall: shortfall.toLocaleString(),
                      })}
                    </span>
                  )}
                </div>
              </div>
              <div className="upload-banner-gate-actions">
                <button
                  type="button"
                  className="btn-ink btn-sm num"
                  disabled={buying || insufficientGold}
                  onClick={() => void handleQuickBuy()}
                >
                  {buying && <span className="loading-spinner" aria-hidden="true" />}
                  {buying
                    ? ct(lang, 'player.banner.buying')
                    : entitlement.price !== undefined
                      ? fillTemplate(ct(lang, 'player.banner.quickBuy'), {
                          price: entitlement.price.toLocaleString(),
                        })
                      : ct(lang, 'player.banner.quickBuyPlain')}
                </button>
                <Link href="/store/all" className="btn-white btn-sm">
                  {ct(lang, 'player.banner.goStore')}
                </Link>
              </div>
            </div>
          )}

          {banner ? (
            <img
              src={banner}
              alt={ct(lang, 'player.banner.title')}
              style={{
                inlineSize: '100%',
                maxBlockSize: 200,
                objectFit: 'cover',
                borderRadius: 16,
                display: 'block',
                background: 'var(--surface-soft)',
              }}
            />
          ) : (
            <div
              style={{
                padding: '28px 16px',
                borderRadius: 16,
                background: 'var(--surface-soft)',
                textAlign: 'center',
                color: 'var(--ink-500)',
                fontSize: 13,
              }}
            >
              {vt(lang, 'upload.banner.none')}
            </div>
          )}

          <form
            ref={formRef}
            action={IMG_HOST}
            method="post"
            encType="multipart/form-data"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            onSubmit={(e) => {
              if (uploadDisabled || !file) {
                e.preventDefault()
                return
              }
              onUpyunSubmit(e, {
                form: formRef.current,
                file,
                signParams: { type: 1, uid: num(toUid, 0) },
                defaultHost: IMG_HOST,
                onProgress: setProgress,
              })
            }}
          >
            <div className="v3-field">
              <label htmlFor={uploadDisabled ? undefined : 'banner-file'}>{t('New image')}</label>
              <div className="clarity-file-picker">
                <input
                  ref={fileInputRef}
                  id="banner-file"
                  className="clarity-file-input"
                  type="file"
                  name="file"
                  accept="image/png, image/jpeg"
                  disabled={uploadDisabled}
                  onChange={onFile}
                />
                <button
                  type="button"
                  className="btn-white btn-sm clarity-file-trigger"
                  disabled={uploadDisabled}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t('Select file')}
                </button>
                <span className="clarity-file-name">
                  {file ? file.name : vt(lang, 'common.noFileSelected')}
                </span>
              </div>
            </div>
            <input name="policy" type="hidden" value={policy} readOnly />
            <input name="signature" type="hidden" value={signature} readOnly />
            <UploadProgress percent={progress} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="submit"
                className="btn-ink"
                disabled={uploadDisabled || !file}
              >
                {t('Save')}
              </button>
              {isLoggedIn && banner && (
                <button
                  type="button"
                  className="btn-danger-soft btn-md"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                >
                  {t('Delete')}
                </button>
              )}
              <BackLink
                fallback="/accounts/config/profile"
                fallbackLabel={t('Cancel')}
                fixedLabel={t('Cancel')}
                hideArrow
                className="btn-white"
              />
            </div>
          </form>
        </div>
      </section>
    </PageShell>
  )
}
