import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import UploadProgress from '../../components/UploadProgress'
import ModeIcon from '../../components/ModeIcon'
import { asArray, num } from '../../utils/data'
import { useLoad } from '../../lib/useLoad'
import {
  fetchUploadSign,
  removeSkinPreview,
  setSkinStatus,
  submitSkin,
} from '../../network/pageContent'
import { finishImageUpload } from '../../network/api'
import { postFileToOSS } from '../../lib/ossUpload'
import {
  MAX_AVATAR_COVER_BYTES,
  isSafeUploadUrl,
  sanitizeExternalUrl,
  validateSkinPackage,
  validateUploadImage,
} from '../../utils/security'
import { vt } from '../../utils/v3Text'
import {
  normalizeSkinCoverUrl,
  parseOptionalSkinStatus,
  skinStatusBadge,
} from '../../utils/skinMeta'

const MODE_BITS: { bit: number; modeId: number; label: string }[] = [
  { bit: 1, modeId: 0, label: 'Key' },
  { bit: 8, modeId: 3, label: 'Catch' },
  { bit: 16, modeId: 4, label: 'Pad' },
  { bit: 32, modeId: 5, label: 'Taiko' },
  { bit: 64, modeId: 6, label: 'Ring' },
  { bit: 128, modeId: 7, label: 'Slide' },
  { bit: 256, modeId: 8, label: 'Live' },
  { bit: 512, modeId: 9, label: 'Cube' },
]

const IMG_HOST = 'https://ma-img.oss-cn-shanghai.aliyuncs.com'
const OSS_HOST = 'https://ma-skin.oss-cn-shanghai.aliyuncs.com'
const SKIP_FORM_FIELDS = new Set(['host', 'expire', 'accessid'])

const previewSrc = (img: string) => {
  if (!img) return ''
  if (img.startsWith('http') || img.startsWith('//')) {
    return sanitizeExternalUrl(img, { allowProtocolRelative: true }) ?? ''
  }
  return `https://cni.mugzone.net/${img.replace(/^\/+/, '')}!small`
}

type UploadKind = 'cover' | 'skin' | 'preview'

export default function SkinEntry() {
  const { lang, t } = useI18n()
  const { location } = useRouter()
  const { isLoggedIn } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const [skinId, setSkinId] = useState<string>(
    () => new URLSearchParams(location.search).get('id') ?? '',
  )
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [minv, setMinv] = useState('')
  const [maxv, setMaxv] = useState('')
  const [modeBits, setModeBits] = useState<number[]>([])
  const [platBits, setPlatBits] = useState<number[]>([])
  const [preview, setPreview] = useState<string[]>([])
  const [coverSrc, setCoverSrc] = useState('')
  const [skinLink, setSkinLink] = useState('')
  const [saving, setSaving] = useState(false)
  const [statusSaving, setStatusSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)

  useEffect(() => {
    const nextId = new URLSearchParams(location.search).get('id') ?? ''
    setSkinId((prev) => (prev === nextId ? prev : nextId))
  }, [location.search])

  useEffect(() => {
    document.title = `${vt(lang, skinId ? 'skinEntry.editTitle' : 'skinEntry.title')} · Malody V`
  }, [lang, skinId])

  const platformBits = [
    { bit: 1, label: 'PC' },
    { bit: 2, label: t('Pad Horizontal') },
    { bit: 4, label: t('Pad Portrait') },
    { bit: 8, label: t('Phone Horizontal') },
    { bit: 16, label: t('Phone Portrait') },
  ]

  const { data: pageData, reload: reloadPageData } = useLoad<Record<string, any>>(
    async () => {
      if (!isLoggedIn) return {}
      const resp = await fetchUploadSign({ type: 'skin', ...(skinId ? { id: skinId } : {}) })
      return (resp?.data ?? resp ?? {}) as Record<string, any>
    },
    [skinId, isLoggedIn],
    {} as Record<string, any>,
  )

  const btnStable = isLoggedIn && pageData.btn_stable === true
  const btnBeta = isLoggedIn && pageData.btn_beta === true
  const canEdit = isLoggedIn && pageData.can_edit !== false
  const currentStatus = parseOptionalSkinStatus(pageData.skin?.status ?? pageData.status)
  const currentStatusBadge = skinStatusBadge(currentStatus)
  const currentStatusHint =
    currentStatus === 2
      ? vt(lang, 'skinEntry.statusStableHint')
      : currentStatus === 1
        ? vt(lang, 'skinEntry.statusBetaHint')
        : currentStatus === 0
          ? vt(lang, 'skinEntry.statusAlphaHint')
          : ''

  useEffect(() => {
    const skin: Record<string, any> = pageData.skin ?? {}
    if (!skin || Object.keys(skin).length === 0) return
    setName(String(skin.name ?? ''))
    setPrice(String(skin.price ?? ''))
    setMinv(String(skin.client ?? ''))
    setMaxv(String(skin.clientmax ?? ''))
    setModeBits(MODE_BITS.filter((b) => (num(skin.mode, 0) & b.bit) !== 0).map((b) => b.bit))
    setPlatBits([1, 2, 4, 8, 16].filter((bit) => (num(skin.platform, 0) & bit) !== 0))
    const rawCover = String(skin.cover ?? '')
    const rawCoverUrl = String(skin.cover_url ?? '')
    setCoverSrc(rawCover || rawCoverUrl ? normalizeSkinCoverUrl(rawCover, rawCoverUrl) : '')
    setSkinLink(String(skin.link ?? ''))
    const rawPreview =
      pageData.preview ?? (typeof skin.preview === 'string' ? skin.preview.split('|') : skin.preview)
    setPreview(asArray<string>(rawPreview).filter(Boolean))
  }, [pageData])

  const modeValue = modeBits.reduce((sum, b) => sum + b, 0)
  const platValue = platBits.reduce((sum, b) => sum + b, 0)

  const toggleBit = (list: number[], set: (v: number[]) => void, bit: number) => {
    set(list.includes(bit) ? list.filter((b) => b !== bit) : [...list, bit])
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!canEdit) {
      toast(vt(lang, 'skinEntry.noPermission'), 'error')
      return
    }
    if (!name.trim() || name.length > 100) {
      toast(vt(lang, 'skinEntry.validName'), 'error')
      return
    }
    if (price === '' || !Number.isFinite(Number(price))) {
      toast(vt(lang, 'skinEntry.validPrice'), 'error')
      return
    }
    if (modeValue === 0 || platValue === 0) {
      toast(t('Required'), 'error')
      return
    }
    if (saving) return
    setSaving(true)
    try {
      const resp = await submitSkin({
        name,
        price: num(price, 100),
        minv,
        maxv,
        mode: modeValue,
        platform: platValue,
        ...(skinId ? { id: num(skinId, 0) } : {}),
      })
      const id = num(resp?.data?.id ?? resp?.id, 0)
      toast(vt(lang, 'skinEntry.saved'), 'success')
      if (id > 0 && !skinId) setSkinId(String(id))
      else reloadPageData()
    } catch {
      toast(t('Editing is available for active account'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleStatus = async (stat: number) => {
    if (!skinId || statusSaving) return
    const ok = await confirm({
      title: stat === 2 ? vt(lang, 'skinEntry.setStableTitle') : vt(lang, 'skinEntry.setBetaTitle'),
      message: vt(lang, 'skinEntry.setStatusMsg'),
      confirmLabel: t('Confirm'),
    })
    if (!ok) return
    setStatusSaving(true)
    try {
      const resp = await setSkinStatus({ status: stat, id: skinId })
      if (resp && typeof resp.code === 'number' && resp.code < 0) {
        toast(String(resp.message || t('Operation failed')), 'error')
        return
      }
      toast(vt(lang, 'skinEntry.setStatusOk'), 'success')
      reloadPageData()
    } catch {
      toast(t('Operation failed'), 'error')
    } finally {
      setStatusSaving(false)
    }
  }

  const handleDeletePreview = async (img: string) => {
    const ok = await confirm({
      title: t('Delete'),
      message: vt(lang, 'skinEntry.deletePreviewMsg'),
      confirmLabel: t('Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await removeSkinPreview({ img, id: skinId })
      setPreview((list) => list.filter((p) => p !== img))
      toast(vt(lang, 'common.deleted'), 'success')
    } catch {
      toast(vt(lang, 'common.deleteFailed'), 'error')
    }
  }

  const uploadFile = async (kind: UploadKind, file: File) => {
    if (!skinId) {
      toast(vt(lang, 'skinEntry.saveFirst'), 'error')
      return
    }
    setUploading(true)
    try {
      const resp = await fetchUploadSign({ type: 'skin', id: skinId })
      const data = (resp?.data ?? resp ?? {}) as Record<string, any>
      const params: Record<string, any> =
        kind === 'cover'
          ? data.param_img_cover
          : kind === 'preview'
            ? data.param_img_preview
            : data.param_oss
      const key = String(params?.key ?? '')
      if (!key || !params?.policy) throw new Error('missing upload sign')

      const host =
        kind === 'skin'
          ? String(params.host ?? OSS_HOST)
          : String(data.upyun_host_img ?? IMG_HOST)
      if (!isSafeUploadUrl(host)) throw new Error('untrusted upload host')
      const fields: Record<string, string> = {}
      Object.entries(params).forEach(([k, v]) => {
        if (!SKIP_FORM_FIELDS.has(k)) fields[k] = String(v)
      })
      await postFileToOSS(host, fields, file, (loaded, total) => {
        setProgress(total > 0 ? Math.round((loaded / total) * 100) : 0)
      })

      const finish = await finishImageUpload({ path: key })
      if (finish.code !== 0) throw new Error('upload finish failed')

      if (kind === 'cover') setCoverSrc(previewSrc(key))
      if (kind === 'preview') setPreview((list) => [...list, key])
      if (kind === 'skin') setSkinLink(`https://file.mugzone.net/${key}`)
      toast(vt(lang, 'common.uploadSuccess'), 'success')
    } catch {
      toast(vt(lang, 'common.uploadFailed'), 'error')
    } finally {
      setUploading(false)
      setProgress(null)
    }
  }

  const onFile = (kind: UploadKind, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    if (!canEdit) return
    if (kind === 'preview' && preview.length >= 5) {
      toast(vt(lang, 'skinEntry.previewLimit'), 'error')
      return
    }
    if (kind === 'skin') {
      const check = validateSkinPackage(file)
      if (check !== 'ok') {
        toast(check === 'size' ? vt(lang, 'skinEntry.pkgTooLarge') : vt(lang, 'skinEntry.onlyMszMsp'), 'error')
        return
      }
    } else {
      const check = validateUploadImage(file, MAX_AVATAR_COVER_BYTES)
      if (check !== 'ok') {
        toast(check === 'size' ? vt(lang, 'common.imageTooLarge') : vt(lang, 'common.onlyPngJpeg'), 'error')
        return
      }
    }
    if (uploading) return
    void uploadFile(kind, file)
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/store/skin" fallbackLabel={vt(lang, 'skinEntry.backSkins')} />
          {skinId && (
            <Link href={`/store/skin/detail/${skinId}`} className="btn-white btn-sm">
              #{skinId} →
            </Link>
          )}
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, skinId ? 'skinEntry.editTitle' : 'skinEntry.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'skinEntry.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {skinId && currentStatusBadge && (
          <div className="skin-entry-status-bar">
            <span className="skin-entry-status-label">{vt(lang, 'skinEntry.statusLabel')}</span>
            <span className={currentStatusBadge.className}>{currentStatusBadge.label}</span>
            {currentStatusHint && (
              <span className="skin-entry-status-hint">{currentStatusHint}</span>
            )}
          </div>
        )}
        {!skinId && (
          <div className="clarity-notice">
            {vt(lang, 'skinEntry.saveFirstBanner')}
          </div>
        )}
        {!canEdit && (
          <div className="clarity-notice is-error">{vt(lang, 'skinEntry.noPermission')}</div>
        )}

        <form className="v3-editor-sheet" onSubmit={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <div className="v3-field">
              <label htmlFor="skin-name">{t('Skin name')}</label>
              <input
                id="skin-name"
                className="v3-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="v3-field">
              <label htmlFor="skin-price">{t('Price')}</label>
              <input
                id="skin-price"
                className="v3-input num"
                type="number"
                value={price}
                placeholder="100 - 1000"
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="v3-field">
              <label htmlFor="skin-minv">{t('Required')}</label>
              <input
                id="skin-minv"
                className="v3-input"
                type="text"
                value={minv}
                placeholder={vt(lang, 'skinEntry.minVerPlaceholder')}
                onChange={(e) => setMinv(e.target.value)}
              />
            </div>
            <div className="v3-field">
              <label htmlFor="skin-maxv">{t('Required highest')}</label>
              <input
                id="skin-maxv"
                className="v3-input"
                type="text"
                value={maxv}
                placeholder={vt(lang, 'skinEntry.maxVerPlaceholder')}
                onChange={(e) => setMaxv(e.target.value)}
              />
            </div>
          </div>

          <div className="v3-field">
            <label>{t('Mode')}</label>
            <div className="v3-chip-row">
              {MODE_BITS.map((b) => (
                <button
                  key={b.bit}
                  type="button"
                  className="chip"
                  aria-pressed={modeBits.includes(b.bit)}
                  onClick={() => toggleBit(modeBits, setModeBits, b.bit)}
                >
                  <ModeIcon mode={b.modeId} size={14} />
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="v3-field">
            <label>{t('Platform')}</label>
            <div className="v3-chip-row">
              {platformBits.map((b) => (
                <button
                  key={b.bit}
                  type="button"
                  className="chip"
                  aria-pressed={platBits.includes(b.bit)}
                  onClick={() => toggleBit(platBits, setPlatBits, b.bit)}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingBlockStart: 6 }}>
            <button type="submit" className="btn-ink" disabled={saving || !canEdit}>
              {skinId ? t('Save') : t('Next')}
            </button>
            {btnStable && (
              <button
                type="button"
                className="btn-white"
                disabled={statusSaving}
                onClick={() => void handleStatus(2)}
              >
                {vt(lang, 'skinEntry.setStableTitle')}
              </button>
            )}
            {btnBeta && (
              <button
                type="button"
                className="btn-white"
                disabled={statusSaving}
                onClick={() => void handleStatus(1)}
              >
                {vt(lang, 'skinEntry.setBetaTitle')}
              </button>
            )}
            <BackLink
              fallback={skinId ? `/store/skin/detail/${skinId}` : '/store/skin'}
              fallbackLabel={t('Cancel')}
              fixedLabel={t('Cancel')}
              hideArrow
              className="btn-ghost"
            />
          </div>
        </form>

        {Boolean(skinId) && canEdit && (
          <div className="v3-editor-sheet">
            <UploadProgress percent={progress} />

            <div className="v3-field">
              <label>{t('Cover')}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                {coverSrc && (
                  <img
                    src={coverSrc}
                    alt={t('Cover')}
                    style={{ inlineSize: 128, blockSize: 72, objectFit: 'cover', borderRadius: 12, background: 'var(--surface-soft)' }}
                  />
                )}
                <label className="btn-white btn-sm" style={{ cursor: 'pointer' }}>
                  {t('Change cover')}
                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    disabled={uploading}
                    style={{ display: 'none' }}
                    onChange={(e) => onFile('cover', e)}
                  />
                </label>
              </div>
            </div>

            <div className="v3-field">
              <label>{t('Skin file')}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <label className="btn-white btn-sm" style={{ cursor: 'pointer' }}>
                  {t('Upload skin')} (.msz / .msp)
                  <input
                    type="file"
                    accept=".msz,.msp"
                    disabled={uploading}
                    style={{ display: 'none' }}
                    onChange={(e) => onFile('skin', e)}
                  />
                </label>
                {skinLink && /^https?:\/\//i.test(skinLink) && (
                  <a href={skinLink} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: 'var(--ink-600)' }}>
                    {skinLink}
                  </a>
                )}
              </div>
            </div>

            <div className="v3-field">
              <label>{t('Preview image')} ({preview.length}/5)</label>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                {preview.map((img) => (
                  <div
                    key={img}
                    style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', background: 'var(--surface-soft)' }}
                  >
                    <img
                      src={previewSrc(img)}
                      alt=""
                      style={{ inlineSize: 140, blockSize: 84, objectFit: 'cover', display: 'block' }}
                    />
                    <button
                      type="button"
                      className="btn-ink btn-sm"
                      style={{ position: 'absolute', insetBlockStart: 6, insetInlineEnd: 6, minBlockSize: 24, padding: '0 8px', fontSize: 11 }}
                      onClick={() => void handleDeletePreview(img)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {preview.length < 5 && (
                  <label className="btn-white btn-sm" style={{ cursor: 'pointer' }}>
                    + {t('Upload image')}
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={uploading}
                      style={{ display: 'none' }}
                      onChange={(e) => onFile('preview', e)}
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </PageShell>
  )
}
