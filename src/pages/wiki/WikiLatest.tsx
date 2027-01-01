import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchWikiLatest } from '../../network/pageWeb'
import { avatarUidUrl } from '../../utils/formatters'
import { num } from '../../utils/data'
import { listOf } from '../../utils/response'
import { sanitizeHref } from '../../utils/security'
import { vt } from '../../utils/v3Text'
import { localizePlayerActivity } from '../../utils/serverText'
import { useFeatureFlag } from '../../config/features'
import AvatarImage from '../../components/AvatarImage'
import { changeKeyOf, nameOf, uidOf, type ChangeItem } from './wikiChangeModel'

const FALLBACK: ChangeItem[] = []

export default function WikiLatest() {
  const { lang, t } = useI18n()
  const showWikiCategories = useFeatureFlag('wikiCategories')

  useEffect(() => {
    document.title = `${vt(lang, 'wikiLatest.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<ChangeItem[]>(
    async () => listOf<ChangeItem>(await fetchWikiLatest(1), ['changes', 'items', 'list']),
    [],
    FALLBACK,
  )

  const items = data ?? []

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/wiki/2147" fallbackLabel="Wiki" />
          <div style={{ display: 'flex', gap: 8 }}>
            {showWikiCategories && (
              <Link href="/page/all/cate" className="btn-white btn-sm">
                {vt(lang, 'nav.cate')}
              </Link>
            )}
            <Link href="/page/all" className="btn-white btn-sm">
              {vt(lang, 'nav.allPages')}
            </Link>
          </div>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'wikiLatest.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'wikiLatest.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: 34, blockSize: 34, borderRadius: '50%' }} />
                <div className="v3-row-main">
                  <div className="skel-block" style={{ inlineSize: '58%', blockSize: 15 }} />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p>{t('No Active Edit')}</p>
          </div>
        ) : (
          <div className="v3-list-sheet">
            {items.map((it, i) => {
              const editorUid = num(uidOf(it), 0)
              const editorName = nameOf(it) || 'Editor'
              const linkHref =
                sanitizeHref(it.link, { allowExternal: false, allowHash: false })?.href ?? '#'
              const rawMsg = String(it.msg || linkHref).trim()
              const strippedMsg =
                editorName && rawMsg.startsWith(`${editorName} `)
                  ? rawMsg.slice(editorName.length).trimStart()
                  : rawMsg
              const displayMsg = localizePlayerActivity(lang, strippedMsg)
              return (
                <div className="v3-row-card" key={changeKeyOf(it, i)}>
                  <Link href={editorUid > 0 ? `/accounts/user/${editorUid}` : '#'}>
                    <AvatarImage
                      src={avatarUidUrl(editorUid)}
                      seed={editorUid || editorName}
                      ringUid={editorUid}
                      showRing
                      alt={editorName}
                      width={34}
                      height={34}
                      className="avatar-img"
                    />
                  </Link>
                  <div className="v3-row-main">
                    <div className="v3-row-title">
                      <Link
                        href={editorUid > 0 ? `/accounts/user/${editorUid}` : '#'}
                        style={{ color: 'var(--ink-900)', textDecoration: 'none' }}
                      >
                        <strong>{editorName}</strong>
                      </Link>
                      <Link
                        href={linkHref}
                        style={{ color: 'var(--ink-700)', textDecoration: 'none' }}
                      >
                        {displayMsg}
                      </Link>
                    </div>
                  </div>
                  <span className="v3-row-sub num">{it.create_time_str || '—'}</span>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </PageShell>
  )
}
