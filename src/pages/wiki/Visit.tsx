import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import { isEditor } from '../../utils/auth'
import { URLS } from '../../lib/urls'
import { vt } from '../../utils/v3Text'

const SHORT_LINKS: Record<string, number> = {
  stable: 965,
  skin: 1936,
  uis: 1778,
  faq: 175,
}

export default function Visit() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { key = '' } = useParams()
  const id = Object.prototype.hasOwnProperty.call(SHORT_LINKS, key) ? SHORT_LINKS[key] : undefined
  const canCreateWiki = isLoggedIn && isEditor(groups)

  useEffect(() => {
    if (id === undefined) {
      document.title = `${vt(lang, 'error.404.title')} · Malody V`
    }
  }, [id, lang])

  if (id !== undefined) {
    return <Navigate to={URLS.wiki(id)} replace />
  }

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code mono">404</span>
        <h1>{vt(lang, 'error.404.title')}</h1>
        <p>
          {lang.startsWith('zh')
            ? `未找到短链「${key}」对应的 Wiki 页面，可以尝试搜索或新建页面。`
            : `No wiki page matches "${key}". Try searching or creating a new page.`}
        </p>
        <div className="v3-status-actions">
          <Link href={`/search?type=wiki&keyword=${encodeURIComponent(key)}`} className="btn-ink btn-sm">
            {t('search.submit')}
          </Link>
          {canCreateWiki && (
            <Link href="/page/create" className="btn-white btn-sm">
              {t('Create a new page')}
            </Link>
          )}
          <Link href="/" className="btn-white btn-sm">
            {vt(lang, 'error.goHome')}
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
