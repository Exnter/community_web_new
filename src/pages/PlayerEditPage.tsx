import { useEffect, useState, type FormEvent } from 'react'
import {
  deletePlayerBanner,
  fetchPlayerImageUpload,
  fetchPlayerInfo,
  finishImageUpload,
  getSession,
  savePlayerInfo,
  type RespPlayerInfoData,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { avatarUrl, playerBannerUrl } from '../utils/formatters'
import { regionMap } from '../utils/profile'
import { ct } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'

const formatBirthInput = (raw?: number): string => {
  if (!raw || !Number.isFinite(raw)) return ''
  const ms = raw <= 10_000_000_000 ? raw * 1000 : raw
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const formatBirthPayload = (val: string): string | undefined => {
  const trimmed = val.trim()
  if (!trimmed) return undefined
  const [y, m, d] = trimmed.split('-').map((p) => Number(p))
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return undefined
  return `${y}-${m}-${d}`
}

const decodeSaveKey = (policy?: string): string | undefined => {
  if (!policy) return undefined
  try {
    const parsed = JSON.parse(atob(policy)) as Record<string, unknown>
    return typeof parsed['save-key'] === 'string' ? parsed['save-key'] : undefined
  } catch {
    return undefined
  }
}

export function PlayerEditPage() {
  const { lang, t } = useI18n()
  const { openAuth, updateUserName } = useAuth()
  const { toast } = useToast()

  const [info, setInfo] = useState<RespPlayerInfoData | undefined>()
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [name, setName] = useState('')
  const [gender, setGender] = useState('1')
  const [area, setArea] = useState('0')
  const [birth, setBirth] = useState('')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const [avatarSuccess, setAvatarSuccess] = useState('')

  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [bannerUploading, setBannerUploading] = useState(false)
  const [bannerDeleting, setBannerDeleting] = useState(false)
  const [bannerError, setBannerError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')

  useEffect(() => {
    const session = getSession()
    if (!session || session.uid === 1) {
      setLoadError(t('player.edit.login'))
      return
    }
    let cancelled = false
    setLoading(true)
    setLoadError('')

    fetchPlayerInfo({ uid: session.uid })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLoadError(t('player.edit.error.load'))
          return
        }
        const data = resp.data ?? (resp as unknown as RespPlayerInfoData)
        setInfo({ ...data, uid: data.uid ?? session.uid })
        setName(data.name ?? data.username ?? '')
        const g = data.gender
        setGender(g === 1 || g === 2 || g === 3 ? String(g) : '1')
        setArea(String(data.area ?? data.country ?? 0))
        setBirth(formatBirthInput(data.birth))
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setLoadError(t('player.edit.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [t])

  const mapSaveError = (code: number) => {
    if (code === -1) return t('player.edit.error.gold')
    if (code === -2) return t('player.edit.error.invalid')
    if (code === -3) return t('player.edit.error.name')
    if (code === -4) return t('player.edit.error.cooldown')
    if (code === -5) return t('player.edit.error.duplicate')
    return t('player.edit.error.save')
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaveError('')
    setSaveSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setSaveError(t('player.edit.login'))
      openAuth('signin')
      return
    }

    setSaving(true)
    const trimmedName = name.trim()
    try {
      const resp = await savePlayerInfo({
        name: trimmedName || undefined,
        gender: Number(gender),
        area: Number(area),
        birth: formatBirthPayload(birth),
      })
      if (resp.code !== 0) {
        setSaveError(mapSaveError(resp.code))
        return
      }
      let birthTs: number | undefined
      if (birth.trim()) {
        const [y, m, d] = birth.split('-').map(Number)
        if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
          birthTs = Math.floor(Date.UTC(y, m - 1, d) / 1000)
        }
      }
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              name: trimmedName || prev.name,
              username: trimmedName || prev.username,
              gender: Number(gender),
              area: Number(area),
              birth: birthTs ?? prev.birth,
            }
          : prev
      )
      if (trimmedName) updateUserName(trimmedName)
      setSaveSuccess(t('player.edit.saved'))
      toast(t('player.edit.saved'))
    } catch (err) {
      console.error(err)
      setSaveError(t('player.edit.error.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleAvatarUpload = async () => {
    if (avatarUploading) return
    setAvatarError('')
    setAvatarSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setAvatarError(t('player.edit.login'))
      openAuth('signin')
      return
    }
    if (!avatarFile) {
      setAvatarError(t('player.edit.avatar.needFile'))
      return
    }

    setAvatarUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 0 })
      if (sign.code !== 0 || !sign.url || !sign.meta) {
        setAvatarError(t('player.edit.avatar.error'))
        return
      }

      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', avatarFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setAvatarError(t('player.edit.avatar.error'))
        return
      }

      const saveKey = decodeSaveKey(sign.meta.policy)
      if (!saveKey) {
        setAvatarError(t('player.edit.avatar.error'))
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setAvatarError(t('player.edit.avatar.error'))
        return
      }

      setInfo((prev) => (prev ? { ...prev, avatar: saveKey } : prev))
      setAvatarFile(null)
      setAvatarSuccess(t('player.edit.avatar.success'))
      toast(t('player.edit.avatar.success'))
    } catch (err) {
      console.error(err)
      setAvatarError(t('player.edit.avatar.error'))
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleBannerUpload = async () => {
    if (bannerUploading) return
    setBannerError('')
    setBannerSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setBannerError(t('player.edit.login'))
      openAuth('signin')
      return
    }
    if (!bannerFile) {
      setBannerError(ct(lang, 'player.banner.needFile'))
      return
    }

    setBannerUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 1 })
      if (sign.code !== 0 || !sign.url || !sign.meta) {
        setBannerError(ct(lang, 'player.banner.error'))
        return
      }

      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', bannerFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setBannerError(ct(lang, 'player.banner.error'))
        return
      }

      const saveKey = decodeSaveKey(sign.meta.policy)
      if (!saveKey) {
        setBannerError(ct(lang, 'player.banner.error'))
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setBannerError(ct(lang, 'player.banner.error'))
        return
      }

      const cleanBanner = saveKey.startsWith('/') ? saveKey : `/${saveKey}`
      setInfo((prev) =>
        prev ? { ...prev, banner: `${cleanBanner}?time=${Math.floor(Date.now() / 1000)}` } : prev
      )
      setBannerFile(null)
      setBannerSuccess(ct(lang, 'player.banner.success'))
      toast(ct(lang, 'player.banner.success'))
    } catch (err) {
      console.error(err)
      setBannerError(ct(lang, 'player.banner.error'))
    } finally {
      setBannerUploading(false)
    }
  }

  const handleBannerDelete = async () => {
    if (bannerDeleting) return
    setBannerError('')
    setBannerSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setBannerError(t('player.edit.login'))
      openAuth('signin')
      return
    }

    setBannerDeleting(true)
    try {
      const resp = await deletePlayerBanner()
      if (resp.code !== 0) {
        setBannerError(ct(lang, 'player.banner.error'))
        return
      }
      setInfo((prev) => (prev ? { ...prev, banner: '' } : prev))
      setBannerSuccess(ct(lang, 'player.banner.deleted'))
      toast(ct(lang, 'player.banner.deleted'))
    } catch (err) {
      console.error(err)
      setBannerError(ct(lang, 'player.banner.error'))
    } finally {
      setBannerDeleting(false)
    }
  }

  const currentBannerSrc = playerBannerUrl(info?.banner ?? info?.banner_url ?? info?.bannerUrl)

  const regionEntries = Object.keys(regionMap)
    .map(Number)
    .sort((a, b) => a - b)

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <Link href={info?.uid ? `/player/${info.uid}` : '/page/all/player'} className="btn-ghost">
            ← {t('player.edit.back')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('player.edit.title')}</h1>
            <p className="page-head-sub">{t('player.edit.desc')}</p>
          </div>
        </div>
      </section>

      {loadError ? (
        <div className="clarity-notice is-error">
          <span>{loadError}</span>
          <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
            {t('topbar.signIn')}
          </button>
        </div>
      ) : loading ? (
        <div className="surface-sheet form-stack">
          <div className="skel-block" style={{ inlineSize: '40%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
        </div>
      ) : (
        <section className="edit-layout-2">
          <form className="surface-sheet form-stack" onSubmit={handleSave}>
            <div className="form-grid-2">
              <label className="form-field">
                <span className="form-label">{t('player.edit.field.name')}</span>
                <input
                  className="dlg-input"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setSaveError('')
                    setSaveSuccess('')
                    setName(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('player.edit.field.birth')}</span>
                <input
                  className="dlg-input"
                  type="date"
                  value={birth}
                  onChange={(e) => {
                    setSaveError('')
                    setSaveSuccess('')
                    setBirth(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('player.edit.field.gender')}</span>
                <select
                  className="dlg-select"
                  value={gender}
                  onChange={(e) => {
                    setSaveError('')
                    setSaveSuccess('')
                    setGender(e.target.value)
                  }}
                >
                  <option value="1">{t('player.gender.male')}</option>
                  <option value="2">{t('player.gender.female')}</option>
                  <option value="3">{t('player.gender.other')}</option>
                </select>
              </label>

              <label className="form-field">
                <span className="form-label">{t('player.edit.field.area')}</span>
                <select
                  className="dlg-select"
                  value={area}
                  onChange={(e) => {
                    setSaveError('')
                    setSaveSuccess('')
                    setArea(e.target.value)
                  }}
                >
                  {regionEntries.map((code) => {
                    const meta = regionMap[code]
                    const label = t(meta.labelKey)
                    return (
                      <option key={code} value={String(code)}>
                        {label === meta.labelKey ? meta.fallback : label}
                      </option>
                    )
                  })}
                </select>
              </label>
            </div>

            {saveError && <p className="dlg-err">{saveError}</p>}
            {saveSuccess && <p className="dlg-ok">{saveSuccess}</p>}

            <div className="form-actions">
              <button type="submit" className="btn-ink" disabled={saving}>
                {saving ? t('player.edit.saving') : t('player.edit.save')}
              </button>
            </div>
          </form>

          <div className="form-stack">
            <div className="surface-sheet form-stack">
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 17 }}>
                {t('player.edit.avatar.upload')}
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <AvatarImage
                  src={avatarUrl(info?.avatar, info?.uid)}
                  seed={info?.uid}
                  alt={name}
                  className="avatar-img avatar-xl"
                  width={72}
                  height={72}
                />
                <span className="form-hint">PNG / JPEG</span>
              </div>
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="file-drop-input"
                onChange={(e) => {
                  setAvatarError('')
                  setAvatarSuccess('')
                  setAvatarFile(e.target.files?.[0] ?? null)
                }}
              />
              {avatarError && <p className="dlg-err">{avatarError}</p>}
              {avatarSuccess && <p className="dlg-ok">{avatarSuccess}</p>}
              <div className="form-actions">
                <button
                  type="button"
                  className="btn-ink btn-sm"
                  disabled={avatarUploading}
                  onClick={handleAvatarUpload}
                >
                  {avatarUploading
                    ? t('player.edit.avatar.uploading')
                    : t('player.edit.avatar.upload')}
                </button>
              </div>
            </div>

            <div className="surface-sheet form-stack">
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 17 }}>
                {ct(lang, 'player.banner.title')}
              </h2>
              {currentBannerSrc ? (
                <div className="cover-upload-preview">
                  <img src={currentBannerSrc} alt="Profile banner" referrerPolicy="no-referrer" />
                </div>
              ) : (
                <p className="form-hint">{ct(lang, 'player.banner.empty')}</p>
              )}
              <span className="form-hint">{ct(lang, 'player.banner.hint')}</span>
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="file-drop-input"
                onChange={(e) => {
                  setBannerError('')
                  setBannerSuccess('')
                  setBannerFile(e.target.files?.[0] ?? null)
                }}
              />
              {bannerError && <p className="dlg-err">{bannerError}</p>}
              {bannerSuccess && <p className="dlg-ok">{bannerSuccess}</p>}
              <div className="form-actions">
                {currentBannerSrc && (
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={bannerDeleting || bannerUploading}
                    onClick={handleBannerDelete}
                  >
                    {bannerDeleting
                      ? ct(lang, 'player.banner.deleting')
                      : ct(lang, 'player.banner.delete')}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ink btn-sm"
                  disabled={bannerUploading || bannerDeleting}
                  onClick={handleBannerUpload}
                >
                  {bannerUploading
                    ? ct(lang, 'player.banner.uploading')
                    : ct(lang, 'player.banner.upload')}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  )
}

export default PlayerEditPage
