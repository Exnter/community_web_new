import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { useAuth } from '../../context/AuthContext'
import BackLink from '../../components/BackLink'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchChartDownload } from '../../network/pageWeb'
import { asArray } from '../../utils/data'
import { parsePositiveIntId, sanitizeExternalUrl } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type DownloadItem = { name?: string; url?: string }
type Model = { backId: number | string; list: DownloadItem[] }
const FALLBACK: Model = { backId: '', list: [] }

export default function ChartDownload() {
  const { lang } = useI18n()
  const { isLoggedIn, openAuth } = useAuth()
  const { id: rawId = '' } = useParams()
  const validId = parsePositiveIntId(rawId)
  const id = validId ? String(validId) : ''

  useEffect(() => {
    document.title = `${vt(lang, 'chartDl.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Model>(
    async () => {
      if (!isLoggedIn || !id) return FALLBACK
      const resp: any = await fetchChartDownload(id)
      const p: any = resp?.data ?? resp
      return {
        backId: p?.back_id ?? id,
        list: asArray<DownloadItem>(p?.list ?? p?.items ?? p),
      }
    },
    [id, isLoggedIn],
    FALLBACK,
  )

  const list = data.list ?? []

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={`/chart/${data.backId || id}`}
            fallbackLabel={vt(lang, 'talk.chart.back')}
          />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'chartDl.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'chartDl.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {!isLoggedIn ? (
          <div className="empty-state">
            <p>{vt(lang, 'chartDl.needLogin')}</p>
            <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
              {vt(lang, 'auth.page.loginBtn')}
            </button>
          </div>
        ) : loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            <div className="v3-row-card">
              <div className="skel-block" style={{ inlineSize: '45%', blockSize: 16 }} />
            </div>
          </div>
        ) : list.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'error.404.desc')}</p>
          </div>
        ) : (
          <div className="v3-list-sheet">
            {list.map((it, i) => {
              const safeUrl = sanitizeExternalUrl(it.url, { allowProtocolRelative: true })
              return (
                <div className="v3-row-card" key={i}>
                  <div className="v3-row-main">
                    <div className="v3-row-title">
                      <strong>{it.name || `File #${i + 1}`}</strong>
                    </div>
                  </div>
                  {safeUrl && (
                    <a
                      className="btn-ink btn-sm"
                      href={safeUrl}
                      download={it.name}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {vt(lang, 'chartDl.fileBtn')}
                    </a>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </PageShell>
  )
}
