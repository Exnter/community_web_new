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
      const res = await fetchSkinHashList()
      return { allowed: true, rows: Array.isArray(res?.data?.list) ? res.data!.list : [] }
    },
    [hasAdminRole],
    FALLBACK,
  )

  const [rows, setRows] = useState<EditRow[]>([])
  const [selected, setSelected] = useState(-1)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    setRows(toEditRows(data.rows))
    setSelected(-1)
  }, [data])

  const refreshRows = async (): Promise<boolean> => {
    try {
      const res = await fetchSkinHashList()
      const next = Array.isArray(res?.data?.list) ? res.data!.list : []
      setRows(toEditRows(next))
      setSelected(-1)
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
      toast('Select a row first', 'error')
      return
    }
    const row = rows[selected]
    if (act === 'del' && row.id === 0) {
      setRows(rows.filter((_, i) => i !== selected))
      setSelected(-1)
      toast('Removed', 'success')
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
        </section>
      </PageShell>
    )
  }
  if (!data.allowed) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'admin.skinhash.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'admin.skinhash.sub')}</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-white btn-sm" onClick={addRow}>
              + {t('Add')}
            </button>
            <button type="button" className="btn-danger-soft" disabled={busy} onClick={() => void runAction('del')}>
              {t('Delete')}
            </button>
            <button type="button" className="btn-ink btn-sm" disabled={busy} onClick={() => void runAction('save')}>
              {t('Save')}
            </button>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="v3-table-sheet">
          <table className="v3-table">
            <thead>
              <tr>
                <th style={{ width: 90 }}>ID</th>
                <th style={{ width: 200 }}>Skin ID</th>
                <th>Hash</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr
                  key={`${row.id}-${idx}`}
                  style={selected === idx ? { background: 'rgba(15, 23, 42, 0.05)' } : undefined}
                  onClick={() => setSelected(idx)}
                >
                  <td className="mono">{row.id === 0 ? '(new)' : row.id}</td>
                  <td>
                    <input
                      className="v3-input mono"
                      style={{ blockSize: 34 }}
                      type="text"
                      value={row.skin}
                      aria-label={`Skin ID ${idx}`}
                      onChange={(e) => updateCell(idx, { skin: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="v3-input mono"
                      style={{ blockSize: 34 }}
                      type="text"
                      value={row.hash}
                      aria-label={`Hash ${idx}`}
                      onChange={(e) => updateCell(idx, { hash: e.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </PageShell>
  )
}
