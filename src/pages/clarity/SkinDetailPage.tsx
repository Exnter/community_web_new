import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  addComment,
  buySkin,
  deleteComment,
  fetchComments,
  fetchSkinDetail,
  getSession,
  type RespSkinBuyData,
  type RespSkinListItem,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { coverUrl, modeLabelsFromMask } from '../../utils/formatters'
import { parsePositiveIntId, sanitizeExternalUrl } from '../../utils/security'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import CommentThread from '../../components/CommentThread'
import WikiViewer from '../../components/WikiViewer'
import ClarityDialog from '../../components/ClarityDialog'
import ModeIcon from '../../components/ModeIcon'

const SKIN_COMMENT_OFFSET = 4000000

const parseSkinId = (pathname: string, search: string): number | undefined => {
  const m1 = pathname.match(/\/store\/skin\/detail\/(\d+)/)
  if (m1) return parsePositiveIntId(m1[1])
  const m2 = pathname.match(/\/skin\/(\d+)/)
  if (m2) return parsePositiveIntId(m2[1])
  const params = new URLSearchParams(search)
  return parsePositiveIntId(params.get('sid') ?? params.get('id'))
}

export function SkinDetailPage() {
  const { lang, t } = useI18n()
  const { location } = useRouter()
  const { uid: sessionUid, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const skinId = useMemo(
    () => parseSkinId(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const [skin, setSkin] = useState<RespSkinListItem | undefined>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [buying, setBuying] = useState(false)
  const [buyError, setBuyError] = useState('')
  const [purchaseData, setPurchaseData] = useState<RespSkinBuyData | undefined>()

  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const [renderedLightboxSrc, setRenderedLightboxSrc] = useState<string | null>(null)

  const openLightbox = (src: string) => {
    setRenderedLightboxSrc(src)
    setLightboxSrc(src)
  }

  useEffect(() => {
    if (!skinId || Number.isNaN(skinId)) {
      setError(t('skinDetail.error.missingId'))
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setPurchaseData(undefined)
    setBuyError('')

    fetchSkinDetail({ sid: skinId })
      .then((resp) => {
        if (cancelled) return
        const found = resp.data?.[0]
        if (resp.code !== 0 || !found) {
          setError(t('skinDetail.error.notFound'))
          setSkin(undefined)
        } else {
          setSkin(found)
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setError(t('skinDetail.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [skinId, t])

  const handleBuy = async () => {
    if (!skinId || buying) return
    setBuyError('')
    const session = getSession()
    if (!session || session.uid === 1) {
      setBuyError(t('skinDetail.error.auth'))
      openAuth('signin')
      return
    }

    if (!isFree && !skin?.buy) {
      const ok = await confirm({
        title: ct(lang, 'confirm.buySkin.title'),
        message: ct(lang, 'confirm.buySkin.msg')
          .replace('{{price}}', priceText)
          .replace('{{name}}', skin?.name ?? `#${skinId}`),
        confirmLabel: t('skinDetail.purchase.buy'),
        cancelLabel: ct(lang, 'common.cancel'),
      })
      if (!ok) return
    }

    setBuying(true)
    try {
      const resp = await buySkin({ sid: skinId })
      if (resp.code === -3) {
        setBuyError(t('skinDetail.error.insufficient'))
        return
      }
      if (resp.code !== 0 || !resp.data) {
        setBuyError(t('skinDetail.error.buy'))
        return
      }
      setPurchaseData(resp.data)
      setSkin((prev) => (prev ? { ...prev, buy: true } : prev))
      toast(skin?.buy ? t('skinDetail.purchase.download') : t('skinDetail.purchase.buy'), 'success')
    } catch (err) {
      console.error(err)
      setBuyError(t('skinDetail.error.buy'))
    } finally {
      setBuying(false)
    }
  }

  const commentCid = skinId ? skinId + SKIN_COMMENT_OFFSET : 0
  const fetchSkinCommentsCb = useCallback(
    (params: { from?: number }) => fetchComments({ cid: commentCid, from: params.from }),
    [commentCid]
  )
  const submitSkinCommentCb = useCallback(
    (content: string) => addComment({ cid: commentCid, content }),
    [commentCid]
  )
  const deleteSkinCommentCb = useCallback(
    (tid: number) => deleteComment({ tid }),
    []
  )

  const previewImages = useMemo(() => {
    if (!skin?.preview) return []
    return skin.preview
      .split('|')
      .filter(Boolean)
      .map((img) => coverUrl(img))
  }, [skin?.preview])

  const modeLabels = useMemo(() => modeLabelsFromMask(skin?.mode), [skin?.mode])

  usePageAmbient({
    imageUrl: skin?.cover ? coverUrl(skin.cover) : undefined,
    tone: 'skin',
  })
  const isFree = !skin?.price
  const priceText = isFree
    ? t('skins.price.free')
    : t('skins.price.value', { value: skin?.price ?? 0 })

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <BackLink fallback="/store/skin" fallbackLabel={t('nav.skins')} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {skinId && sessionUid && skin?.uid === sessionUid && (
              <Link href={`/store/skin/entry?id=${skinId}`} className="btn-white btn-sm">
                {vt(lang, 'skinEntry.editTitle')}
              </Link>
            )}
          </div>
        </div>

        {error ? (
          <div className="clarity-notice is-error">{error}</div>
        ) : (
          <div className="detail-hero-card">
            <div className="detail-banner-strip">
              <img
                src={coverUrl(skin?.cover)}
                alt={skin?.name ?? t('skinDetail.eyebrow')}
                referrerPolicy="no-referrer"
              />
              <div className="detail-banner-scrim">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {modeLabels.map((m) => (
                    <span key={m} className="pill-tag">
                      <ModeIcon mode={m} size={12} />
                      {m}
                    </span>
                  ))}
                  {skin?.buy && (
                    <span className="pill-tag is-ink">{t('skins.badge.owned')}</span>
                  )}
                </div>
                <span className="pill-tag is-ink num">{priceText}</span>
              </div>
            </div>

            <div className="detail-hero-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {loading ? (
                  <>
                    <div className="skel-block" style={{ inlineSize: '54%', blockSize: 28 }} />
                    <div className="skel-block" style={{ inlineSize: '36%', blockSize: 15 }} />
                  </>
                ) : (
                  <>
                    <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)' }}>
                      {skin?.name ?? '—'}
                    </h1>
                    <p style={{ fontSize: 14, color: 'var(--ink-500)' }}>
                      {skin?.creator
                        ? t('skins.creator', { name: skin.creator })
                        : t('skins.creator.unknown')}
                      {skin?.hot !== undefined ? ` · ${t('skinDetail.sales', { value: skin.hot })}` : ''}
                      {skin?.time ? ` · ${new Date(skin.time * 1000).toLocaleDateString()}` : ''}
                    </p>
                  </>
                )}
              </div>

              <div className="skin-detail-cta" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
                <div className="skin-detail-cta-row" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn-ink"
                    disabled={buying || loading}
                    onClick={handleBuy}
                  >
                    {buying && <span className="loading-spinner" aria-hidden="true" />}
                    {buying
                      ? t('skinDetail.purchase.loading')
                      : skin?.buy
                        ? t('skinDetail.purchase.download')
                        : t('skinDetail.purchase.buy')}
                  </button>
                  {(() => {
                    const safeDownloadUrl = sanitizeExternalUrl(purchaseData?.url)
                    if (!safeDownloadUrl) return null
                    return (
                      <a
                        href={safeDownloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={purchaseData?.name}
                        className="btn-white"
                      >
                        ↓ {t('skinDetail.purchase.openLink')}
                      </a>
                    )
                  })()}
                </div>
                <span style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                  {isFree ? t('skinDetail.purchase.freeDesc') : t('skinDetail.purchase.desc')}
                </span>
                {buyError && <p className="dlg-err">{buyError}</p>}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Preview Gallery */}
      <section className="section-block">
        <div className="section-bar">
          <h2>
            {t('skinDetail.preview.title')} ({previewImages.length})
          </h2>
        </div>

        {previewImages.length === 0 ? (
          <div className="empty-state">
            <p>{t('skinDetail.preview.empty')}</p>
          </div>
        ) : (
          <div className="skin-gallery">
            {previewImages.map((src, idx) => (
              <button
                key={`${src}-${idx}`}
                type="button"
                className="skin-gallery-item"
                onClick={() => openLightbox(src)}
              >
                <img
                  src={src}
                  alt={t('skinDetail.preview.alt', { index: idx + 1 })}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Skin Wiki */}
      {skinId && (
        <section className="section-block">
          <div className="section-bar">
            <h2>{t('skinDetail.wiki.title')}</h2>
            <Link href={`/wiki/?prefix=skin_${skinId}`} className="btn-ghost">
              {t('skinDetail.wiki.edit')} →
            </Link>
          </div>
          <WikiViewer
            prefix={`skin_${skinId}`}
            passLang
            emptyText={t('skinDetail.wiki.empty')}
          />
        </section>
      )}

      {/* Skin Comments (cid = skinId + 4000000) */}
      {skinId && (
        <section className="section-block">
          <div className="section-bar">
            <h2>{t('skinDetail.comment.title')}</h2>
          </div>
          <CommentThread
            resetKey={commentCid}
            fetchComments={fetchSkinCommentsCb}
            submitComment={submitSkinCommentCb}
            deleteComment={deleteSkinCommentCb}
          />
        </section>
      )}

      {/* Lightbox Dialog */}
      <ClarityDialog
        open={Boolean(lightboxSrc)}
        wide
        onClose={() => setLightboxSrc(null)}
        onExited={() => setRenderedLightboxSrc(null)}
      >
        {renderedLightboxSrc && (
          <>
            <div className="dlg-head">
              <h2>{skin?.name ?? t('skinDetail.preview.title')}</h2>
              <button
                type="button"
                className="circle-pill"
                style={{ inlineSize: 32, blockSize: 32, boxShadow: 'none', background: 'var(--canvas)' }}
                onClick={() => setLightboxSrc(null)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <img
                src={renderedLightboxSrc}
                alt={t('skinDetail.preview.title')}
                style={{ inlineSize: '100%', borderRadius: 16 }}
                referrerPolicy="no-referrer"
              />
            </div>
          </>
        )}
      </ClarityDialog>
    </>
  )
}

export default SkinDetailPage
