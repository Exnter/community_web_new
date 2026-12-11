import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { activateAccount, confirmEmail } from '../../network/pageAccount'
import { vt } from '../../utils/v3Text'

export default function Activate() {
  const { lang } = useI18n()
  const { pathname } = useLocation()
  const m = pathname.match(/\/(activate|confirm_email)\/([^/]+)/)
  const kind = m ? m[1] : 'activate'
  const key = m ? m[2] : ''

  useEffect(() => {
    document.title = `${vt(lang, 'activate.title')} · Malody V`
  }, [lang])

  const { data: ok, loading } = useLoad<boolean>(
    async () => {
      if (!key) return false
      try {
        const res = kind === 'confirm_email' ? await confirmEmail(key) : await activateAccount(key)
        const rc = res?.code
        return rc === undefined || Number(rc) === 0
      } catch {
        return false
      }
    },
    [kind, key],
    false,
  )

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">
          {loading ? 'VERIFY' : ok ? 'OK' : 'INVALID'}
        </span>
        <h1>{vt(lang, 'activate.title')}</h1>
        <p>
          {loading
            ? vt(lang, 'activate.loading')
            : ok
              ? vt(lang, kind === 'confirm_email' ? 'activate.emailOk' : 'activate.accountOk')
              : vt(lang, 'activate.failed')}
        </p>
        {!loading && (
          <div className="v3-status-actions">
            <Link href="/accounts/login" className="btn-ink btn-sm">
              {vt(lang, 'activate.goLogin')}
            </Link>
            <Link href="/" className="btn-white btn-sm">
              {vt(lang, 'activate.goHome')}
            </Link>
          </div>
        )}
      </div>
    </PageShell>
  )
}
