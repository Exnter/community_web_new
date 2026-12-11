import { useEffect, useState, type FormEvent } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import { isAssistant, isPublisher } from '../../utils/auth'
import { fetchPublisher, operatePublisher } from '../../network/pageAccount'
import { avatarUidUrl } from '../../utils/formatters'
import { asString as s, asArray, num } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type PubData = { assistants: Rec[]; activities: Rec[] }
const FALLBACK: PubData = { assistants: [], activities: [] }

export default function Publish() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const canAccess = isLoggedIn && (isPublisher(groups) || isAssistant(groups))
  const canManage = isLoggedIn && isPublisher(groups)

  useEffect(() => {
    document.title = `${vt(lang, 'publish.title')} · Malody V`
  }, [lang])

  const { data, loading, reload } = useLoad<PubData>(
    async () => {
      if (!canAccess) return FALLBACK
      const res = (await fetchPublisher()) as Rec
      const inner: Rec =
        res?.data && !Array.isArray(res.data) && typeof res.data === 'object'
          ? (res.data as Rec)
          : {}
      const assistants = asArray<Rec>(
        inner.data ??
          inner.assistants ??
          inner.list ??
          (Array.isArray(res.data) ? res.data : res.list ?? res),
      )
      const activities = asArray<Rec>(inner.list ?? inner.activities ?? inner.records ?? res.list ?? [])
      return { assistants, activities }
    },
    [canAccess],
    FALLBACK,
  )

  const [adding, setAdding] = useState(false)
  const [newUid, setNewUid] = useState('')
  const [busy, setBusy] = useState(false)

  const addUser = async (e: FormEvent) => {
    e.preventDefault()
    const uid = newUid.trim()
    if (!canManage || !uid || busy) return
    setBusy(true)
    try {
      await operatePublisher({ uid, type: 'add' })
      setAdding(false)
      setNewUid('')
      toast('OK', 'success')
      reload()
    } catch {
      toast('Permission denied', 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeUser = async (uid: string, name: string) => {
    if (!canManage) return
    const ok = await confirm({
      title: 'Remove Assistant',
      message: `Remove ${name || `UID ${uid}`} from assistants?`,
      confirmLabel: t('Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await operatePublisher({ uid, type: 'del' })
      toast('Removed', 'success')
      reload()
    } catch {
      toast('Delete failed', 'error')
    }
  }

  if (!canAccess) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'publish.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'publish.sub')}</p>
          </div>
          {canManage && !adding && (
            <button type="button" className="btn-ink btn-sm" onClick={() => setAdding(true)}>
              + {t('Add')}
            </button>
          )}
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {adding && (
          <form className="v3-composer-sheet" style={{ marginBlockEnd: 0 }} onSubmit={addUser}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                className="v3-input"
                style={{ maxInlineSize: 260 }}
                type="text"
                value={newUid}
                placeholder="UID"
                onChange={(e) => setNewUid(e.target.value)}
              />
              <button type="submit" className="btn-ink" disabled={busy || !newUid.trim()}>
                {t('Confirm')}
              </button>
              <button
                type="button"
                className="btn-white"
                onClick={() => {
                  setAdding(false)
                  setNewUid('')
                }}
              >
                {t('Cancel')}
              </button>
            </div>
          </form>
        )}

        <div>
          <h2 className="section-title" style={{ marginBlockEnd: 12 }}>
            Assistants
          </h2>
          {loading ? (
            <div className="v3-list-sheet" aria-busy="true">
              <div className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: '40%', blockSize: 16 }} />
              </div>
            </div>
          ) : data.assistants.length === 0 ? (
            <div className="empty-state">
              <p>{vt(lang, 'publish.empty')}</p>
            </div>
          ) : (
            <div className="v3-list-sheet">
              {data.assistants.map((item: Rec, i: number) => {
                const a: Rec = (item.assistant ?? item) as Rec
                const uid = s(a.id ?? item.uid ?? item.user_id)
                const uidNum = num(uid, 0)
                const name = s(a.username) || `UID ${uid}`
                return (
                  <div className="v3-row-card" key={`${uid}-${i}`}>
                    <AvatarImage
                      src={avatarUidUrl(uidNum)}
                      seed={uidNum || name}
                      alt={name}
                      width={36}
                      height={36}
                      className="avatar-img"
                    />
                    <div className="v3-row-main">
                      <div className="v3-row-title">
                        <Link
                          href={`/accounts/user/${uid}`}
                          style={{ color: 'var(--ink-900)', textDecoration: 'none' }}
                        >
                          <strong>{name}</strong>
                        </Link>
                      </div>
                      <div className="v3-row-sub num">
                        {s(item.last_time_str ?? item.last_time) || '—'}
                      </div>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        className="btn-white btn-sm"
                        onClick={() => void removeUser(uid, name)}
                      >
                        {t('Delete')}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {data.activities.length > 0 && (
          <div>
            <h2 className="section-title" style={{ marginBlockEnd: 12 }}>
              Activities
            </h2>
            <div className="v3-list-sheet">
              {data.activities.map((item: Rec, i: number) => {
                const u: Rec = (item.user_beta ?? item.user ?? item) as Rec
                const c: Rec = (item.chart ?? {}) as Rec
                const song: Rec = (c.song ?? {}) as Rec
                const cid = s(c.id ?? item.chart_id)
                const uidNum = num(u.id ?? item.user_id, 0)
                return (
                  <div className="v3-row-card" key={`${cid}-${i}`}>
                    <div className="v3-row-main">
                      <div className="v3-row-title">
                        <Link
                          href={`/accounts/user/${uidNum}`}
                          style={{ color: 'var(--ink-900)', textDecoration: 'none' }}
                        >
                          <strong>{s(u.username)}</strong>
                        </Link>
                        <span className="pill-tag">Beta</span>
                        <Link
                          href={`/chart/${cid}`}
                          style={{ color: 'var(--ink-800)', textDecoration: 'none' }}
                        >
                          {s(song.title)} {c.version ? `- ${s(c.version)}` : ''}
                        </Link>
                      </div>
                    </div>
                    <span className="v3-row-sub num">{s(item.time_now ?? item.time_str)}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>
    </PageShell>
  )
}
