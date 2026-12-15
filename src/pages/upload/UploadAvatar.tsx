import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import UploadProgress from '../../components/UploadProgress'
import AvatarImage from '../../components/AvatarImage'
import { num } from '../../utils/data'
import { useLoad } from '../../lib/useLoad'
import { avatarUidUrl } from '../../utils/formatters'
import { onUpyunSubmit } from './upyunSubmit'
import type { Rec } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import {
  EMPTY_UPLOAD,
  IMG_HOST,
  fileChangeHandler,
  loadUploadPage,
  signFieldsOf,
  type UploadTarget,
} from './uploadCommon'

export default function UploadAvatar() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'upload.title.avatar')} · Malody V`
  }, [lang])

  const { data } = useLoad<Rec>(
    () => (isLoggedIn ? loadUploadPage('avatar') : Promise.resolve(EMPTY_UPLOAD)),
    [isLoggedIn],
    EMPTY_UPLOAD,
  )

  const target = (data.target ?? {}) as UploadTarget
  const toUid = String(data.to_uid ?? '')
  const targetId: number | string = target.id ?? toUid
  const uidNum = num(targetId, 0)
  const { policy, signature } = signFieldsOf(data)
  const onFile = fileChangeHandler(setFile)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={uidNum > 0 ? `/accounts/user/${uidNum}` : '/accounts/config/profile'}
            fallbackLabel={t('Cancel')}
            fixedLabel={t('Cancel')}
          />
        </div>
        <h1>{vt(lang, 'upload.title.avatar')}</h1>
        <p className="page-head-sub">{vt(lang, 'upload.sub')}</p>
      </section>

      <section className="section-block">
        <div className="v3-editor-sheet" style={{ maxInlineSize: 560 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <AvatarImage
              src={avatarUidUrl(uidNum, 128)}
              seed={uidNum}
              alt=""
              width={72}
              height={72}
              className="avatar-img"
            />
            <div>
              <strong style={{ display: 'block', fontSize: 14, color: 'var(--ink-900)' }}>
                {t('Current')}
              </strong>
            </div>
          </div>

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
                signParams: { type: 0, uid: uidNum },
                defaultHost: IMG_HOST,
                onProgress: setProgress,
              })
            }
          >
            <div className="v3-field">
              <label htmlFor="avatar-file">{t('New image')}</label>
              <div className="clarity-file-picker">
                <input
                  ref={fileInputRef}
                  id="avatar-file"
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
                fallback={uidNum > 0 ? `/accounts/user/${uidNum}` : '/accounts/config/profile'}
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
