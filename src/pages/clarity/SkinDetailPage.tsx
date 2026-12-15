import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BizError,
  addComment,
  deleteComment,
  fetchComments,
  getSession,
} from '../../network/api'
import {
  deleteSkin,
  fetchSkinDetail as fetchStoreSkinDetail,
  purchaseSkin,
} from '../../network/pageContent'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { coverUrl, modeLabel } from '../../utils/formatters'
import { parsePositiveIntId, sanitizeExternalUrl } from '../../utils/security'
import { isAdmin } from '../../utils/auth'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import {
  SKIN_PLATFORMS,
  normalizeSkinCoverUrl,
  parseStoreSkinDetail,
  skinStatusBadge,
  type StoreSkinDetailData,
} from '../../utils/skinMeta'
import CommentThread from '../../components/CommentThread'
import WikiViewer from '../../components/WikiViewer'
import ClarityDialog from '../../components/ClarityDialog'
import ModeIcon from '../../components/ModeIcon'

const SKIN_COMMENT_OFFSET = 4000000

type SkinPreviewItem = {
  thumb: string
  full: string
}

const toSkinPreviewThumb = (fullUrl: string, thumbParam = '!small'): string => {
  if (!fullUrl || !thumbParam) return fullUrl
  try {
    const parsed = new URL(fullUrl)
    if (parsed.hostname.toLowerCase() !== 'cni.mugzone.net') return fullUrl
    if (parsed.pathname.includes('!')) return fullUrl
    return `${parsed.origin}${parsed.pathname}${thumbParam}${parsed.search}${parsed.hash}`
  } catch {
    return fullUrl
  }
}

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
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid: sessionUid, groups, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const skinId = useMemo(
    () => parseSkinId(location.pathname, location.search),
    [location.pathname, location.search],
  )

  const [skin, setSkin] = useState<StoreSkinDetailData | undefined>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)

  const [buying, setBuying] = useState(false)
  const [buyError, setBuyError] = useState('')
  const [deleting, setDeleting] = useState(false)

  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)
  const [renderedLightboxIdx, setRenderedLightboxIdx] = useState<number | null>(null)
  const [loadedThumbs, setLoadedThumbs] = useState<Record<number, boolean>>({})
  const [thumbFailed, setThumbFailed] = useState<Record<number, boolean>>({})
  const [fullLoaded, setFullLoaded] = useState<Record<string, boolean>>({})
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)

  const openLightbox = (idx: number) => {
    setRenderedLightboxIdx(idx)
    setLightboxIdx(idx)
  }

  useEffect(() => {
    if (!skinId || Number.isNaN(skinId)) {
      setError(t('skinDetail.error.missingId'))
      setSkin(undefined)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setBuyError('')
    setLightboxIdx(null)
    setRenderedLightboxIdx(null)
    setLoadedThumbs({})
    setThumbFailed({})

    fetchStoreSkinDetail(skinId)
      .then((resp) => {
        if (cancelled) return
        if (resp && typeof resp.code === 'number' && resp.code < 0) {
          setError(t('skinDetail.error.notFound'))
          setSkin(undefined)
          return
        }
        const parsed = parseStoreSkinDetail(resp)
        if (!parsed) {
          setError(t('skinDetail.error.notFound'))
          setSkin(undefined)
        } else {
          setSkin(parsed)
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
  }, [skinId, isLoggedIn, sessionUid, reloadNonce, t])

  useEffect(() => {
    if (skin?.name) {
      document.title = `${skin.name} · ${t('skins.title')} · Malody V`
    } else {
      document.title = `${t('skins.title')} · Malody V`
    }
  }, [skin?.name, t])

  const isFree = !skin?.price
  const priceText = isFree
    ? t('skins.price.free')
    : t('skins.price.value', { value: skin?.price ?? 0 })

  const safeDownloadUrl = useMemo(() => {
    if (!skin?.downUrl) return undefined
    return sanitizeExternalUrl(skin.downUrl)
  }, [skin?.downUrl])

  const handleBuy = async () => {
    if (!skinId || !skin || buying) return
    setBuyError('')
    const session = getSession()
    if (!session || session.uid === 1) {
      setBuyError(t('skinDetail.error.auth'))
      openAuth('signin')
      return
    }

    if (!isFree && skin.notEnoughCredit) {
      setBuyError(t('skinDetail.error.insufficient'))
      return
    }

    if (!isFree && !skin.purchased) {
      const ok = await confirm({
        title: ct(lang, 'confirm.buySkin.title'),
        message: ct(lang, 'confirm.buySkin.msg')
          .replace('{{price}}', priceText)
          .replace('{{name}}', skin.name ?? `#${skinId}`),
        confirmLabel: t('skinDetail.purchase.buy'),
        cancelLabel: ct(lang, 'common.cancel'),
      })
      if (!ok) return
    }

    setBuying(true)
    try {
      const resp = await purchaseSkin(skinId)
      const code = typeof resp?.code === 'number' ? resp.code : 0
      if (code === -3) {
        setBuyError(t('skinDetail.error.insufficient'))
        return
      }
      if (code < 0) {
        setBuyError(String(resp?.message || t('skinDetail.error.buy')))
        return
      }
      setSkin((prev) => (prev ? { ...prev, purchased: true, notEnoughCredit: false } : prev))
      toast(t('skinDetail.purchase.buy'), 'success')
      setReloadNonce((n) => n + 1)
    } catch (err) {
      if (err instanceof BizError && err.code === -1000) {
        openAuth('signin')
        return
      }
      console.error(err)
      setBuyError(t('skinDetail.error.buy'))
    } finally {
      setBuying(false)
    }
  }

  const handleDeleteSkin = async () => {
    if (!skinId || !canDeleteSkin || !skin || deleting) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }

    const ok = await confirm({
      title: vt(lang, 'skin.detail.deleteConfirmTitle'),
      message: vt(lang, 'skin.detail.deleteConfirmMsg', {
        id: skinId,
        name: skin.name || `#${skinId}`,
      }),
      confirmLabel: vt(lang, 'skin.detail.delete'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return

    setDeleting(true)
    try {
      const resp = await deleteSkin(skinId)
      if (resp && typeof resp.code === 'number' && resp.code < 0) {
        toast(String(resp.message || vt(lang, 'skin.detail.deleteFailed')), 'error')
        return
      }
      toast(vt(lang, 'skin.detail.deleteOk'), 'success')
      navigate('/store/skin', { replace: true })
    } catch (err) {
      if (err instanceof BizError && err.code === -1000) {
        openAuth('signin')
        return
      }
      console.error(err)
      toast(vt(lang, 'skin.detail.deleteFailed'), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const commentCid = skinId ? skinId + SKIN_COMMENT_OFFSET : 0
  const fetchSkinCommentsCb = useCallback(
    (params: { from?: number }) => fetchComments({ cid: commentCid, from: params.from }),
    [commentCid],
  )
  const submitSkinCommentCb = useCallback(
    (content: string) => addComment({ cid: commentCid, content }),
    [commentCid],
  )
  const deleteSkinCommentCb = useCallback(
    (tid: number) => deleteComment({ tid }),
    [],
  )

  const previewImages = useMemo<SkinPreviewItem[]>(() => {
    if (!skin?.previews.length) return []
    return skin.previews.map((img) => {
      const full = coverUrl(img)
      return { thumb: toSkinPreviewThumb(full, skin.thumbParam), full }
    })
  }, [skin?.previews, skin?.thumbParam])

  const goLightboxPrev = useCallback(() => {
    setLightboxIdx((prev) => {
      if (prev === null || previewImages.length <= 1) return prev
      const next = (prev - 1 + previewImages.length) % previewImages.length
      setRenderedLightboxIdx(next)
      return next
    })
  }, [previewImages.length])

  const goLightboxNext = useCallback(() => {
    setLightboxIdx((prev) => {
      if (prev === null || previewImages.length <= 1) return prev
      const next = (prev + 1) % previewImages.length
      setRenderedLightboxIdx(next)
      return next
    })
  }, [previewImages.length])

  const renderedLightboxItem =
    renderedLightboxIdx !== null ? previewImages[renderedLightboxIdx] : undefined

  useEffect(() => {
    if (!renderedLightboxItem) return
    const { full, thumb } = renderedLightboxItem
    if (!full || full === thumb || fullLoaded[full]) return
    let cancelled = false
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      if (!cancelled) {
        setFullLoaded((prev) => (prev[full] ? prev : { ...prev, [full]: true }))
      }
    }
    img.src = full
    return () => {
      cancelled = true
    }
  }, [renderedLightboxItem, fullLoaded])

  useEffect(() => {
    if (lightboxIdx === null || previewImages.length <= 1) return
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault()
        goLightboxPrev()
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault()
        goLightboxNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightboxIdx, previewImages.length, goLightboxPrev, goLightboxNext])

  const heroCoverUrl = useMemo(
    () => normalizeSkinCoverUrl(skin?.cover, skin?.coverUrl),
    [skin?.cover, skin?.coverUrl],
  )

  usePageAmbient({
    imageUrl: skin?.cover || skin?.coverUrl ? heroCoverUrl : undefined,
    tone: 'skin',
  })

  const statusBadge = skinStatusBadge(skin?.status)
  const platformLabels = useMemo(() => {
    if (!skin?.platforms.length) return []
    const byIdx = new Map(SKIN_PLATFORMS.map((p) => [p.index, p.v3Key]))
    return skin.platforms
      .map((idx) => {
        const key = byIdx.get(idx)
        return key ? vt(lang, key) : undefined
      })
      .filter((v): v is string => Boolean(v))
  }, [skin?.platforms, lang])

  const clientRange = useMemo(() => {
    if (!skin?.clientMin && !skin?.clientMax) return undefined
    if (skin.clientMin && skin.clientMax) return `${skin.clientMin} – ${skin.clientMax}`
    if (skin.clientMin) return `>= ${skin.clientMin}`
    return `<= ${skin.clientMax}`
  }, [skin?.clientMin, skin?.clientMax])

  const canEditSkin = Boolean(
    skinId &&
      skin &&
      (skin.canEdit || (isLoggedIn && sessionUid && skin.authorId === sessionUid)),
  )
  // 后端 DeleteSkin 对已上架(Stable=2)皮肤仅允许 Admin(G2)，非上架皮肤允许组织成员。
  // 与后端 storeCanDeleteSkin 口径一致，避免社区组看到点了被 -2 拒绝的删除按钮。
  const canDeleteSkin = Boolean(
    skinId &&
      skin &&
      skin.canDelete &&
      (skin.status !== 2 || isAdmin(groups)),
  )
  const showOwnedBadge = Boolean(isLoggedIn && skin?.purchased && skin?.status === 2)
  const isBetaFree = skin?.status === 1 && skin.purchased
  const needsLoginToPurchase = Boolean(
    skin && skin.hasLink && !skin.purchased && (!isLoggedIn || skin.needLogin),
  )

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <BackLink fallback="/store/skin" fallbackLabel={t('nav.skins')} />
          {skinId && skin && (
            <div className="detail-crumb-actions skin-detail-actions">
              {canEditSkin && (
                <Link href={`/store/skin/entry?id=${skinId}`} className="btn-white btn-sm">
                  {vt(lang, 'skinEntry.editTitle')}
                </Link>
              )}
              <Link
                href={`/page/change?key=${encodeURIComponent(skin.wikiKey)}`}
                className="btn-ghost btn-sm"
              >
                {vt(lang, 'skin.detail.history')}
              </Link>
              {canDeleteSkin && (
                <button
                  type="button"
                  className="btn-danger-soft btn-sm"
                  disabled={deleting}
                  onClick={() => void handleDeleteSkin()}
                >
                  {deleting && <span className="loading-spinner" aria-hidden="true" />}
                  {deleting ? vt(lang, 'skin.detail.deleting') : vt(lang, 'skin.detail.delete')}
                </button>
              )}
            </div>
          )}
        </div>

        {error ? (
          <div className="clarity-notice is-error">{error}</div>
        ) : (
          <div className="detail-hero-card">
            <div className="detail-banner-strip">
              <img
                src={heroCoverUrl}
                alt={skin?.name ?? t('skinDetail.eyebrow')}
                referrerPolicy="no-referrer"
              />
              <div className="detail-banner-scrim">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {statusBadge && (
                    <span className={statusBadge.className}>{statusBadge.label}</span>
                  )}
                  {skin?.mav && (
                    <span className="pill-tag skin-mav-pill">Malody V</span>
                  )}
                  {(skin?.modes ?? []).map((modeId) => (
                    <span key={modeId} className="pill-tag">
                      <ModeIcon mode={modeId} size={12} />
                      {modeLabel(modeId)}
                    </span>
                  ))}
                  {showOwnedBadge && (
                    <span className="pill-tag is-ink">{t('skins.badge.owned')}</span>
                  )}
                </div>
                <span className="pill-tag is-ink num">{priceText}</span>
              </div>
            </div>

            <div className="detail-hero-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minInlineSize: 0 }}>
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
                    <p className="skin-detail-meta">
                      {skin?.authorName ? (
                        skin.authorId ? (
                          <Link href={`/player/${skin.authorId}`} className="skin-detail-author-link">
                            {t('skins.creator', { name: skin.authorName })}
                          </Link>
                        ) : (
                          <span>{t('skins.creator', { name: skin.authorName })}</span>
                        )
                      ) : (
                        <span>{t('skins.creator.unknown')}</span>
                      )}
                      {skin?.version && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="num">{vt(lang, 'skin.detail.version', { value: skin.version })}</span>
                        </>
                      )}
                      {skin?.updateStr && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="num">{skin.updateStr}</span>
                        </>
                      )}
                    </p>
                    {(platformLabels.length > 0 || clientRange) && (
                      <div className="skin-detail-specs">
                        {platformLabels.map((label) => (
                          <span key={label} className="pill-tag skin-spec-pill">
                            {label}
                          </span>
                        ))}
                        {clientRange && (
                          <span className="pill-tag skin-spec-pill num">
                            {vt(lang, 'skin.detail.clientReq', { range: clientRange })}
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="skin-detail-cta" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
                <div className="skin-detail-cta-row" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {!loading && skin && !skin.hasLink ? (
                    <button type="button" className="btn-white" disabled>
                      {vt(lang, 'skin.detail.noPackage')}
                    </button>
                  ) : !loading && skin?.purchased && safeDownloadUrl ? (
                    <a
                      href={safeDownloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={skin.downName}
                      className="btn-ink"
                    >
                      ↓ {t('skinDetail.purchase.download')}
                    </a>
                  ) : needsLoginToPurchase ? (
                    <button
                      type="button"
                      className="btn-ink"
                      disabled={loading}
                      onClick={() => openAuth('signin')}
                    >
                      {vt(lang, 'skin.detail.loginToBuy')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-ink"
                      disabled={buying || loading || !skin}
                      onClick={() => void handleBuy()}
                    >
                      {buying && <span className="loading-spinner" aria-hidden="true" />}
                      {buying
                        ? t('skinDetail.purchase.loading')
                        : isFree
                          ? t('skinDetail.purchase.download')
                          : t('skinDetail.purchase.buy')}
                    </button>
                  )}
                </div>
                <span style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                  {!loading && skin && !skin.hasLink
                    ? vt(lang, 'skin.detail.noPackageDesc')
                    : isBetaFree
                      ? vt(lang, 'skin.detail.betaFreeDesc')
                      : isFree
                        ? t('skinDetail.purchase.freeDesc')
                        : t('skinDetail.purchase.desc')}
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
            {previewImages.map((item, idx) => {
              const displaySrc = thumbFailed[idx] ? item.full : item.thumb
              const isLoaded = Boolean(loadedThumbs[idx])
              return (
                <button
                  key={`${item.full}-${idx}`}
                  type="button"
                  className={`skin-gallery-item${isLoaded ? ' is-loaded' : ' is-loading'}`}
                  aria-label={t('skinDetail.preview.alt', { index: idx + 1 })}
                  onClick={() => openLightbox(idx)}
                >
                  <img
                    src={displaySrc}
                    alt={t('skinDetail.preview.alt', { index: idx + 1 })}
                    loading={idx < 2 ? 'eager' : 'lazy'}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={() =>
                      setLoadedThumbs((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }))
                    }
                    onError={() => {
                      if (!thumbFailed[idx] && item.thumb !== item.full) {
                        setThumbFailed((prev) => ({ ...prev, [idx]: true }))
                      } else {
                        setLoadedThumbs((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }))
                      }
                    }}
                  />
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Skin Wiki */}
      {skinId && (
        <section className="section-block">
          <div className="section-bar">
            <h2>{t('skinDetail.wiki.title')}</h2>
            <Link href={`/wiki/?prefix=${encodeURIComponent(skin?.wikiKey ?? `skin_${skinId}`)}`} className="btn-ghost">
              {t('skinDetail.wiki.edit')} →
            </Link>
          </div>
          <WikiViewer
            prefix={skin?.wikiKey ?? `skin_${skinId}`}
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
        open={lightboxIdx !== null}
        wide
        className="skin-lightbox-dialog"
        onClose={() => setLightboxIdx(null)}
        onExited={() => setRenderedLightboxIdx(null)}
      >
        {renderedLightboxItem && renderedLightboxIdx !== null && (
          <>
            <div className="dlg-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {skin?.name ?? t('skinDetail.preview.title')}
                </h2>
                {previewImages.length > 1 && (
                  <span className="skin-lightbox-counter num" style={{ flex: 'none' }}>
                    {renderedLightboxIdx + 1} / {previewImages.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="circle-pill dlg-close-btn"
                onClick={() => setLightboxIdx(null)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <div
                className="skin-lightbox-stage"
                onTouchStart={(ev) => {
                  const t0 = ev.touches[0]
                  if (t0) touchStartRef.current = { x: t0.clientX, y: t0.clientY }
                }}
                onTouchEnd={(ev) => {
                  const start = touchStartRef.current
                  touchStartRef.current = null
                  if (!start || previewImages.length <= 1) return
                  const t1 = ev.changedTouches[0]
                  if (!t1) return
                  const dx = t1.clientX - start.x
                  const dy = t1.clientY - start.y
                  if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    if (dx < 0) goLightboxNext()
                    else goLightboxPrev()
                  }
                }}
              >
                {previewImages.length > 1 && (
                  <button
                    type="button"
                    className="skin-lightbox-nav is-prev"
                    onClick={goLightboxPrev}
                    aria-label={vt(lang, 'talk.inbox.prev')}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M15 18l-6-6 6-6" />
                    </svg>
                  </button>
                )}
                <img
                  key={renderedLightboxItem.full}
                  className="skin-lightbox-img"
                  src={
                    fullLoaded[renderedLightboxItem.full] || thumbFailed[renderedLightboxIdx]
                      ? renderedLightboxItem.full
                      : renderedLightboxItem.thumb
                  }
                  alt={t('skinDetail.preview.alt', { index: renderedLightboxIdx + 1 })}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (
                      !thumbFailed[renderedLightboxIdx] &&
                      renderedLightboxItem.thumb !== renderedLightboxItem.full
                    ) {
                      setThumbFailed((prev) => ({ ...prev, [renderedLightboxIdx]: true }))
                    }
                  }}
                />
                {previewImages.length > 1 && (
                  <button
                    type="button"
                    className="skin-lightbox-nav is-next"
                    onClick={goLightboxNext}
                    aria-label={vt(lang, 'talk.inbox.next')}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M9 18l6-6-6-6" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </ClarityDialog>
    </>
  )
}

export default SkinDetailPage
