import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { vt } from '../../utils/v3Text'

export default function Error500() {
  const { lang } = useI18n()

  useEffect(() => {
    document.title = `500 · Malody V`
  }, [])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">500</span>
        <h1>{vt(lang, 'error.500.title')}</h1>
        <p>{vt(lang, 'error.500.desc')}</p>
        <div className="v3-status-actions">
          <button type="button" className="btn-ink btn-sm" onClick={() => window.location.reload()}>
            {vt(lang, 'common.reload')}
          </button>
          <Link href="/" className="btn-white btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
