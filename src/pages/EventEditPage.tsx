import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  createEvent,
  fetchEventCharts,
  fetchEventCoverUpload,
  fetchStoreEvents,
  fetchWikiTemplate,
  finishImageUpload,
  getSession,
  type RespStoreEventItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { isOrgMember } from '../utils/auth'
import { coverUrl, modeLabel } from '../utils/formatters'

type ChartPreviewData = {
  id: number
  title?: string
  artist?: string
  version?: string
  cover?: string
  mode?: number
}

type ChartPreviewEntry = {
  status: 'loading' | 'ready' | 'error'
  data?: ChartPreviewData
  message?: string
}

const parseEventId = (search: string): number | undefined => {
  const params = new URLSearchParams(search)
  const raw = params.get('eid') ?? params.get('id')
  if (!raw) return undefined
  const num = Number(raw)
  return Number.isFinite(num) ? num : undefined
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

export function EventEditPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { isLoggedIn, groups, openAuth } = useAuth()
  const { toast } = useToast()

  const eventId = useMemo(() => parseEventId(location.search), [location.search])
  const canManage = useMemo(() => isOrgMember(groups), [groups])

  const [name, setName] = useState('')
  const [type, setType] = useState('0')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [cover, setCover] = useState('')
  const [wiki, setWiki] = useState('')

  const [chartIds, setChartIds] = useState<number[]>([])
  const [chartInput, setChartInput] = useState('')
  const [chartInputError, setChartInputError] = useState('')
  const [chartPreviews, setChartPreviews] = useState<Record<number, ChartPreviewEntry>>({})

  const [createdId, setCreatedId] = useState<number | undefined>()
  const effectiveEventId = eventId ?? createdId

  const [loadingInfo, setLoadingInfo] = useState(false)
  const [infoError, setInfoError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverUploading, setCoverUploading] = useState(false)
  const [coverError, setCoverError] = useState('')
  const [coverSuccess, setCoverSuccess] = useState('')

  useEffect(() => {
    if (!eventId) return
    let cancelled = false
    setLoadingInfo(true)
    setInfoError('')

    const loadExisting = async () => {
      try {
        let from: number | undefined = 0
        let found: RespStoreEventItem | undefined
        for (let attempt = 0; attempt < 10 && !found; attempt++) {
          const resp = await fetchStoreEvents({ active: 0, from })
          if (cancelled) return
          if (resp.code !== 0 || !resp.data) break
          found = resp.data.find((item) => item.eid === eventId)
          if (found || !resp.hasMore || resp.next === undefined) break
          from = resp.next
        }
        if (cancelled) return
        if (found) {
          setName(found.name ?? '')
          setType(found.type !== undefined ? String(found.type) : '0')
          setStart(typeof found.start === 'string' ? found.start.replace(/\./g, '-') : '')
          setEnd(typeof found.end === 'string' ? found.end.replace(/\./g, '-') : '')
          setCover(found.cover ?? '')
          setWiki(found.wiki ? String(found.wiki) : '')
        } else {
          setInfoError(t('events.detail.error.notFound'))
        }
      } catch (err) {
        console.error(err)
        if (!cancelled) setInfoError(t('events.error.network'))
      } finally {
        if (!cancelled) setLoadingInfo(false)
      }
    }

    loadExisting()

    fetchEventCharts({ eid: eventId })
      .then((resp) => {
        if (cancelled || resp.code !== 0 || !resp.data) return
        const ids: number[] = []
        const previews: Record<number, ChartPreviewEntry> = {}
        resp.data.forEach((c) => {
          ids.push(c.cid)
          previews[c.cid] = {
            status: 'ready',
            data: {
              id: c.cid,
              title: c.title,
              artist: c.artist,
              version: c.version,
              cover: c.cover,
              mode: c.mode,
            },
          }
        })
        setChartIds(ids)
        setChartPreviews(previews)
      })
      .catch((err) => console.error(err))

    return () => {
      cancelled = true
    }
  }, [eventId, t])

  const addChartId = async () => {
    setChartInputError('')
    const id = Number(chartInput.trim())
    if (!Number.isFinite(id) || id <= 0) {
      setChartInputError(t('events.edit.chart.invalid'))
      return
    }
    if (chartIds.includes(id)) {
      setChartInputError(t('events.edit.chart.duplicate'))
      return
    }

    setChartIds((prev) => [...prev, id])
    setChartInput('')
    setChartPreviews((prev) => ({ ...prev, [id]: { status: 'loading' } }))

    try {
      const resp = await fetchWikiTemplate({ name: '_chart', id })
      const payload = resp.data as Partial<ChartPreviewData> | undefined
      if (resp.code === 0 && payload?.id) {
        setChartPreviews((prev) => ({
          ...prev,
          [id]: { status: 'ready', data: payload as ChartPreviewData },
        }))
      } else {
        setChartPreviews((prev) => ({
          ...prev,
          [id]: { status: 'error', message: resp.message ?? t('events.edit.chart.notFound') },
        }))
      }
    } catch {
      setChartPreviews((prev) => ({
        ...prev,
        [id]: { status: 'error', message: t('events.edit.chart.notFound') },
      }))
    }
  }

  const removeChartId = (id: number) => {
    setChartIds((prev) => prev.filter((item) => item !== id))
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaveError('')
    setSaveSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setSaveError(t('events.edit.login'))
      openAuth('signin')
      return
    }
    if (!canManage) {
      setSaveError(t('events.edit.error.permission'))
      return
    }

    const cleanName = name.trim()
    const cleanStart = start.trim().replace(/\./g, '-')
    const cleanEnd = end.trim().replace(/\./g, '-')
    const typeVal = Number(type)
    const wikiVal = wiki.trim() === '' ? 0 : Number(wiki.trim())

    if (!cleanName || !cleanStart || !cleanEnd || !chartIds.length || !Number.isFinite(typeVal)) {
      setSaveError(t('events.edit.error.required'))
      return
    }
    if (typeVal < 0 || typeVal > 4) {
      setSaveError(t('events.edit.error.type'))
      return
    }
    if (!Number.isFinite(wikiVal)) {
      setSaveError(t('events.edit.error.wiki'))
      return
    }

    setSaving(true)
    try {
      const resp = await createEvent({
        eid: effectiveEventId,
        name: cleanName,
        type: typeVal,
        start: cleanStart,
        end: cleanEnd,
        cids: JSON.stringify(chartIds),
        cover: cover.trim() || undefined,
        wiki: wikiVal,
      })

      // Non-standard API: resp.code > 0 is SUCCESS and returns the event ID
      if (resp.code <= 0) {
        if (resp.code === -3) setSaveError(t('events.edit.error.permission'))
        else if (resp.code === -4) setSaveError(t('events.edit.error.limit'))
        else if (resp.code === -1) setSaveError(t('events.edit.error.required'))
        else setSaveError(t('events.edit.error.save'))
        return
      }

      if (!eventId) {
        setCreatedId(resp.code)
        const msg = t('events.edit.created', { id: resp.code })
        setSaveSuccess(msg)
        toast(msg, 'success')
      } else {
        setSaveSuccess(t('events.edit.saved'))
        toast(t('events.edit.saved'), 'success')
      }
    } catch (err) {
      console.error(err)
      setSaveError(t('events.edit.error.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleCoverUpload = async () => {
    if (coverUploading) return
    setCoverError('')
    setCoverSuccess('')

    if (!effectiveEventId) {
      setCoverError(t('events.edit.cover.needId'))
      return
    }
    if (!coverFile) {
      setCoverError(t('events.edit.cover.needFile'))
      return
    }
    const session = getSession()
    if (!session || session.uid === 1) {
      setCoverError(t('events.edit.login'))
      openAuth('signin')
      return
    }
    if (!canManage) {
      setCoverError(t('events.edit.error.permission'))
      return
    }

    setCoverUploading(true)
    try {
      const sign = await fetchEventCoverUpload({ eid: effectiveEventId, type: 1 })
      if (sign.code !== 0 || !sign.url || !sign.meta) {
        const mod = Math.abs(sign.code) % 1000
        setCoverError(
          mod === 3 ? t('events.edit.error.permission') : t('events.edit.cover.error')
        )
        return
      }
      const formData = new FormData()
      Object.entries(sign.meta).forEach(([k, v]) => formData.append(k, v))
      formData.append('file', coverFile)

      const upRes = await fetch(sign.url, { method: 'POST', body: formData })
      if (!upRes.ok) {
        setCoverError(t('events.edit.cover.error'))
        return
      }

      const saveKey = decodeSaveKey(sign.meta.policy)
      if (!saveKey) {
        setCoverError(t('events.edit.cover.error'))
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (fin.code !== 0) {
        setCoverError(t('events.edit.cover.error'))
        return
      }

      const cleanKey = saveKey.startsWith('/') ? saveKey.slice(1) : saveKey
      setCover(cleanKey)
      setCoverFile(null)
      setCoverSuccess(t('events.edit.cover.success'))
      toast(t('events.edit.cover.success'), 'success')
    } catch (err) {
      console.error(err)
      setCoverError(t('events.edit.cover.error'))
    } finally {
      setCoverUploading(false)
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <Link
            href={eventId ? `/score/event?eid=${eventId}` : '/score/event'}
            className="btn-ghost"
          >
            ← {t('events.edit.back')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{eventId ? t('events.edit.title') : t('events.create.title')}</h1>
            <p className="page-head-sub">
              {!isLoggedIn
                ? t('events.edit.login')
                : canManage
                  ? t('events.edit.hint')
                  : t('events.edit.error.permission')}
            </p>
          </div>
        </div>
      </section>

      {infoError && <div className="clarity-notice is-error">{infoError}</div>}

      {loadingInfo ? (
        <div className="surface-sheet form-stack">
          <div className="skel-block" style={{ inlineSize: '40%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 42 }} />
        </div>
      ) : (
        <section className="edit-layout-2">
          <form className="surface-sheet form-stack" onSubmit={handleSave}>
            <div className="form-grid-2">
              <label className="form-field">
                <span className="form-label">{t('events.edit.field.name')}</span>
                <input
                  className="dlg-input"
                  type="text"
                  value={name}
                  disabled={!canManage}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('events.edit.field.type')}</span>
                <select
                  className="dlg-select"
                  value={type}
                  disabled={!canManage}
                  onChange={(e) => setType(e.target.value)}
                >
                  <option value="0">{t('events.type.default')}</option>
                  <option value="1">{t('events.type.section')}</option>
                  <option value="2">{t('events.type.newDefault')}</option>
                  <option value="3">{t('events.type.newSection')}</option>
                  <option value="4">{t('events.type.combo')}</option>
                </select>
              </label>

              <label className="form-field">
                <span className="form-label">{t('events.edit.field.start')}</span>
                <input
                  className="dlg-input"
                  type="date"
                  value={start}
                  disabled={!canManage}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('events.edit.field.end')}</span>
                <input
                  className="dlg-input"
                  type="date"
                  value={end}
                  disabled={!canManage}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('events.edit.field.wiki')}</span>
                <input
                  className="dlg-input mono"
                  type="text"
                  value={wiki}
                  placeholder="0"
                  disabled={!canManage}
                  onChange={(e) => setWiki(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span className="form-label">{t('events.edit.field.cover')}</span>
                <input
                  className="dlg-input mono"
                  type="text"
                  value={cover}
                  disabled={!canManage}
                  onChange={(e) => setCover(e.target.value)}
                />
              </label>
            </div>

            {/* Chart Pool Builder */}
            <div className="form-field">
              <span className="form-label">{t('events.edit.field.cids')}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="dlg-input mono"
                  type="text"
                  value={chartInput}
                  placeholder={t('events.edit.chart.placeholder')}
                  disabled={!canManage}
                  onChange={(e) => setChartInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addChartId()
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-white"
                  disabled={!canManage}
                  onClick={addChartId}
                >
                  {t('events.edit.chart.add')}
                </button>
              </div>
              {chartInputError && <p className="dlg-err">{chartInputError}</p>}

              {chartIds.length > 0 && (
                <div className="topic-stack" style={{ marginBlockStart: 8 }}>
                  {chartIds.map((cid) => {
                    const entry = chartPreviews[cid]
                    return (
                      <div key={cid} className="topic-card" style={{ padding: '10px 14px', background: 'var(--canvas)', boxShadow: 'none' }}>
                        {entry?.status === 'ready' && entry.data ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minInlineSize: 0 }}>
                            <img
                              src={coverUrl(entry.data.cover)}
                              alt={entry.data.title ?? ''}
                              style={{ inlineSize: 48, blockSize: 48, borderRadius: 10, objectFit: 'cover', flex: 'none' }}
                              referrerPolicy="no-referrer"
                            />
                            <div style={{ minInlineSize: 0 }}>
                              <strong style={{ display: 'block', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {entry.data.title || `#${cid}`}
                              </strong>
                              <span style={{ fontSize: 12, color: 'var(--ink-500)' }}>
                                {entry.data.artist} · {modeLabel(entry.data.mode)} · {entry.data.version}
                              </span>
                            </div>
                          </div>
                        ) : entry?.status === 'loading' ? (
                          <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-400)' }}>
                            #{cid} …
                          </span>
                        ) : (
                          <span className="mono" style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>
                            #{cid} · {entry?.message ?? t('events.edit.chart.notFound')}
                          </span>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => removeChartId(cid)}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {saveError && <p className="dlg-err">{saveError}</p>}
            {saveSuccess && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <p className="dlg-ok">{saveSuccess}</p>
                {createdId && (
                  <Link href={`/score/event?eid=${createdId}`} className="btn-ghost">
                    → /score/event?eid={createdId}
                  </Link>
                )}
              </div>
            )}

            <div className="form-actions">
              <button type="submit" className="btn-ink" disabled={!canManage || saving}>
                {saving ? t('events.edit.saving') : t('events.edit.save')}
              </button>
            </div>
          </form>

          <div className="surface-sheet form-stack">
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 17 }}>
              {t('events.edit.cover.upload')}
            </h2>
            <div className="cover-upload-preview">
              <img
                src={coverUrl(cover || undefined)}
                alt={name || 'Event Cover'}
                referrerPolicy="no-referrer"
              />
            </div>
            <input
              type="file"
              accept="image/png,image/jpeg"
              className="file-drop-input"
              disabled={!canManage}
              onChange={(e) => {
                setCoverError('')
                setCoverSuccess('')
                setCoverFile(e.target.files?.[0] ?? null)
              }}
            />
            {coverError && <p className="dlg-err">{coverError}</p>}
            {coverSuccess && <p className="dlg-ok">{coverSuccess}</p>}
            <div className="form-actions">
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={!canManage || coverUploading}
                onClick={handleCoverUpload}
              >
                {coverUploading
                  ? t('events.edit.cover.uploading')
                  : t('events.edit.cover.upload')}
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  )
}

export default EventEditPage
