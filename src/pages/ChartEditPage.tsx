import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  fetchChartInfo,
  getSession,
  saveChartInfo,
  type RespChartInfo,
  type RespTagMeta,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { isAssistant, isOrgMember, isPublisher } from '../utils/auth'
import { MODE_OPTIONS } from '../utils/clarityText'

const parseChartId = (pathname: string, search: string): number | undefined => {
  const match = pathname.match(/\/chart\/(\d+)/)
  if (match) return Number(match[1])
  const cid = new URLSearchParams(search).get('cid')
  if (!cid) return undefined
  const num = Number(cid)
  return Number.isFinite(num) ? num : undefined
}

const parseLengthInput = (raw: string): number | undefined => {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.includes(':')) {
    const [mRaw, sRaw] = trimmed.split(':')
    const mins = Number(mRaw)
    const secs = Number(sRaw)
    if (!Number.isFinite(mins) || !Number.isFinite(secs)) return undefined
    return mins * 60 + secs
  }
  const num = Number(trimmed)
  return Number.isFinite(num) ? num : undefined
}

export function ChartEditPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { groups, openAuth } = useAuth()
  const { toast } = useToast()

  const chartId = useMemo(
    () => parseChartId(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const [info, setInfo] = useState<RespChartInfo | undefined>()
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [version, setVersion] = useState('')
  const [level, setLevel] = useState('')
  const [lengthStr, setLengthStr] = useState('')
  const [mode, setMode] = useState('')
  const [free, setFree] = useState('0')
  const [type, setType] = useState('')
  const [hide, setHide] = useState<'true' | 'false'>('false')
  const [offset, setOffset] = useState('0')
  const [creator, setCreator] = useState('')
  const [tagOptions, setTagOptions] = useState<RespTagMeta[]>([])
  const [selectedTags, setSelectedTags] = useState<number[]>([])

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const hasPubRole = useMemo(() => isPublisher(groups), [groups])
  const canEditType = useMemo(() => isAssistant(groups), [groups])
  const canEditHide = useMemo(() => isOrgMember(groups), [groups])
  const canEditCreator = useMemo(() => isOrgMember(groups), [groups])
  const metaLocked = useMemo(
    () => info?.type === 2 && !isOrgMember(groups),
    [groups, info?.type]
  )

  useEffect(() => {
    if (!chartId || Number.isNaN(chartId)) {
      setLoadError(t('chart.error.missingId'))
      return
    }
    let cancelled = false
    setLoading(true)
    setLoadError('')

    fetchChartInfo({ cid: chartId, meta: 1 })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLoadError(t('chart.error.load'))
          return
        }
        setInfo(resp)
        setVersion(resp.version ?? '')
        setLevel(resp.level ? String(resp.level) : '')
        setLengthStr(resp.length ? String(resp.length) : '')
        setMode(resp.mode !== undefined ? String(resp.mode) : '')
        setFree(resp.freeStyle !== undefined ? String(resp.freeStyle) : '0')
        setType(resp.type !== undefined ? String(resp.type) : '')
        setHide(resp.hide ? 'true' : 'false')
        setOffset(resp.offset !== undefined ? String(resp.offset) : '0')
        setCreator(resp.uid ? String(resp.uid) : '')
        setTagOptions(resp.tagOptions ?? [])
        setSelectedTags(resp.tags ?? [])
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setLoadError(t('chart.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [chartId, t])

  const clearFeedback = () => {
    setSaveError('')
    setSaveSuccess('')
  }

  const mapSaveError = (code: number) => {
    const mod = Math.abs(code) % 1000
    if (mod === 1) return t('chart.edit.error.required')
    if (mod === 2) return t('chart.error.missingId')
    if (mod === 5) return t('chart.edit.error.permission')
    if (mod === 6) return t('chart.edit.error.forbid')
    return t('chart.edit.error.save')
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || !chartId) return
    clearFeedback()

    const session = getSession()
    if (!session || session.uid === 1) {
      setSaveError(t('chart.edit.login'))
      openAuth('signin')
      return
    }

    const payload: Parameters<typeof saveChartInfo>[0] = { cid: chartId }

    if (!metaLocked) {
      const cleanVersion = version.trim()
      const parsedLength = parseLengthInput(lengthStr)
      const parsedLevel = Number(level)
      const parsedMode = Number(mode)
      const parsedOffset = offset.trim() === '' ? 0 : Number(offset)

      if (!cleanVersion) {
        setSaveError(t('chart.edit.error.required'))
        return
      }
      if (!parsedLength || !Number.isFinite(parsedLength) || parsedLength <= 0) {
        setSaveError(t('chart.edit.error.length'))
        return
      }
      if (!Number.isFinite(parsedLevel) || parsedLevel <= 0) {
        setSaveError(t('chart.edit.error.level'))
        return
      }
      if (mode === '' || !Number.isFinite(parsedMode)) {
        setSaveError(t('chart.edit.error.required'))
        return
      }

      payload.version = cleanVersion
      payload.length = Math.round(parsedLength)
      payload.level = Math.round(parsedLevel)
      payload.mode = parsedMode
      payload.free = Number(free)
      if (Number.isFinite(parsedOffset)) payload.offset = Math.round(parsedOffset)
      if (canEditHide) payload.hide = hide === 'true'
      if (tagOptions.length) payload.tags = selectedTags
    }

    if (canEditType && type !== '') {
      const parsedType = Number(type)
      if (Number.isFinite(parsedType)) payload.type = parsedType
    }

    if (canEditCreator && creator.trim() !== '') {
      const parsedCreator = Number(creator.trim())
      if (Number.isFinite(parsedCreator) && parsedCreator > 0) {
        payload.creator = parsedCreator
      }
    }

    setSaving(true)
    try {
      const resp = await saveChartInfo(payload)
      if (resp.code !== 0) {
        setSaveError(mapSaveError(resp.code))
        return
      }
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              version: payload.version ?? prev.version,
              length: payload.length ?? prev.length,
              level: payload.level ?? prev.level,
              mode: payload.mode ?? prev.mode,
              freeStyle: payload.free ?? prev.freeStyle,
              type: payload.type ?? prev.type,
              hide: payload.hide ?? prev.hide,
              offset: payload.offset ?? prev.offset,
              uid: payload.creator ?? prev.uid,
              tags: payload.tags ?? prev.tags,
            }
          : prev
      )
      setSaveSuccess(t('chart.edit.saved'))
      toast(t('chart.edit.saved'))
    } catch (err) {
      console.error(err)
      setSaveError(t('chart.edit.error.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <Link href={chartId ? `/chart/${chartId}` : '/all_chart'} className="btn-ghost">
            ← {t('chart.edit.back')}
          </Link>
          {chartId && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
              /chart/{chartId}/edit
            </span>
          )}
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('chart.edit.title')}</h1>
            <p className="page-head-sub">{t('chart.edit.desc')}</p>
          </div>
        </div>
      </section>

      {loadError ? (
        <div className="clarity-notice is-error">{loadError}</div>
      ) : loading ? (
        <div className="surface-sheet form-stack">
          <div className="skel-block" style={{ inlineSize: '42%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
        </div>
      ) : (
        <form className="surface-sheet form-stack" onSubmit={handleSave}>
          {metaLocked && (
            <div className="clarity-notice is-mist">{t('chart.edit.meta.locked')}</div>
          )}

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.version')}</span>
              <input
                className="dlg-input"
                type="text"
                value={version}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setVersion(e.target.value)
                }}
              />
            </label>

            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.level')}</span>
              <input
                className="dlg-input mono"
                type="text"
                placeholder="10"
                value={level}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setLevel(e.target.value)
                }}
              />
            </label>

            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.length')}</span>
              <input
                className="dlg-input mono"
                type="text"
                placeholder="210"
                value={lengthStr}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setLengthStr(e.target.value)
                }}
              />
            </label>

            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.mode')}</span>
              <select
                className="dlg-select"
                value={mode}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setMode(e.target.value)
                }}
              >
                <option value="">—</option>
                {MODE_OPTIONS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {t(m.key)}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.free')}</span>
              <select
                className="dlg-select"
                value={free}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setFree(e.target.value)
                }}
              >
                <option value="0">{t('chart.edit.free.none')}</option>
                <option value="1">{t('chart.edit.free.rm')}</option>
              </select>
            </label>

            <label className="form-field">
              <span className="form-label">{t('chart.edit.field.offset')}</span>
              <input
                className="dlg-input mono"
                type="text"
                placeholder="0"
                value={offset}
                disabled={metaLocked}
                onChange={(e) => {
                  clearFeedback()
                  setOffset(e.target.value)
                }}
              />
            </label>

            {canEditType && (
              <label className="form-field">
                <span className="form-label">{t('chart.edit.field.type')}</span>
                <select
                  className="dlg-select"
                  value={type}
                  onChange={(e) => {
                    clearFeedback()
                    setType(e.target.value)
                  }}
                >
                  <option value="0">Alpha</option>
                  <option value="1">Beta</option>
                  {hasPubRole && <option value="2">Stable</option>}
                </select>
              </label>
            )}

            {canEditHide && (
              <label className="form-field">
                <span className="form-label">{t('chart.edit.field.hide')}</span>
                <select
                  className="dlg-select"
                  value={hide}
                  disabled={metaLocked}
                  onChange={(e) => {
                    clearFeedback()
                    setHide(e.target.value as 'true' | 'false')
                  }}
                >
                  <option value="false">{t('chart.edit.hide.no')}</option>
                  <option value="true">{t('chart.edit.hide.yes')}</option>
                </select>
              </label>
            )}

            {canEditCreator && (
              <label className="form-field">
                <span className="form-label">{t('chart.edit.field.creator')}</span>
                <input
                  className="dlg-input mono"
                  type="text"
                  placeholder="12345"
                  value={creator}
                  onChange={(e) => {
                    clearFeedback()
                    setCreator(e.target.value)
                  }}
                />
              </label>
            )}

            {info?.checksum && (
              <label className="form-field">
                <span className="form-label">{t('chart.edit.field.checksum')}</span>
                <input
                  className="dlg-input mono"
                  type="text"
                  value={info.checksum}
                  disabled
                />
              </label>
            )}
          </div>

          {tagOptions.length > 0 && !metaLocked && (
            <div className="form-field">
              <span className="form-label">{t('chart.edit.field.tags')}</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {tagOptions.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    className="chip"
                    aria-pressed={selectedTags.includes(tag.id)}
                    onClick={() => {
                      clearFeedback()
                      setSelectedTags((prev) =>
                        prev.includes(tag.id)
                          ? prev.filter((x) => x !== tag.id)
                          : [...prev, tag.id]
                      )
                    }}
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
              {saving ? t('chart.edit.saving') : t('chart.edit.save')}
            </button>
          </div>
        </form>
      )}
    </>
  )
}

export default ChartEditPage
