import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { vt } from '../../utils/v3Text'

export default function Error404() {
  const { lang } = useI18n()
  const { goBack } = useRouter()

  useEffect(() => {
    document.title = `404 · Malody V`
  }, [])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">404</span>
        <h1>{vt(lang, 'error.404.title')}</h1>
        <p>{vt(lang, 'error.404.desc')}</p>
        <div className="v3-status-actions">
          <Link href="/" className="btn-ink btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
          <button type="button" className="btn-white btn-sm" onClick={() => goBack('/')}>
            {vt(lang, 'error.goBack')}
          </button>
        </div>
      </div>
    </PageShell>
  )
}
