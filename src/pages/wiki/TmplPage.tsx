import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { isEditor } from '../../utils/auth'
import { useLoad } from '../../lib/useLoad'
import { operateWikiPage, fetchWikiTmplPage } from '../../network/pageWeb'
import { looksLikeLegacyHtml } from '../../utils/wiki'
import { wikiToHtml } from '../../utils/wikiRender'
import { sanitizeHtml } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type Model = { name: string; id: number | string; key: string; raw: string }
const FALLBACK: Model = { name: '', id: '', key: '', raw: '' }

export default function TmplPage() {
  const { lang, t } = useI18n()
  const { navigate } = useRouter()
  const { isLoggedIn, groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const { name = '' } = useParams()
  const canEditTmpl = isLoggedIn && isEditor(groups)

  const { data } = useLoad<Model>(
    async () => {
      const resp: any = await fetchWikiTmplPage(name)
      const p: any = resp?.data ?? resp
      const tmpl: any = p?.tmpl ?? p
      return {
        name: String(p?.name ?? name),
        id: tmpl?.id ?? name,
        key: String(tmpl?.key ?? ''),
        raw: String(tmpl?.raw ?? p?.raw ?? ''),
      }
    },
    [name],
    FALLBACK,
  )

  useEffect(() => {
    document.title = `${data.name || vt(lang, 'tmpl.title')} · Malody V`
  }, [lang, data.name])

  const params: string[] = []
  const reg = /\$([^$]+)\$/g
  let m: RegExpExecArray | null
  while ((m = reg.exec(data.raw)) !== null) {
    params.push(m[1])
  }

  const unwrappedRaw = data.raw.replace(/^\s*"""\r?\n([\s\S]*?)\r?\n"""\s*$/, '$1')
  const previewHtml = looksLikeLegacyHtml(unwrappedRaw)
    ? sanitizeHtml(unwrappedRaw)
    : sanitizeHtml(wikiToHtml(data.raw, { ignoreTemplates: true }).html)

  const handleDelete = async () => {
    const ok = await confirm({
      title: t('Delete'),
      message: `Delete template "${data.name || name}"?`,
      confirmLabel: t('Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await operateWikiPage('delete', { key: data.key })
      toast('Deleted', 'success')
      navigate('/page/special/tmpl')
    } catch {
      toast('Delete failed', 'error')
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/page/special/tmpl" fallbackLabel={vt(lang, 'tmpl.title')} />
          {canEditTmpl && (
            <div style={{ display: 'flex', gap: 8 }}>
              <Link href={`/page/tmpl/edit?tid=${data.id}`} className="btn-ink btn-sm">
                {t('Edit')}
              </Link>
              <button type="button" className="btn-white btn-sm" onClick={() => void handleDelete()}>
                {t('Delete')}
              </button>
            </div>
          )}
        </div>
        <div className="page-head-row">
          <div>
            <h1>{data.name || name}</h1>
            <p className="page-head-sub">{vt(lang, 'tmpl.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="v3-editor-sheet">
          <strong style={{ fontSize: 13.5, color: 'var(--ink-900)' }}>
            {lang.startsWith('zh') ? '调用方式' : lang === 'ja' ? '使い方' : 'Usage'}
          </strong>
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-soft)',
              fontSize: 12.5,
              overflowX: 'auto',
            }}
          >
            {`{{\nname:${data.name}\n${params.map((p) => `${p}:`).join('\n')}${params.length ? '\n' : ''}}}`}
          </pre>

          <strong style={{ fontSize: 13.5, color: 'var(--ink-900)', marginBlockStart: 4 }}>
            {lang.startsWith('zh') ? '模板源码' : lang === 'ja' ? 'ソース' : 'Source'}
          </strong>
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-soft)',
              fontSize: 12.5,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {data.raw || '—'}
          </pre>
        </div>

        <div className="v3-editor-sheet">
          <strong style={{ fontSize: 13.5, color: 'var(--ink-900)' }}>{vt(lang, 'wikiEdit.preview')}</strong>
          <div className="wiki-body" dangerouslySetInnerHTML={{ __html: previewHtml }} />
        </div>
      </section>
    </PageShell>
  )
}
