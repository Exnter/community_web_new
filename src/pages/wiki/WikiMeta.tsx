import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import {
  fetchSongInfo,
  fetchChartInfo,
  saveSongInfo,
  saveChartInfo,
  promoteChart,
} from '../../network/api'
import { asArray, num } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import {
  PROMOTE_FALLBACK_KEY,
  hasUnsavedPromoteMeta,
  promoteErrorKey,
  promotePrecheckKey,
} from './promoteMessages'

const isTrue = (v: unknown): boolean =>
  v === true || v === 1 || String(v).toLowerCase() === 'true'

type TagOption = { id?: number | string; name?: string; type?: number }
type MetaState = {
  info: Record<string, any>
  tags: TagOption[]
  selected: (number | string)[]
  pm: number
}
const EMPTY_META: MetaState = { info: {}, tags: [], selected: [], pm: 12000 }

const MODE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Key' },
  { value: 3, label: 'Catch' },
  { value: 4, label: 'Pad' },
  { value: 5, label: 'Taiko' },
  { value: 6, label: 'Ring' },
  { value: 7, label: 'Slide' },
  { value: 8, label: 'Live' },
  { value: 9, label: 'Cube' },
]

export default function WikiMeta() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const { navigate } = useRouter()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const [searchParams] = useSearchParams()

  const key = searchParams.get('key') ?? ''
  const metaType = key.startsWith('chart') ? 'chart' : 'song'
  const idMatch = key.match(/^([a-z]+)_(\d+)$/i) ?? key.match(/^(\d+)$/)
  const id = idMatch ? Number(idMatch[idMatch.length - 1]) : 0
  const hasValidId = Number.isSafeInteger(id) && id > 0

  useEffect(() => {
    document.title = `${vt(lang, 'wikiMeta.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<MetaState>(
    async () => {
      if (!hasValidId) return EMPTY_META
      const resp: any =
        metaType === 'song'
          ? await fetchSongInfo({ sid: id, meta: 1 }).catch(() => ({}))
          : await fetchChartInfo({ cid: id, meta: 1 }).catch(() => ({}))
      const info: Record<string, any> = (resp ?? {}) as Record<string, any>
      const tags: TagOption[] = asArray<TagOption>(info.tagOptions ?? resp?.tagOptions)
      const selected: (number | string)[] = asArray<any>(info.tags ?? []).map((item: any) =>
        typeof item === 'object' && item !== null ? (item.id ?? item) : item,
      )
      return { info, tags, selected, pm: num(resp?.pm, 12000) }
    },
    [key, metaType, hasValidId],
    EMPTY_META,
  )

  const [form, setForm] = useState<Record<string, string>>({})
  const [currTags, setCurrTags] = useState<(number | string)[]>([])
  const [saving, setSaving] = useState(false)

  const isAss = isLoggedIn && Boolean(data.info.isAss)
  const isPub = isLoggedIn && Boolean(data.info.isPub)
  const isSelf = isLoggedIn && Boolean(data.info.isSelf)
  const canHide = isLoggedIn && Boolean(data.info.canHide)
  const chartType = num(form.type, 0)

  useEffect(() => {
    const f: Record<string, string> = {}
    Object.entries(data.info).forEach(([k, v]) => {
      f[k] = v === undefined || v === null ? '' : String(v)
    })
    f.free = String(num(data.info.free ?? data.info.freeStyle, 0))
    f.hide = isTrue(data.info.hide) ? 'True' : 'False'
    setForm(f)
  }, [data.info])

  useEffect(() => setCurrTags(data.selected), [data.selected])

  const setField = (k: string, v: string) => setForm((prev) => ({ ...prev, [k]: v }))
  const toggleTag = (tid: number | string) => {
    setCurrTags((prev) => (prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]))
  }

  const backHref = metaType === 'song' ? `/song/${id}` : `/chart/${id}`

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    const must = metaType === 'song' ? ['title', 'artist', 'length', 'bpm'] : ['version']
    for (const m of must) {
      if (!form[m]?.trim()) {
        toast(vt(lang, 'wikiMeta.fieldRequired', { field: m }), 'error')
        return
      }
    }
    setSaving(true)
    try {
      if (metaType === 'song') {
        await saveSongInfo({
          sid: id,
          title: form.title ?? '',
          artist: form.artist ?? '',
          length: num(form.length, 0),
          bpm: num(form.bpm, 0),
          titleOrg: form.titleOrg,
          artistOrg: form.artistOrg,
          tags:
            data.tags.length > 0
              ? currTags.map((x) => Number(x)).filter((n) => Number.isFinite(n))
              : undefined,
        })
      } else {
        const payload: Parameters<typeof saveChartInfo>[0] = {
          cid: id,
          version: form.version,
          length: num(form.length, 0),
          level: num(form.level, 0),
          mode: num(form.mode, 0),
          free: num(form.free, 0),
          offset: num(form.offset, 0),
          tags:
            data.tags.length > 0
              ? currTags.map((x) => Number(x)).filter((n) => Number.isFinite(n))
              : undefined,
        }
        if (canHide) {
          payload.creator = num(form.uid, 0)
          payload.hide = isTrue(form.hide)
        }
        if (isAss) payload.type = num(form.type, 0)
        await saveChartInfo(payload)
      }
      toast(vt(lang, 'talk.thread.saved'), 'success')
      navigate(backHref)
    } catch {
      toast(t('Failed to save, please try again later.'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handlePromote = async () => {
    const price = num(form.mode, 0) === 0 ? 12000 : 6000
    if (num(data.info.cid, 0) > 0) {
      const precheck = promotePrecheckKey({
        length: num(form.length, 0),
        level: num(form.level, 0),
        version: form.version ?? '',
        hasUnsavedMeta: hasUnsavedPromoteMeta(form, data.info),
      })
      if (precheck) {
        toast(t(precheck), 'error')
        return
      }
    }
    const ok = await confirm({
      title: vt(lang, 'chart.action.promoteConfirmTitle'),
      message: vt(lang, 'wikiMeta.promoteConfirmMsg', { price: price.toLocaleString() }),
      confirmLabel: t('Confirm'),
    })
    if (!ok) return
    try {
      const resp = await promoteChart({ cid: id })
      const errKey = promoteErrorKey(resp?.code)
      if (errKey) {
        toast(t(errKey, errKey === 'Not enough gold for promotion' ? { price } : undefined), 'error')
        return
      }
      toast(vt(lang, 'chart.action.promoteOk'), 'success')
    } catch {
      toast(t(PROMOTE_FALLBACK_KEY), 'error')
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback={backHref} fallbackLabel={vt(lang, 'wikiChange.backPage')} />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'wikiMeta.title')}</h1>
            {(data.info.title || data.info.version) && (
              <p className="page-head-sub">
                {String(data.info.title ?? data.info.version ?? '')}
              </p>
            )}
          </div>
          {metaType === 'chart' && isSelf && chartType !== 2 && (
            <button type="button" className="btn-white btn-sm" onClick={() => void handlePromote()}>
              {t('Promote now')}
            </button>
          )}
        </div>
      </section>

      <section className="section-block">
        <form className="v3-editor-sheet" onSubmit={handleSave}>
          {metaType === 'song' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
              <div className="v3-field">
                <label>{t('Title')}</label>
                <input className="v3-input" value={form.title ?? ''} onChange={(e) => setField('title', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Original Title')}</label>
                <input className="v3-input" value={form.titleOrg ?? ''} onChange={(e) => setField('titleOrg', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Artist')}</label>
                <input className="v3-input" value={form.artist ?? ''} onChange={(e) => setField('artist', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Original Artist')}</label>
                <input className="v3-input" value={form.artistOrg ?? ''} onChange={(e) => setField('artistOrg', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Length')} (s)</label>
                <input className="v3-input num" value={form.length ?? ''} onChange={(e) => setField('length', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('BPM')}</label>
                <input className="v3-input num" value={form.bpm ?? ''} onChange={(e) => setField('bpm', e.target.value)} />
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <div className="v3-field">
                <label>{t('Version')}</label>
                <input className="v3-input" value={form.version ?? ''} onChange={(e) => setField('version', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Creator')} (UID)</label>
                <input className="v3-input num" disabled={!canHide} value={form.uid ?? ''} onChange={(e) => setField('uid', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Chart Length')} (s)</label>
                <input className="v3-input num" value={form.length ?? ''} onChange={(e) => setField('length', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('chart.edit.field.level')}</label>
                <input className="v3-input num" value={form.level ?? ''} onChange={(e) => setField('level', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Mode')}</label>
                <select className="v3-input" value={form.mode ?? '0'} onChange={(e) => setField('mode', e.target.value)}>
                  {MODE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="v3-field">
                <label>{vt(lang, 'wikiMeta.freeStyle')}</label>
                <select className="v3-input" value={form.free ?? '0'} onChange={(e) => setField('free', e.target.value)}>
                  <option value="0">{vt(lang, 'wikiMeta.none')}</option>
                  <option value="1">{vt(lang, 'wikiMeta.rmStyle')}</option>
                </select>
              </div>
              {isAss && (
                <div className="v3-field">
                  <label>{t('Status')}</label>
                  <select className="v3-input" value={form.type ?? '0'} onChange={(e) => setField('type', e.target.value)}>
                    <option value="0">Alpha</option>
                    <option value="1">Beta</option>
                    {(isPub || chartType === 2) && (
                      <option value="2" disabled={!isPub}>
                        Stable
                      </option>
                    )}
                  </select>
                </div>
              )}
              {canHide && (
                <div className="v3-field">
                  <label>{vt(lang, 'wikiMeta.hide')}</label>
                  <select className="v3-input" value={form.hide ?? 'False'} onChange={(e) => setField('hide', e.target.value)}>
                    <option value="False">{vt(lang, 'wikiMeta.no')}</option>
                    <option value="True">{vt(lang, 'wikiMeta.yes')}</option>
                  </select>
                </div>
              )}
              <div className="v3-field">
                <label>{vt(lang, 'wikiMeta.offset')}</label>
                <input className="v3-input num" value={form.offset ?? ''} onChange={(e) => setField('offset', e.target.value)} />
              </div>
              <div className="v3-field">
                <label>{t('Checksum')}</label>
                <input className="v3-input mono" disabled value={form.checksum ?? ''} />
              </div>
            </div>
          )}

          {data.tags.length > 0 && (
            <div className="v3-field">
              <label>{vt(lang, 'wikiMeta.tags')}</label>
              <div className="v3-chip-row">
                {data.tags.map((tag, i) => {
                  const tid = tag.id ?? 0
                  return (
                    <button
                      key={`${tid}-${i}`}
                      type="button"
                      className="chip"
                      aria-pressed={currTags.includes(tid)}
                      onClick={() => toggleTag(tid)}
                    >
                      {tag.name ?? ''}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, paddingBlockStart: 6 }}>
            <button type="submit" className="btn-ink" disabled={saving || loading}>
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
      </section>
    </PageShell>
  )
}
