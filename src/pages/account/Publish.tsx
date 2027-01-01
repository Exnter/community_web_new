import { useEffect, useState, type FormEvent } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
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
import { handleInteractiveRowClick } from '../../utils/rowClick'
import AvatarImage from '../../components/AvatarImage'

type PubData = { assistants: Rec[]; activities: Rec[] }
const FALLBACK: PubData = { assistants: [], activities: [] }

export default function Publish() {
  const { lang, t } = useI18n()
  const { navigate } = useRouter()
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
      try {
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
      } catch {
        return FALLBACK
      }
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
      toast(vt(lang, 'common.saved'), 'success')
      reload()
    } catch {
      toast(vt(lang, 'common.permissionDenied'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeUser = async (uid: string, name: string) => {
    if (!canManage) return
    const ok = await confirm({
      title: vt(lang, 'publish.removeTitle'),
      message: vt(lang, 'publish.removeMsg', { name: name || `UID ${uid}` }),
      confirmLabel: t('Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await operatePublisher({ uid, type: 'del' })
      toast(vt(lang, 'common.removed'), 'success')
      reload()
    } catch {
      toast(vt(lang, 'common.deleteFailed'), 'error')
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
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <article className="v3-config-sheet">
          <div className="v3-config-head">
            <div className="v3-config-title-group">
              <h2 className="v3-config-title">
                {vt(lang, 'publish.assistants')}
              </h2>
              <span className="pill-tag mono num">{data.assistants.length}</span>
            </div>
            {canManage && !adding && (
              <div className="v3-config-actions">
                <button type="button" className="btn-ink btn-sm" onClick={() => setAdding(true)}>
                  + {t('Add')}
                </button>
              </div>
            )}
          </div>

          {adding && (
            <form className="v3-config-inline-bar" onSubmit={addUser}>
              <input
                className="v3-config-input mono v3-pub-add-input"
                type="text"
                inputMode="numeric"
                value={newUid}
                placeholder="UID"
                onChange={(e) => setNewUid(e.target.value)}
              />
              <button type="submit" className="btn-ink btn-sm" disabled={busy || !newUid.trim()}>
                {t('Confirm')}
              </button>
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => {
                  setAdding(false)
                  setNewUid('')
                }}
              >
                {t('Cancel')}
              </button>
            </form>
          )}

          <div className="v3-config-body">
            {loading ? (
              <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 10 }} aria-busy="true">
                <div className="skel-block" style={{ inlineSize: '42%', blockSize: 16 }} />
                <div className="skel-block" style={{ inlineSize: '100%', blockSize: 38 }} />
              </div>
            ) : (
              <div className="v3-config-grid-wrap">
                <div className="v3-config-cols is-pub-assist is-readonly" aria-hidden="true">
                  <span>{vt(lang, 'publish.col.member')}</span>
                  <span>{vt(lang, 'publish.col.lastActive')}</span>
                  <span className="is-right">{vt(lang, 'publish.col.action')}</span>
                </div>
                <div className="v3-config-rows">
                  {data.assistants.length === 0 ? (
                    <div className="v3-config-empty">{vt(lang, 'publish.empty')}</div>
                  ) : (
                    data.assistants.map((item: Rec, i: number) => {
                      const a: Rec = (item.assistant ?? item) as Rec
                      const uid = s(a.id ?? item.uid ?? item.user_id)
                      const uidNum = num(uid, 0)
                      const name = s(a.username) || `UID ${uid}`
                      return (
                        <div
                          className={`v3-config-row is-pub-assist is-readonly${uidNum > 0 ? ' is-row-link' : ''}`}
                          key={`${uid}-${i}`}
                          onClick={(ev) => {
                            if (uidNum > 0) handleInteractiveRowClick(ev, `/accounts/user/${uidNum}`, navigate)
                          }}
                        >
                          <div data-col="member" style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                            <AvatarImage
                              src={avatarUidUrl(uidNum)}
                              seed={uidNum || name}
                              ringUid={uidNum}
                              showRing
                              alt={name}
                              width={34}
                              height={34}
                              className="avatar-img"
                            />
                            <Link
                              href={`/accounts/user/${uid}`}
                              style={{
                                color: 'var(--ink-900)',
                                fontWeight: 600,
                                textDecoration: 'none',
                                minInlineSize: 0,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {name}
                            </Link>
                          </div>
                          <div data-col="time" className="num" style={{ fontSize: 13, color: 'var(--ink-500)' }}>
                            {s(item.last_time_str ?? item.last_time) || '—'}
                          </div>
                          <div data-col="action" className="is-right">
                            {canManage && (
                              <button
                                type="button"
                                className="btn-danger-soft"
                                data-stop-row-click="true"
                                onClick={() => void removeUser(uid, name)}
                              >
                                {t('Delete')}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </article>

        {data.activities.length > 0 && (
          <article className="v3-config-sheet">
            <div className="v3-config-head">
              <div className="v3-config-title-group">
                <h2 className="v3-config-title">
                  {vt(lang, 'publish.activities')}
                </h2>
                <span className="pill-tag mono num">{data.activities.length}</span>
              </div>
            </div>

            <div className="v3-config-body">
              <div className="v3-config-grid-wrap">
                <div className="v3-config-cols is-pub-act is-readonly" aria-hidden="true">
                  <span>{vt(lang, 'publish.col.reviewer')}</span>
                  <span>{vt(lang, 'publish.col.chartStatus')}</span>
                  <span className="is-right">{vt(lang, 'publish.col.time')}</span>
                </div>
                <div className="v3-config-rows">
                  {data.activities.map((item: Rec, i: number) => {
                    const u: Rec = (item.user_beta ?? item.user ?? item) as Rec
                    const c: Rec = (item.chart ?? {}) as Rec
                    const song: Rec = (c.song ?? {}) as Rec
                    const cid = s(c.id ?? item.chart_id)
                    const uidNum = num(u.id ?? item.user_id, 0)
                    const chartTitle = s(song.title ?? item.title) || (cid ? `c${cid}` : '—')
                    const badgeLabel = s(item.status) || 'Beta'
                    const cidNum = num(cid, 0)
                    return (
                      <div
                        className={`v3-config-row is-pub-act is-readonly${cidNum > 0 ? ' is-row-link' : ''}`}
                        key={`${cid}-${i}`}
                        onClick={(ev) => {
                          if (cidNum > 0) handleInteractiveRowClick(ev, `/chart/${cidNum}`, navigate)
                        }}
                      >
                        <div data-col="reviewer">
                          {uidNum > 0 ? (
                            <Link
                              href={`/accounts/user/${uidNum}`}
                              style={{ color: 'var(--ink-900)', fontWeight: 600, textDecoration: 'none' }}
                            >
                              {s(u.username) || `UID ${uidNum}`}
                            </Link>
                          ) : (
                            <strong style={{ color: 'var(--ink-900)' }}>{s(u.username) || '—'}</strong>
                          )}
                        </div>
                        <div data-col="chart" style={{ display: 'flex', alignItems: 'center', gap: 8, minInlineSize: 0, flexWrap: 'wrap' }}>
                          <span className={`pill-tag${badgeLabel === 'Stable' ? ' is-ink' : ''}`}>
                            {badgeLabel}
                          </span>
                          <Link
                            href={`/chart/${cid}`}
                            style={{ color: 'var(--ink-800)', textDecoration: 'none' }}
                          >
                            {chartTitle}
                            {c.version ? ` - ${s(c.version)}` : ''}
                          </Link>
                        </div>
                        <div data-col="time" className="num is-right" style={{ fontSize: 12.5, color: 'var(--ink-500)', whiteSpace: 'nowrap' }}>
                          {s(item.time_now ?? item.time_str) || '—'}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </article>
        )}
      </section>
    </PageShell>
  )
}
