import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import UploadProgress from '../../components/UploadProgress'
import { num } from '../../utils/data'
import { useLoad } from '../../lib/useLoad'
import { URLS } from '../../lib/urls'
import { coverUrl } from '../../utils/formatters'
import { onUpyunSubmit } from './upyunSubmit'
import type { Rec } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import {
  EMPTY_UPLOAD,
  IMG_HOST,
  fileChangeHandler,
  loadUploadPage,
  signFieldsOf,
  type UploadSong,
} from './uploadCommon'

export default function UploadCover() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const [sp] = useSearchParams()
  const rawSid = sp.get('sid') ?? ''
  const sid = /^\d+$/.test(rawSid) ? rawSid : ''
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'upload.title.cover')} · Malody V`
  }, [lang])

  const { data } = useLoad<Rec>(
    () => (isLoggedIn && sid ? loadUploadPage('cover', { sid }) : Promise.resolve(EMPTY_UPLOAD)),
    [sid, isLoggedIn],
    EMPTY_UPLOAD,
  )

  const song = (data.song ?? {}) as UploadSong
  const songId = num(song.id, 0) || num(sid, 0)
  const cover = String(song.cover_url ?? song.cover ?? '')
  const { policy, signature } = signFieldsOf(data)
  const onFile = fileChangeHandler(setFile)
  const backHref = songId > 0 ? `/song/${songId}` : '/'

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={backHref}
            fallbackLabel={t('Cancel')}
            fixedLabel={t('Cancel')}
          />
        </div>
        <h1>{vt(lang, 'upload.title.cover')}</h1>
        <p className="page-head-sub">{vt(lang, 'upload.sub')}</p>
      </section>

      <section className="section-block">
        <div className="v3-editor-sheet" style={{ maxInlineSize: 560 }}>
          {cover && (
            <img
              src={coverUrl(cover)}
              alt="Current cover"
              style={{
                inlineSize: 160,
                blockSize: 160,
                objectFit: 'cover',
                borderRadius: 16,
                display: 'block',
                background: 'var(--surface-soft)',
              }}
            />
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
                signParams: { type: 2, sid: songId },
                defaultHost: IMG_HOST,
                onProgress: setProgress,
                successUrl: songId > 0 ? URLS.song(songId) : URLS.index,
              })
            }
          >
            <div className="v3-field">
              <label htmlFor="cover-file">{t('New cover')}</label>
              <div className="clarity-file-picker">
                <input
                  ref={fileInputRef}
                  id="cover-file"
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
              <BackLink
                fallback={backHref}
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
