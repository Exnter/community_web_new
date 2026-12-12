import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import { fetchWikiTmplPage, saveWikiTemplate } from '../../network/pageWeb'
import { isEditor } from '../../utils/auth'
import { looksLikeLegacyHtml } from '../../utils/wiki'
import { wikiToHtml } from '../../utils/wikiRender'
import { sanitizeHtml } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type Model = { id: number | string; key: string; name: string; raw: string }
const FALLBACK: Model = { id: '', key: '', name: '', raw: '' }

const TOOLBAR_ITEMS: Array<[string, string]> = [
  ['bold', 'B'],
  ['italic', 'I'],
  ['h1', 'H1'],
  ['h2', 'H2'],
  ['h3', 'H3'],
  ['list', 'List'],
  ['img', 'Img'],
  ['link', 'Link'],
  ['table', 'Table'],
]

export default function TmplEdit() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { navigate } = useRouter()
  const { toast } = useToast()
  const [sp] = useSearchParams()
  const rawTid = sp.get('tid') ?? ''
  const tid = /^[a-zA-Z0-9_-]{1,64}$/.test(rawTid) ? rawTid : ''
  const canEdit = isLoggedIn && isEditor(groups)

  const [content, setContent] = useState('')
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'tmpl.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Model>(
    async () => {
      if (!canEdit || !tid) return FALLBACK
      const resp: any = await fetchWikiTmplPage(tid)
      const p: any = resp?.data ?? resp
      const tmpl: any = p?.tmpl ?? p
      return {
        id: tmpl?.id ?? tid,
        key: String(tmpl?.key ?? ''),
        name: String(p?.name ?? tmpl?.name ?? tmpl?.key ?? tid),
        raw: String(tmpl?.raw ?? ''),
      }
    },
    [tid, canEdit],
    FALLBACK,
  )

  useEffect(() => setContent(data.raw ?? ''), [data.raw])

  if (!canEdit) return <Error404 />

  const tmplKey = data.key || tid
  const backHref = data.id || tid ? `/page/tmpl/${data.id || tid}` : '/page/special/tmpl'

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    try {
      await saveWikiTemplate(tmplKey, content.trim())
      toast(vt(lang, 'talk.thread.saved'), 'success')
      navigate(backHref)
    } catch {
      toast(t('Failed to save, please try again later.'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handlePreview = () => {
    const unwrapped = content.replace(/^\s*"""\r?\n([\s\S]*?)\r?\n"""\s*$/, '$1')
    setPreviewHtml(
      looksLikeLegacyHtml(unwrapped)
        ? sanitizeHtml(unwrapped)
        : sanitizeHtml(wikiToHtml(content, { ignoreTemplates: true }).html)
    )
  }

  const perform = (type: string) => {
    const el = editorRef.current
    const start = el?.selectionStart ?? content.length
    const end = el?.selectionEnd ?? content.length
    const selected = content.slice(start, end) || ' text '
    const snippets: Record<string, string> = {
      bold: `**${selected}**`,
      italic: `//${selected}//`,
      h1: `=${selected}=`,
      h2: `==${selected}==`,
      h3: `===${selected}===`,
      list: '* item 1\n* item 2',
      img: '[img:https://example.com/image.png]',
      link: '[https://example.com title]',
      table: '|-\n|! Title | Value |\n| A | B |',
    }
    const next = snippets[type] ?? selected
    setContent(content.slice(0, start) + next + content.slice(end))
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback={backHref} fallbackLabel={vt(lang, 'tmpl.title')} />
          <Link href="/page/special/tmpl" className="btn-white btn-sm">
            {vt(lang, 'nav.allPages')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{data.name || vt(lang, 'tmpl.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'tmpl.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="v3-editor-sheet">
          <div className="v3-composer-head">
            <div className="v3-composer-tools">
              {TOOLBAR_ITEMS.map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  className="v3-tool-btn"
                  onClick={() => perform(type)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn-white btn-sm" onClick={handlePreview}>
                {vt(lang, 'wikiEdit.preview')}
              </button>
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={saving || loading}
                onClick={() => void handleSave()}
              >
                {vt(lang, 'wikiEdit.save')}
              </button>
            </div>
          </div>
          <textarea
            ref={editorRef}
            className="v3-code-editor"
            dir="ltr"
            value={content}
            disabled={loading}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>

        {previewHtml !== null && (
          <div className="v3-editor-sheet">
            <strong style={{ fontSize: 14, color: 'var(--ink-900)' }}>{vt(lang, 'wikiEdit.preview')}</strong>
            <div className="wiki-body" dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        )}
      </section>
    </PageShell>
  )
}
