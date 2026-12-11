import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import { fetchUserPageWiki, saveUserPageWiki } from '../../network/pageWeb'
import { isAdmin } from '../../utils/auth'
import { wikiToHtml } from '../../utils/wikiRender'
import { sanitizeHtml } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type Model = { title: string; content: string }
const FALLBACK: Model = { title: '', content: '' }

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

export default function UserpageEdit() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: sessionUid, groups } = useAuth()
  const { navigate } = useRouter()
  const { toast } = useToast()
  const { id: rawId = '' } = useParams()
  const targetUid = /^\d+$/.test(rawId) ? Number(rawId) : 0
  const id = targetUid > 0 ? String(targetUid) : ''
  const canEdit =
    isLoggedIn && targetUid > 0 && (sessionUid === targetUid || isAdmin(groups))

  const [content, setContent] = useState('')
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    document.title = `${vt(lang, 'userpageEdit.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Model>(
    async () => {
      if (!canEdit) return FALLBACK
      const resp: any = await fetchUserPageWiki(id)
      const p: any = resp?.data ?? resp
      return {
        title: String(p?.title ?? ''),
        content: String(p?.content ?? p?.wiki ?? ''),
      }
    },
    [id, canEdit],
    FALLBACK,
  )

  useEffect(() => setContent(data.content ?? ''), [data.content])

  if (!canEdit) return <Error404 />

  const handlePreview = () => {
    setPreviewHtml(sanitizeHtml(wikiToHtml(content, { ignoreTemplates: true }).html))
  }

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    try {
      await saveUserPageWiki(id, content)
      toast(vt(lang, 'talk.thread.saved'), 'success')
      navigate(`/accounts/user/${id}`, { replace: true })
    } catch {
      toast(t('Failed to save, please try again later.'), 'error')
    } finally {
      setSaving(false)
    }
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
    window.requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + next.length, start + next.length)
    })
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={`/accounts/user/${id}`}
            fallbackLabel={vt(lang, 'notify.page.backProfile')}
          />
          <Link href="/wiki/2" className="btn-white btn-sm">
            {t('Markup Tutorial')}
          </Link>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'userpageEdit.title')}</h1>
            <p className="page-head-sub">{data.title || vt(lang, 'userpageEdit.sub')}</p>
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
