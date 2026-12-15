import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import UploadProgress from '../../components/UploadProgress'
import { num } from '../../utils/data'
import { useLoad } from '../../lib/useLoad'
import { deleteBanner } from '../../network/pageContent'
import { sanitizeExternalUrl } from '../../utils/security'
import { onUpyunSubmit } from './upyunSubmit'
import type { Rec } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import {
  EMPTY_UPLOAD,
  IMG_HOST,
  fileChangeHandler,
  loadUploadPage,
  signFieldsOf,
} from './uploadCommon'

export default function UploadBanner() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [deleted, setDeleted] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'upload.title.banner')} · Malody V`
  }, [lang])

  const { data } = useLoad<Rec>(
    () => (isLoggedIn ? loadUploadPage('banner') : Promise.resolve(EMPTY_UPLOAD)),
    [isLoggedIn],
    EMPTY_UPLOAD,
  )

  const toUid = String(data.to_uid ?? '')
  const rawBanner = deleted ? '' : String(data.banner ?? '')
  const banner = rawBanner ? (sanitizeExternalUrl(rawBanner, { allowProtocolRelative: true }) ?? '') : ''
  const { policy, signature } = signFieldsOf(data)
  const onFile = fileChangeHandler(setFile)

  const handleDelete = async () => {
    if (!isLoggedIn) return
    const ok = await confirm({
      title: t('Delete'),
      message: 'Remove your custom profile banner?',
      confirmLabel: t('Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteBanner()
      setDeleted(true)
      toast('Banner removed', 'success')
    } catch {
      toast('Delete failed', 'error')
    }
  }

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
          {banner ? (
            <img
              src={banner}
              alt="Current banner"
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
                color: 'var(--ink-400)',
                fontSize: 13,
              }}
            >
              No banner configured
            </div>
          )}

          <form
            ref={formRef}
            action={IMG_HOST}
            method="post"
            encType="multipart/form-data"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            onSubmit={(e) =>
              onUpyunSubmit(e, {
                form: formRef.current,
                file,
                signParams: { type: 1, uid: num(toUid, 0) },
                defaultHost: IMG_HOST,
                onProgress: setProgress,
              })
            }
          >
            <div className="v3-field">
              <label htmlFor="banner-file">{t('New image')}</label>
              <div className="clarity-file-picker">
                <input
                  ref={fileInputRef}
                  id="banner-file"
                  className="clarity-file-input"
                  type="file"
                  name="file"
                  accept="image/png, image/jpeg"
                  onChange={onFile}
                />
                <button
                  type="button"
                  className="btn-white btn-sm clarity-file-trigger"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t('Select file')}
                </button>
                <span className="clarity-file-name">
                  {file
                    ? file.name
                    : lang === 'zh-hant'
                      ? '未選擇檔案'
                      : lang.startsWith('zh')
                        ? '未选择文件'
                        : lang === 'ja'
                          ? 'ファイル未選択'
                          : 'No file selected'}
                </span>
              </div>
            </div>
            <input name="policy" type="hidden" value={policy} readOnly />
            <input name="signature" type="hidden" value={signature} readOnly />
            <UploadProgress percent={progress} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="submit" className="btn-ink" disabled={!isLoggedIn || progress !== null || !file}>
                {t('Save')}
              </button>
              {isLoggedIn && banner && (
                <button type="button" className="btn-danger-soft btn-md" onClick={() => void handleDelete()}>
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
