import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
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
import {
  decodeUploadSaveKey,
  isSafeUploadUrl,
  MAX_AVATAR_COVER_BYTES,
  MAX_BANNER_BYTES,
  validateUploadImage,
} from '../utils/security'
import { invalidatePlayerBanner } from '../hooks/usePlayerBanners'
import { ct } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'
import {
  ClarityDatePicker,
  ClaritySegmented,
  ClaritySelect,
} from '../components/ClarityFormControls'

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

export function PlayerEditPage() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: sessionUid, openAuth, updateUserName } = useAuth()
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
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarDragOver, setAvatarDragOver] = useState(false)

  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('')
  const [bannerUploading, setBannerUploading] = useState(false)
  const [bannerDeleting, setBannerDeleting] = useState(false)
  const [bannerDragOver, setBannerDragOver] = useState(false)
  const [bannerImgFailed, setBannerImgFailed] = useState(false)

  const [mediaNotice, setMediaNotice] = useState<{
    tone: 'error' | 'success'
    text: string
  } | null>(null)

  const avatarInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const session = getSession()
    if (!isLoggedIn || !session || session.uid === 1) {
      setInfo(undefined)
      setName('')
      setGender('1')
      setArea('0')
      setBirth('')
      setAvatarFile(null)
      setBannerFile(null)
      setSaveError('')
      setSaveSuccess('')
      setMediaNotice(null)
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
  }, [isLoggedIn, sessionUid, t])

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(avatarFile)
    setAvatarPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [avatarFile])

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(bannerFile)
    setBannerPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [bannerFile])

  const currentBannerSrc = playerBannerUrl(info?.banner ?? info?.banner_url ?? info?.bannerUrl)
  const activeBannerSrc = bannerPreviewUrl || currentBannerSrc

  useEffect(() => {
    setBannerImgFailed(false)
  }, [activeBannerSrc])

  const mapSaveError = (code: number) => {
    if (code === -1) return t('player.edit.error.gold')
    if (code === -2) return t('player.edit.error.invalid')
    if (code === -3) return t('player.edit.error.name')
    if (code === -4) return t('player.edit.error.cooldown')
    if (code === -5) return t('player.edit.error.duplicate')
    return t('player.edit.error.save')
  }

  const stageAvatarFile = (file: File | null) => {
    setMediaNotice(null)
    if (!file) {
      setAvatarFile(null)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      return
    }
    const check = validateUploadImage(file, MAX_AVATAR_COVER_BYTES)
    if (check !== 'ok') {
      const msg =
        check === 'size'
          ? ct(lang, 'security.imageTooLarge').replace(
              '{{mb}}',
              String(Math.round(MAX_AVATAR_COVER_BYTES / (1024 * 1024)))
            )
          : ct(lang, 'player.edit.image.invalidType')
      setMediaNotice({ tone: 'error', text: msg })
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      return
    }
    setAvatarFile(file)
  }

  const stageBannerFile = (file: File | null) => {
    setMediaNotice(null)
    if (!file) {
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      return
    }
    const check = validateUploadImage(file, MAX_BANNER_BYTES)
    if (check !== 'ok') {
      const msg =
        check === 'size'
          ? ct(lang, 'security.imageTooLarge').replace(
              '{{mb}}',
              String(Math.round(MAX_BANNER_BYTES / (1024 * 1024)))
            )
          : ct(lang, 'player.edit.image.invalidType')
      setMediaNotice({ tone: 'error', text: msg })
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      return
    }
    setBannerFile(file)
  }

  const handleBannerDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setBannerDragOver(false)
    if (bannerUploading || bannerDeleting) return
    const file = e.dataTransfer.files?.[0]
    if (file) stageBannerFile(file)
  }

  const handleAvatarDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setAvatarDragOver(false)
    if (avatarUploading) return
    const file = e.dataTransfer.files?.[0]
    if (file) stageAvatarFile(file)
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
    setMediaNotice(null)

    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }
    if (!avatarFile) {
      setMediaNotice({ tone: 'error', text: t('player.edit.avatar.needFile') })
      return
    }

    setAvatarUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 0 })
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', avatarFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      const saveKey = decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      setInfo((prev) => (prev ? { ...prev, avatar: saveKey } : prev))
      setAvatarFile(null)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: t('player.edit.avatar.success') })
      toast(t('player.edit.avatar.success'))
    } catch (err) {
      console.error(err)
      setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleBannerUpload = async () => {
    if (bannerUploading) return
    setMediaNotice(null)

    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }
    if (!bannerFile) {
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.needFile') })
      return
    }

    setBannerUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 1 })
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', bannerFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const saveKey = decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const cleanBanner = saveKey.startsWith('/') ? saveKey : `/${saveKey}`
      invalidatePlayerBanner(session.uid)
      setInfo((prev) =>
        prev ? { ...prev, banner: `${cleanBanner}?time=${Math.floor(Date.now() / 1000)}` } : prev
      )
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.success') })
      toast(ct(lang, 'player.banner.success'))
    } catch (err) {
      console.error(err)
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
    } finally {
      setBannerUploading(false)
    }
  }

  const handleBannerDelete = async () => {
    if (bannerDeleting) return
    setMediaNotice(null)

    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }

    setBannerDeleting(true)
    try {
      const resp = await deletePlayerBanner()
      if (resp.code !== 0) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }
      invalidatePlayerBanner(session.uid)
      setInfo((prev) => (prev ? { ...prev, banner: '' } : prev))
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.deleted') })
      toast(ct(lang, 'player.banner.deleted'))
    } catch (err) {
      console.error(err)
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
    } finally {
      setBannerDeleting(false)
    }
  }

  const genderOptions = useMemo(
    () => [
      { value: '1', label: t('player.gender.male') },
      { value: '2', label: t('player.gender.female') },
      { value: '3', label: t('player.gender.other') },
    ],
    [t]
  )

  const regionOptions = useMemo(() => {
    const unsetLabel = ct(lang, 'player.edit.region.unset')
    return Object.keys(regionMap)
      .map(Number)
      .sort((a, b) => a - b)
      .map((code) => {
        if (code === 0) {
          return {
            value: '0',
            label: unsetLabel,
            keywords: 'unknown unset none 未设置',
          }
        }
        const meta = regionMap[code]
        const translated = t(meta.labelKey)
        const label = translated === meta.labelKey ? meta.fallback : translated
        return {
          value: String(code),
          label,
          keywords: `${meta.fallback} ${code}`,
        }
      })
  }, [lang, t])

  const weekdays = useMemo(
    () => ct(lang, 'player.edit.birth.weekdays').split(','),
    [lang]
  )

  const displayName = name.trim() || info?.name || info?.username || '—'
  const showBannerImage = Boolean(activeBannerSrc && !bannerImgFailed)

  return (
    <div className="player-edit-shell">
      <section className="page-head">
        <div className="detail-crumb-row">
          <Link
            href={info?.uid ? `/player/${info.uid}` : '/page/all/player'}
            className="btn-ghost"
          >
            ← {t('player.edit.back')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('player.edit.title')}</h1>
            <p className="page-head-sub">{ct(lang, 'player.edit.desc')}</p>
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
        <section className="surface-sheet player-edit-master" aria-busy="true">
          <div className="player-edit-banner is-empty">
            <div className="skel-block" style={{ inlineSize: '100%', blockSize: '100%', borderRadius: 0 }} />
          </div>
          <div className="player-edit-body">
            <div className="player-edit-identity">
              <div className="player-edit-avatar-slot">
                <div className="skel-block" style={{ inlineSize: 80, blockSize: 80 }} />
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="skel-block" style={{ inlineSize: '28%', blockSize: 22 }} />
                <div className="skel-block" style={{ inlineSize: '46%', blockSize: 13 }} />
              </div>
            </div>
            <div className="player-edit-divider" />
            <div className="player-edit-grid">
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
            </div>
          </div>
        </section>
      ) : (
        <section className="surface-sheet player-edit-master">
          {/* Hidden native file inputs (never rendered visibly) */}
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => stageAvatarFile(e.target.files?.[0] ?? null)}
          />
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => stageBannerFile(e.target.files?.[0] ?? null)}
          />

          {/* Interactive Live Profile Banner Stage */}
          <div
            className={`player-edit-banner${showBannerImage ? ' has-image' : ' is-empty'}${bannerDragOver ? ' is-dragover' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setBannerDragOver(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setBannerDragOver(false)
              }
            }}
            onDrop={handleBannerDrop}
          >
            {showBannerImage ? (
              <>
                <img
                  src={activeBannerSrc}
                  alt={ct(lang, 'player.banner.title')}
                  referrerPolicy="no-referrer"
                  onError={() => setBannerImgFailed(true)}
                />
                <span className="player-edit-banner-fade" aria-hidden="true" />
              </>
            ) : (
              <button
                type="button"
                className="player-edit-banner-empty"
                disabled={bannerUploading || bannerDeleting}
                onClick={() => bannerInputRef.current?.click()}
              >
                <span className="player-edit-banner-empty-ico" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                    <rect
                      x="3"
                      y="5"
                      width="18"
                      height="14"
                      rx="3.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <circle cx="8.5" cy="10" r="1.5" fill="currentColor" />
                    <path
                      d="m4.5 16.5 4.8-4.5 3.6 3.3 2.5-2.3 4.1 3.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="player-edit-banner-empty-title">
                  {ct(lang, 'player.banner.empty')}
                </span>
                <span className="player-edit-banner-empty-sub">
                  {ct(lang, 'player.banner.hint')}
                </span>
              </button>
            )}

            <div className="player-edit-banner-bar">
              {bannerFile ? (
                <>
                  <span className="player-edit-glass-tag">
                    <span className="player-edit-dot is-accent" aria-hidden="true" />
                    {ct(lang, 'player.banner.previewTag')}
                  </span>
                  <button
                    type="button"
                    className="player-edit-glass-btn"
                    disabled={bannerUploading}
                    onClick={() => stageBannerFile(null)}
                  >
                    {ct(lang, 'common.cancel')}
                  </button>
                  <button
                    type="button"
                    className="btn-ink btn-sm"
                    disabled={bannerUploading}
                    onClick={handleBannerUpload}
                  >
                    {bannerUploading && <span className="loading-spinner" aria-hidden="true" />}
                    {bannerUploading
                      ? ct(lang, 'player.banner.uploading')
                      : ct(lang, 'player.banner.upload')}
                  </button>
                </>
              ) : (
                <>
                  {currentBannerSrc && !bannerImgFailed && (
                    <button
                      type="button"
                      className="player-edit-glass-btn is-danger"
                      disabled={bannerDeleting || bannerUploading}
                      onClick={handleBannerDelete}
                    >
                      {bannerDeleting && <span className="loading-spinner" aria-hidden="true" />}
                      {bannerDeleting
                        ? ct(lang, 'player.banner.deleting')
                        : ct(lang, 'player.banner.delete')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="player-edit-glass-btn"
                    disabled={bannerDeleting || bannerUploading}
                    onClick={() => bannerInputRef.current?.click()}
                  >
                    <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" aria-hidden="true">
                      <path
                        d="M2.5 11.2V12a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-.8M8 2.5v7.2M5.2 5.3 8 2.5l2.8 2.8"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    {currentBannerSrc && !bannerImgFailed
                      ? ct(lang, 'player.banner.change')
                      : ct(lang, 'player.banner.set')}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="player-edit-body">
            {/* Live Identity & Avatar Upload Row */}
            <div className="player-edit-identity">
              <div className="player-edit-identity-left">
                <div className="player-edit-avatar-slot">
                  <button
                    type="button"
                    className={`player-edit-avatar-btn${avatarDragOver ? ' is-dragover' : ''}`}
                    aria-label={ct(lang, 'player.edit.avatar.change')}
                    disabled={avatarUploading}
                    onClick={() => avatarInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setAvatarDragOver(true)
                    }}
                    onDragLeave={() => setAvatarDragOver(false)}
                    onDrop={handleAvatarDrop}
                  >
                    <AvatarImage
                      key={avatarPreviewUrl || info?.avatar || 'avatar-default'}
                      src={avatarPreviewUrl || avatarUrl(info?.avatar, info?.uid)}
                      seed={info?.uid}
                      alt={displayName}
                      className="avatar-img player-edit-avatar-img"
                      width={80}
                      height={80}
                    />
                    <span className="player-edit-avatar-scrim" aria-hidden="true">
                      <svg viewBox="0 0 20 20" width="20" height="20" fill="none">
                        <path
                          d="M3.5 7.2A2.2 2.2 0 0 1 5.7 5h1.2l1-1.4h4.2l1 1.4h1.2a2.2 2.2 0 0 1 2.2 2.2v6.6A2.2 2.2 0 0 1 14.3 16H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2Z"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <circle cx="10" cy="10.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    </span>
                  </button>
                </div>

                <div className="player-edit-identity-meta">
                  <div className="player-edit-name-row">
                    <strong className="player-edit-name">{displayName}</strong>
                    {info?.uid && <span className="pill-tag mono num">UID {info.uid}</span>}
                  </div>
                  <p className="player-edit-caption">
                    {avatarFile ? (
                      <>
                        <span className="player-edit-dot is-accent" aria-hidden="true" />
                        <span>
                          {ct(lang, 'player.edit.avatar.previewTag')} · {avatarFile.name}
                        </span>
                      </>
                    ) : (
                      ct(lang, 'player.edit.avatar.hint')
                    )}
                  </p>
                </div>
              </div>

              <div className="player-edit-avatar-actions">
                {avatarFile ? (
                  <>
                    <button
                      type="button"
                      className="btn-white btn-sm"
                      disabled={avatarUploading}
                      onClick={() => stageAvatarFile(null)}
                    >
                      {ct(lang, 'common.cancel')}
                    </button>
                    <button
                      type="button"
                      className="btn-ink btn-sm"
                      disabled={avatarUploading}
                      onClick={handleAvatarUpload}
                    >
                      {avatarUploading && <span className="loading-spinner" aria-hidden="true" />}
                      {avatarUploading
                        ? t('player.edit.avatar.uploading')
                        : ct(lang, 'player.edit.avatar.confirm')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn-white btn-sm"
                    disabled={avatarUploading}
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    {ct(lang, 'player.edit.avatar.change')}
                  </button>
                )}
              </div>
            </div>

            {mediaNotice && (
              <div
                className={`player-edit-feedback is-${mediaNotice.tone}`}
                role={mediaNotice.tone === 'error' ? 'alert' : 'status'}
              >
                <span className="player-edit-feedback-dot" aria-hidden="true" />
                <span>{mediaNotice.text}</span>
              </div>
            )}

            <div className="player-edit-divider" aria-hidden="true" />

            {/* Basic Information Form */}
            <form className="player-edit-form" onSubmit={handleSave}>
              <div className="player-edit-section-head">
                <h2>{ct(lang, 'player.edit.section.basic')}</h2>
              </div>

              <div className="player-edit-grid">
                <label className="form-field">
                  <span className="form-label">{t('player.edit.field.name')}</span>
                  <input
                    className="clarity-field-control"
                    type="text"
                    value={name}
                    placeholder={t('player.edit.field.namePlaceholder')}
                    autoComplete="nickname"
                    onChange={(e) => {
                      setSaveError('')
                      setSaveSuccess('')
                      setName(e.target.value)
                    }}
                  />
                </label>

                <div className="form-field">
                  <span className="form-label">{t('player.edit.field.gender')}</span>
                  <ClaritySegmented
                    options={genderOptions}
                    value={gender}
                    ariaLabel={t('player.edit.field.gender')}
                    onChange={(val) => {
                      setSaveError('')
                      setSaveSuccess('')
                      setGender(val)
                    }}
                  />
                </div>

                <div className="form-field">
                  <span className="form-label">{t('player.edit.field.area')}</span>
                  <ClaritySelect
                    options={regionOptions}
                    value={area}
                    searchable
                    ariaLabel={t('player.edit.field.area')}
                    searchPlaceholder={ct(lang, 'player.edit.region.search')}
                    emptyText={ct(lang, 'player.edit.region.empty')}
                    onChange={(val) => {
                      setSaveError('')
                      setSaveSuccess('')
                      setArea(val)
                    }}
                  />
                </div>

                <div className="form-field">
                  <span className="form-label">{t('player.edit.field.birth')}</span>
                  <ClarityDatePicker
                    value={birth}
                    lang={lang}
                    ariaLabel={t('player.edit.field.birth')}
                    placeholder={ct(lang, 'player.edit.birth.placeholder')}
                    clearLabel={ct(lang, 'player.edit.birth.clear')}
                    todayLabel={ct(lang, 'player.edit.birth.today')}
                    selectYearLabel={ct(lang, 'player.edit.birth.selectYear')}
                    selectMonthLabel={ct(lang, 'player.edit.birth.selectMonth')}
                    weekdays={weekdays}
                    onChange={(val) => {
                      setSaveError('')
                      setSaveSuccess('')
                      setBirth(val)
                    }}
                  />
                </div>
              </div>

              <div className="player-edit-footer">
                <div className="player-edit-status">
                  {saveError ? (
                    <span className="player-edit-status-msg is-error" role="alert">
                      <span className="player-edit-feedback-dot" aria-hidden="true" />
                      {saveError}
                    </span>
                  ) : saveSuccess ? (
                    <span className="player-edit-status-msg is-success" role="status">
                      <span className="player-edit-feedback-dot" aria-hidden="true" />
                      {saveSuccess}
                    </span>
                  ) : (
                    <span className="form-hint">{ct(lang, 'player.edit.hint')}</span>
                  )}
                </div>

                <button type="submit" className="btn-ink" disabled={saving}>
                  {saving && <span className="loading-spinner" aria-hidden="true" />}
                  {saving ? t('player.edit.saving') : t('player.edit.save')}
                </button>
              </div>
            </form>
          </div>
        </section>
      )}
    </div>
  )
}

export default PlayerEditPage
