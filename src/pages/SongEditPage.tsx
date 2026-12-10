import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  fetchSongCoverUpload,
  fetchSongInfo,
  finishImageUpload,
  getSession,
  saveSongInfo,
  type RespSongInfo,
  type RespTagMeta,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { coverUrl } from '../utils/formatters'
import {
  decodeUploadSaveKey,
  isSafeUploadUrl,
  parsePositiveIntId,
} from '../utils/security'
import { ClarityCoverUploader } from '../components/ClarityFormControls'

const parseSongId = (pathname: string, search: string): number | undefined => {
  const match = pathname.match(/\/song\/(\d+)\/edit/)
  if (match) return parsePositiveIntId(match[1])
  return parsePositiveIntId(new URLSearchParams(search).get('sid'))
}

const parseLengthInput = (raw: string): number | undefined => {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':')
    if (parts.length !== 2) return undefined
    const mins = Number(parts[0])
    const secs = Number(parts[1])
    if (
      !Number.isInteger(mins) ||
      !Number.isFinite(secs) ||
      mins < 0 ||
      secs < 0 ||
      secs >= 60
    ) {
      return undefined
    }
    return mins * 60 + secs
  }
  const num = Number(trimmed)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

export function SongEditPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { openAuth } = useAuth()
  const { toast } = useToast()

  const songId = useMemo(
    () => parseSongId(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const [info, setInfo] = useState<RespSongInfo | undefined>()
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [titleOrg, setTitleOrg] = useState('')
  const [artistOrg, setArtistOrg] = useState('')
  const [lengthStr, setLengthStr] = useState('')
  const [bpmStr, setBpmStr] = useState('')
  const [tagOptions, setTagOptions] = useState<RespTagMeta[]>([])
  const [selectedTags, setSelectedTags] = useState<number[]>([])

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverUploading, setCoverUploading] = useState(false)
  const [coverError, setCoverError] = useState('')
  const [coverSuccess, setCoverSuccess] = useState('')

  useEffect(() => {
    if (!songId || Number.isNaN(songId)) {
      setLoadError(t('song.error.missingId'))
      return
    }
    let cancelled = false
    setLoading(true)
    setLoadError('')

    fetchSongInfo({ sid: songId, meta: 1 })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLoadError(t('song.error.load'))
          return
        }
        setInfo(resp)
        setTitle(resp.title ?? '')
        setArtist(resp.artist ?? '')
        setTitleOrg(resp.titleOrg ?? '')
        setArtistOrg(resp.artistOrg ?? '')
        setLengthStr(resp.length ? String(resp.length) : '')
        setBpmStr(resp.bpm ? String(resp.bpm) : '')
        setTagOptions(resp.tagOptions ?? [])
        setSelectedTags(resp.tags ?? [])
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setLoadError(t('song.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [songId, t])

  const clearFeedback = () => {
    setSaveError('')
    setSaveSuccess('')
  }

  const requireAuth = () => {
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return false
    }
    return true
  }

  const mapSaveError = (code: number) => {
    const mod = Math.abs(code) % 1000
    if (mod === 1) return t('song.edit.error.required')
    if (mod === 2) return t('song.error.missingId')
    if (mod === 3) return t('song.edit.error.invalidChar')
    if (mod === 4) return t('song.edit.error.duplicate')
    if (mod === 5) return t('song.edit.error.permission')
    if (mod === 6) return t('song.edit.error.forbid')
    return t('song.edit.error.save')
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || !songId) return
    clearFeedback()

    if (!requireAuth()) {
      setSaveError(t('song.edit.login'))
      return
    }
    const cleanTitle = title.trim()
    const cleanArtist = artist.trim()
    if (!cleanTitle || !cleanArtist) {
      setSaveError(t('song.edit.error.required'))
      return
    }
    const parsedLength = parseLengthInput(lengthStr)
    if (!parsedLength || !Number.isFinite(parsedLength) || parsedLength <= 0) {
      setSaveError(t('song.edit.error.length'))
      return
    }
    const parsedBpm = Number(bpmStr)
    if (!Number.isFinite(parsedBpm) || parsedBpm <= 0) {
      setSaveError(t('song.edit.error.bpm'))
      return
    }

    setSaving(true)
    try {
      const resp = await saveSongInfo({
        sid: songId,
        title: cleanTitle,
        artist: cleanArtist,
        titleOrg: titleOrg.trim() || undefined,
        artistOrg: artistOrg.trim() || undefined,
        length: Math.round(parsedLength),
        bpm: parsedBpm,
        tags: tagOptions.length ? selectedTags : undefined,
      })
      if (resp.code !== 0) {
        setSaveError(mapSaveError(resp.code))
        return
      }
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              title: cleanTitle,
              artist: cleanArtist,
              titleOrg: titleOrg.trim() || undefined,
              artistOrg: artistOrg.trim() || undefined,
              length: Math.round(parsedLength),
              bpm: parsedBpm,
              tags: selectedTags,
            }
          : prev
      )
      setSaveSuccess(t('song.edit.saved'))
      toast(t('song.edit.saved'))
    } catch (err) {
      console.error(err)
      setSaveError(t('song.edit.error.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleCoverUpload = async () => {
    if (coverUploading || !songId) return
    setCoverError('')
    setCoverSuccess('')

    if (!coverFile) {
      setCoverError(t('song.edit.cover.needFile'))
      return
    }
    if (!requireAuth()) {
      setCoverError(t('song.edit.login'))
      return
    }

    setCoverUploading(true)
    try {
      const sign = await fetchSongCoverUpload({ sid: songId })
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        const mod = Math.abs(sign.code) % 1000
        setCoverError(
          mod === 5 ? t('song.edit.error.permission') : t('song.edit.cover.error')
        )
        return
      }

      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', coverFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setCoverError(t('song.edit.cover.error'))
        return
      }

      const saveKey = decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setCoverError(t('song.edit.cover.error'))
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setCoverError(t('song.edit.cover.error'))
        return
      }

      const cleanKey = saveKey.startsWith('/') ? saveKey.slice(1) : saveKey
      setInfo((prev) => (prev ? { ...prev, cover: cleanKey } : prev))
      setCoverFile(null)
      setCoverSuccess(t('song.edit.cover.success'))
      toast(t('song.edit.cover.success'))
    } catch (err) {
      console.error(err)
      setCoverError(t('song.edit.cover.error'))
    } finally {
      setCoverUploading(false)
    }
  }

  const toggleTag = (id: number) => {
    clearFeedback()
    setSelectedTags((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <Link href={songId ? `/song/${songId}` : '/all_chart'} className="btn-ghost">
            ← {t('song.edit.back')}
          </Link>
          {songId && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
              {t('song.meta.id', { id: songId })}
            </span>
          )}
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('song.edit.title')}</h1>
            <p className="page-head-sub">{t('song.edit.desc')}</p>
          </div>
        </div>
      </section>

      {loadError ? (
        <div className="clarity-notice is-error">{loadError}</div>
      ) : loading ? (
        <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="skel-block" style={{ inlineSize: '40%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
        </div>
      ) : (
        <section className="edit-layout-2">
          <form className="surface-sheet form-stack" onSubmit={handleSave}>
            <div className="form-grid-2">
              <label className="form-field">
                <span className="form-label">{t('song.edit.field.title')}</span>
                <input
                  className="clarity-field-control"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    clearFeedback()
                    setTitle(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('song.edit.field.artist')}</span>
                <input
                  className="clarity-field-control"
                  type="text"
                  value={artist}
                  onChange={(e) => {
                    clearFeedback()
                    setArtist(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('song.edit.field.titleOrg')}</span>
                <input
                  className="clarity-field-control"
                  type="text"
                  value={titleOrg}
                  onChange={(e) => {
                    clearFeedback()
                    setTitleOrg(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('song.edit.field.artistOrg')}</span>
                <input
                  className="clarity-field-control"
                  type="text"
                  value={artistOrg}
                  onChange={(e) => {
                    clearFeedback()
                    setArtistOrg(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('song.edit.field.length')}</span>
                <input
                  className="clarity-field-control mono"
                  type="text"
                  value={lengthStr}
                  placeholder="180 / 3:00"
                  onChange={(e) => {
                    clearFeedback()
                    setLengthStr(e.target.value)
                  }}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('song.edit.field.bpm')}</span>
                <input
                  className="clarity-field-control mono"
                  type="text"
                  value={bpmStr}
                  placeholder="160"
                  onChange={(e) => {
                    clearFeedback()
                    setBpmStr(e.target.value)
                  }}
                />
              </label>
            </div>

            {tagOptions.length > 0 && (
              <div className="form-field">
                <span className="form-label">{t('song.edit.field.tags')}</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {tagOptions.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className="chip"
                      aria-pressed={selectedTags.includes(tag.id)}
                      onClick={() => toggleTag(tag.id)}
                    >
                      {tag.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {saveError && <p className="dlg-err">{saveError}</p>}
            {saveSuccess && <p className="dlg-ok">{saveSuccess}</p>}

            <div className="form-actions">
              <button type="submit" className="btn-ink" disabled={saving}>
                {saving && <span className="loading-spinner" aria-hidden="true" />}
                {saving ? t('song.edit.saving') : t('song.edit.save')}
              </button>
            </div>
          </form>

          <ClarityCoverUploader
            title={t('song.edit.cover.title')}
            currentSrc={coverUrl(info?.cover)}
            alt={info?.title ?? t('song.edit.cover.title')}
            file={coverFile}
            onFileChange={(f) => {
              setCoverError('')
              setCoverSuccess('')
              setCoverFile(f)
            }}
            onInvalidFile={(msg) => {
              setCoverSuccess('')
              setCoverError(msg)
            }}
            onUpload={handleCoverUpload}
            uploading={coverUploading}
            uploadLabel={t('song.edit.cover.upload')}
            uploadingLabel={t('song.edit.cover.uploading')}
            hint={t('song.edit.cover.hint')}
            error={coverError}
            success={coverSuccess}
          />
        </section>
      )}
    </>
  )
}

export default SongEditPage
