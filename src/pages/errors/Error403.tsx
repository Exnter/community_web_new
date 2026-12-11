import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { vt } from '../../utils/v3Text'

export default function Error403() {
  const { lang } = useI18n()

  useEffect(() => {
    document.title = `403 · Malody V`
  }, [])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">403</span>
        <h1>{vt(lang, 'error.403.title')}</h1>
        <p>{vt(lang, 'error.403.desc')}</p>
        <div className="v3-status-actions">
          <Link href="/accounts/login" className="btn-ink btn-sm">
            {vt(lang, 'activate.goLogin')}
          </Link>
          <Link href="/" className="btn-white btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
