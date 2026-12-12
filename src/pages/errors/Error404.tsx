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
      <section className="v3-notfound-hero" aria-labelledby="v3-notfound-title">
        <div className="v3-notfound-code" aria-hidden="true">404</div>
        <h1 id="v3-notfound-title" className="v3-notfound-title">
          {vt(lang, 'error.404.title')}
        </h1>
        <p className="v3-notfound-desc">{vt(lang, 'error.404.desc')}</p>
        <div className="v3-status-actions">
          <Link href="/" className="btn-ink">
            {vt(lang, 'error.goHome')}
          </Link>
          <button type="button" className="btn-white" onClick={() => goBack('/')}>
            {vt(lang, 'error.goBack')}
          </button>
        </div>
      </section>
    </PageShell>
  )
}
