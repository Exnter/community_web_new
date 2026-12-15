import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import UploadProgress from '../../components/UploadProgress'
import { useLoad } from '../../lib/useLoad'
import { isEditor } from '../../utils/auth'
import { onUpyunSubmit } from './upyunSubmit'
import type { Rec } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import {
  EMPTY_UPLOAD,
  STATIC_HOST,
  fileChangeHandler,
  loadUploadPage,
  signFieldsOf,
} from './uploadCommon'

export default function UploadInternal() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const canAccess = isLoggedIn && isEditor(groups)
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const queryName = new URLSearchParams(window.location.search).get('name') ?? ''

  useEffect(() => {
    document.title = `${vt(lang, 'upload.title.internal')} · Malody V`
  }, [lang])

  const { data } = useLoad<Rec>(
    () => (canAccess ? loadUploadPage('internal') : Promise.resolve(EMPTY_UPLOAD)),
    [canAccess],
    EMPTY_UPLOAD,
  )

  if (!canAccess) return <Error404 />

  const name = queryName || String(data.name ?? '')
  const { policy, signature } = signFieldsOf(data)
  const onFile = fileChangeHandler(setFile)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/" fallbackLabel={vt(lang, 'error.goHome')} />
        </div>
        <h1>{vt(lang, 'upload.title.internal')}</h1>
        <p className="page-head-sub">{name || vt(lang, 'upload.sub')}</p>
      </section>

      <section className="section-block">
        <div className="v3-editor-sheet" style={{ maxInlineSize: 560 }}>
          <form
            ref={formRef}
            action={STATIC_HOST}
            method="post"
            encType="multipart/form-data"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            onSubmit={(e) =>
              onUpyunSubmit(e, {
                form: formRef.current,
                file,
                signParams: { type: 'internal', name },
                defaultHost: STATIC_HOST,
                onProgress: setProgress,
              })
            }
          >
            <div className="v3-field">
              <label htmlFor="internal-file">{t('Select file')}</label>
              <div className="clarity-file-picker">
                <input
                  ref={fileInputRef}
                  id="internal-file"
                  className="clarity-file-input"
                  type="file"
                  name="file"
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
            <div>
              <button type="submit" className="btn-ink" disabled={progress !== null || !file}>
                {t('Save')}
              </button>
            </div>
          </form>
        </div>
      </section>
    </PageShell>
  )
}
