import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { vt } from '../../utils/v3Text'

export default function DDoS() {
  const { lang } = useI18n()

  useEffect(() => {
    document.title = `429 · Malody V`
  }, [])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">429</span>
        <h1>{vt(lang, 'error.ddos.title')}</h1>
        <p>{vt(lang, 'error.ddos.desc')}</p>
        <div className="v3-status-actions">
          <Link href="/" className="btn-ink btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
