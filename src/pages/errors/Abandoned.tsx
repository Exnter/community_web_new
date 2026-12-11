import { useEffect, useState, type ReactNode } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { vt } from '../../utils/v3Text'

export default function Abandoned({
  title,
  message,
  backHref = '/',
  children,
}: {
  title?: string
  message?: string
  backHref?: string
  children?: ReactNode
}) {
  const { lang } = useI18n()

  useEffect(() => {
    document.title = `${title || vt(lang, 'error.abandoned.title')} · Malody V`
  }, [lang, title])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">ARCHIVED</span>
        <h1>{title || vt(lang, 'error.abandoned.title')}</h1>
        <p>{message || vt(lang, 'error.abandoned.desc')}</p>
        {children}
        <div className="v3-status-actions">
          <Link href={backHref} className="btn-ink btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}

const DISCORD_URL = 'https://discord.gg/unk9hgF'
const TAPTAP_URL = 'https://www.taptap.com/app/10115/topic'

const resolveTarget = (): string => {
  let lang = ''
  try {
    lang = localStorage.getItem('malody.lang') ?? navigator.language ?? ''
  } catch {
    lang = typeof navigator !== 'undefined' ? navigator.language : ''
  }
  return lang.toLowerCase().startsWith('zh') ? TAPTAP_URL : DISCORD_URL
}

export function LegacyRedirect({ autoRedirect = false }: { autoRedirect?: boolean }) {
  const { lang } = useI18n()
  const [target] = useState<string>(resolveTarget)

  useEffect(() => {
    if (!autoRedirect) return
    window.location.replace(target)
  }, [autoRedirect, target])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">COMMUNITY</span>
        <h1>{vt(lang, 'error.abandoned.title')}</h1>
        <p>Community discussion channels have moved to Discord and TapTap.</p>
        <div className="v3-status-actions">
          <a
            className={target === DISCORD_URL ? 'btn-ink btn-sm' : 'btn-white btn-sm'}
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Discord
          </a>
          <a
            className={target === TAPTAP_URL ? 'btn-ink btn-sm' : 'btn-white btn-sm'}
            href={TAPTAP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            TapTap
          </a>
          <Link href="/" className="btn-white btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
