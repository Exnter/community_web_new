import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { PageShell } from '../../components/PageShell'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { getSession } from '../../network/api'
import { activateInvite, fetchInviteInfo } from '../../network/pageAccount'
import { asString as s, asArray } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { vt } from '../../utils/v3Text'

type InviteData = { needInvite: boolean; list: Rec[] }
const FALLBACK: InviteData = { needInvite: false, list: [] }

export default function Invite() {
  const { lang } = useI18n()
  const { isLoggedIn, openAuth } = useAuth()
  const { toast } = useToast()

  useEffect(() => {
    document.title = `${vt(lang, 'invite.title')} · Malody V`
  }, [lang])

  const { data, loading, reload } = useLoad<InviteData>(
    async () => {
      if (!isLoggedIn) return FALLBACK
      const res = (await fetchInviteInfo()) as Rec
      const inner: Rec =
        res?.data && !Array.isArray(res.data) && typeof res.data === 'object'
          ? (res.data as Rec)
          : {}
      return {
        needInvite: Boolean(
          res.need_invite ?? res.needInvite ?? inner.need_invite ?? inner.needInvite ?? false,
        ),
        list: asArray<Rec>(
          inner.list ?? inner.items ?? inner.data ?? res.list ?? res.items ?? res.data ?? res,
        ),
      }
    },
    [isLoggedIn],
    FALLBACK,
  )

  const displayList: Rec[] = data.list

  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null)
  const [needOverride, setNeedOverride] = useState<boolean | undefined>(undefined)

  const needInvite = needOverride ?? data.needInvite

  const unusedCount = useMemo(
    () => displayList.filter((item) => !s(item.usedby)).length,
    [displayList],
  )

  const handleActivate = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setFeedback(null)

    const trimmed = code.trim()
    if (!trimmed) {
      const msg = vt(lang, 'invite.errEmpty')
      toast(msg, 'warning')
      setFeedback({ text: msg, tone: 'err' })
      return
    }

    const session = getSession()
    if (!session || session.uid === 1) {
      const msg = vt(lang, 'invite.errLogin')
      toast(msg, 'warning')
      setFeedback({ text: msg, tone: 'err' })
      openAuth('signin')
      return
    }

    setBusy(true)
    try {
      const res = await activateInvite(trimmed)
      const rc = res?.code
      if (rc !== undefined && Number(rc) !== 0) {
        const msg =
          Number(rc) === -2 ? vt(lang, 'invite.errNotFound') : vt(lang, 'invite.errUsed')
        setFeedback({ text: msg, tone: 'err' })
        toast(msg, 'error')
        return
      }
      const okMsg = vt(lang, 'invite.ok')
      setNeedOverride(false)
      setCode('')
      setFeedback({ text: okMsg, tone: 'ok' })
      toast(okMsg, 'success')
      reload()
    } catch {
      const msg = vt(lang, 'invite.errFailed')
      setFeedback({ text: msg, tone: 'err' })
      toast(msg, 'error')
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast(vt(lang, 'invite.copied'), 'success')
    } catch {
      // ignore clipboard error
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'invite.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'invite.sub')}</p>
          </div>
        </div>

        {!loading && needInvite && (
          <form className="search-row" onSubmit={handleActivate} style={{ maxInlineSize: 520 }}>
            <label className="floating-search">
              <input
                id="invite-code"
                type="text"
                className="mono"
                value={code}
                placeholder={vt(lang, 'invite.inputPlaceholder')}
                aria-label={vt(lang, 'invite.inputLabel')}
                disabled={busy}
                onChange={(e) => {
                  setFeedback(null)
                  setCode(e.target.value)
                }}
              />
            </label>
            <button type="submit" className="btn-ink" disabled={busy}>
              {busy && <span className="loading-spinner" aria-hidden="true" />}
              {busy ? vt(lang, 'invite.activating') : vt(lang, 'invite.activate')}
            </button>
          </form>
        )}

        {!loading && !needInvite && displayList.length > 0 && (
          <div className="hero-whisper-meta num">
            <span>
              <b>{displayList.length}</b> {vt(lang, 'invite.totalLabel')}
            </span>
            <span>
              <b>{unusedCount}</b> {vt(lang, 'invite.unused')}
            </span>
          </div>
        )}
      </section>

      {feedback && (
        <div
          className={`clarity-notice ${feedback.tone === 'ok' ? 'is-success' : 'is-error'}`}
          role={feedback.tone === 'ok' ? 'status' : 'alert'}
          style={{ maxInlineSize: 520 }}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="surface-sheet form-stack" aria-busy="true">
          <div className="skel-block" style={{ inlineSize: '42%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 52 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 52 }} />
        </div>
      ) : !needInvite ? (
        <section className="section-block">
          {displayList.length === 0 ? (
            <div className="empty-state">
              <p>{vt(lang, 'invite.empty')}</p>
            </div>
          ) : (
            <article className="v3-config-sheet">
              <div className="v3-config-head">
                <div className="v3-config-title-group">
                  <h2 className="v3-config-title">{vt(lang, 'invite.myCodes')}</h2>
                  <span className="pill-tag mono num">
                    {unusedCount} / {displayList.length}
                  </span>
                </div>
              </div>

              <div className="v3-config-body">
                <div className="v3-config-grid-wrap">
                  <div className="v3-config-cols is-invite is-readonly" aria-hidden="true">
                    <span>{vt(lang, 'invite.myCodes')}</span>
                    <span>{vt(lang, 'invite.colStatus')}</span>
                    <span>{vt(lang, 'invite.colInvited')}</span>
                    <span className="is-right">{vt(lang, 'invite.colDate')}</span>
                  </div>
                  <div className="v3-config-rows">
                    {displayList.map((item: Rec, i: number) => {
                      const val = s(item.code)
                      const usedBy = s(item.usedby)
                      return (
                        <div key={`${val}-${i}`} className="v3-config-row is-invite is-readonly">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                            <code className="mono" style={{ fontSize: 13.5, color: 'var(--ink-900)' }}>
                              {val}
                            </code>
                            {!usedBy && val && (
                              <button
                                type="button"
                                className="btn-white btn-sm"
                                onClick={() => void copyCode(val)}
                              >
                                {vt(lang, 'invite.copy')}
                              </button>
                            )}
                          </div>
                          <div>
                            <span className={`pill-tag${!usedBy ? ' is-ink' : ''}`}>
                              {usedBy ? vt(lang, 'invite.used') : vt(lang, 'invite.unused')}
                            </span>
                          </div>
                          <div style={{ color: usedBy ? 'var(--ink-800)' : 'var(--ink-400)' }}>
                            {usedBy || '—'}
                          </div>
                          <div className="num is-right" style={{ color: 'var(--ink-500)', whiteSpace: 'nowrap' }}>
                            {s(item.time_str ?? item.time) || '—'}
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
      ) : null}
    </PageShell>
  )
}
