import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import { fetchSkinHashList, saveSkinHash, type SkinHashRow } from '../../network/api'
import { isAdmin } from '../../utils/auth'
import { vt } from '../../utils/v3Text'
import { useSingleSheetSelection } from '../../hooks/useSingleSheetSelection'

type Access = { allowed: boolean; rows: SkinHashRow[] }
const FALLBACK: Access = { allowed: false, rows: [] }
type EditRow = { id: number; skin: string; hash: string }

const toEditRows = (rows: SkinHashRow[]): EditRow[] =>
  rows.map((r) => ({ id: r.id, skin: String(r.skin), hash: r.hash }))

export default function SkinHash() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { toast } = useToast()
  const hasAdminRole = isLoggedIn && isAdmin(groups)

  useEffect(() => {
    if (hasAdminRole) {
      document.title = `${vt(lang, 'admin.skinhash.title')} · Malody V`
    }
  }, [lang, hasAdminRole])

  const { data, loading } = useLoad<Access>(
    async () => {
      if (!hasAdminRole) return FALLBACK
      try {
        const res = await fetchSkinHashList()
        return { allowed: true, rows: Array.isArray(res?.data?.list) ? res.data!.list : [] }
      } catch {
        return FALLBACK
      }
    },
    [hasAdminRole],
    FALLBACK,
  )

  const [rows, setRows] = useState<EditRow[]>([])
  const { getSelectedIndex, selectRow, clearSelection } = useSingleSheetSelection<'skinhash'>()
  const selected = getSelectedIndex('skinhash')
  const setSelected = (idx: number) => selectRow('skinhash', idx)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    setRows(toEditRows(data.rows))
    clearSelection()
  }, [data, clearSelection])

  const refreshRows = async (): Promise<boolean> => {
    try {
      const res = await fetchSkinHashList()
      const next = Array.isArray(res?.data?.list) ? res.data!.list : []
      setRows(toEditRows(next))
      clearSelection()
      return true
    } catch {
      return false
    }
  }

  const updateCell = (idx: number, patch: Partial<EditRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }

  const addRow = () => {
    if (inFlight.current) return
    const next = [...rows, { id: 0, skin: '', hash: '' }]
    setRows(next)
    setSelected(next.length - 1)
  }

  const runAction = async (act: 'del' | 'save') => {
    if (inFlight.current) return
    if (selected < 0 || selected >= rows.length) {
      toast(lang.startsWith('zh') ? '请先选中一行' : 'Select a row first', 'warning')
      return
    }
    const row = rows[selected]
    if (act === 'del' && row.id === 0) {
      setRows(rows.filter((_, i) => i !== selected))
      setSelected(-1)
      toast(lang.startsWith('zh') ? '已移除未保存行' : 'Removed', 'success')
      return
    }
    inFlight.current = true
    setBusy(true)
    try {
      const raw: unknown = await saveSkinHash({
        act,
        id: row.id,
        skin: row.skin,
        hash: row.hash,
      })
      const res = raw as { code?: number } | null
      if (typeof raw === 'string' || (res?.code ?? 0) < 0) {
        toast('Please try again later', 'error')
        return
      }
      toast('Saved', 'success')
      await refreshRows()
    } catch {
      toast('Please try again later', 'error')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  if (!hasAdminRole) return <Error404 />

  if (loading) {
    return (
      <PageShell>
        <section className="page-head">
          <h1>{vt(lang, 'admin.skinhash.title')}</h1>
          <p className="page-head-sub">{vt(lang, 'admin.skinhash.sub')}</p>
        </section>
        <div className="surface-sheet form-stack" aria-busy="true">
          <div className="skel-block" style={{ inlineSize: '32%', blockSize: 18 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44 }} />
        </div>
      </PageShell>
    )
  }
  if (!data.allowed) return <Error404 />

  const hasSelection = selected >= 0 && selected < rows.length

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'admin.skinhash.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'admin.skinhash.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        <article className="v3-config-sheet">
          <div className="v3-config-head">
            <div className="v3-config-title-group">
              <h2 className="v3-config-title">skinhash</h2>
              <span className="pill-tag mono num">{rows.length}</span>
              <span className="v3-config-hint">
                {lang.startsWith('zh')
                  ? '客户端皮肤完整性校验列表（Skin ID → SHA-256 Hash）'
                  : 'Client skin integrity verification entries (Skin ID → SHA-256 Hash)'}
              </span>
            </div>
            <div className="v3-config-actions">
              <button type="button" className="btn-white btn-sm" onClick={addRow}>
                + {t('Add')}
              </button>
              <button
                type="button"
                className="btn-danger-soft"
                disabled={busy || !hasSelection}
                onClick={() => void runAction('del')}
              >
                {t('Delete')}
              </button>
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={busy || !hasSelection}
                onClick={() => void runAction('save')}
              >
                {t('Save')}
              </button>
            </div>
          </div>

          <div className="v3-config-body">
            <div className="v3-config-grid-wrap">
              <div className="v3-config-cols is-skinhash" aria-hidden="true">
                <span>ID</span>
                <span>Skin ID</span>
                <span>Hash</span>
              </div>
              <div className="v3-config-rows">
                {rows.length === 0 ? (
                  <div className="v3-config-empty">
                    {lang.startsWith('zh') ? '暂无皮肤校验记录' : 'No skin hash entries'}
                  </div>
                ) : (
                  rows.map((row, idx) => (
                    <div
                      key={`${row.id}-${idx}`}
                      className={`v3-config-row is-skinhash${selected === idx ? ' is-selected' : ''}`}
                      onClick={() => setSelected(idx)}
                    >
                      <span className="v3-config-id">
                        {row.id === 0 ? '(new)' : row.id}
                      </span>
                      <input
                        className="v3-config-input mono"
                        type="text"
                        value={row.skin}
                        aria-label={`Skin ID ${idx}`}
                        onFocus={() => setSelected(idx)}
                        onChange={(e) => updateCell(idx, { skin: e.target.value })}
                      />
                      <input
                        className="v3-config-input mono"
                        type="text"
                        value={row.hash}
                        aria-label={`Hash ${idx}`}
                        onFocus={() => setSelected(idx)}
                        onChange={(e) => updateCell(idx, { hash: e.target.value })}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </article>
      </section>
    </PageShell>
  )
}
