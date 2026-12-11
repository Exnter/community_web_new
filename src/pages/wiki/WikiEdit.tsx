import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchWiki, saveWiki, getSession } from '../../network/api'
import { wikiToHtml } from '../../utils/wikiRender'
import { sanitizeHtml } from '../../utils/security'
import {
  classifyWikiSaveError,
  wikiContentKey,
  wikiLangFromLocale,
  type WikiSaveFailureReason,
} from '../../utils/wiki'
import { vt } from '../../utils/v3Text'

const query = (k: string): string => new URLSearchParams(window.location.search).get(k) ?? ''

type WikiTarget = { pid?: number; sid?: number; cid?: number; touid?: number; prefix?: string }

const parseWikiKey = (raw: string): WikiTarget => {
  const m = raw.match(/^(wiki|song|chart|user)_(\d+)$/)
  if (m) {
    const n = Number(m[2])
    switch (m[1]) {
      case 'wiki': return { pid: n }
      case 'song': return { sid: n }
      case 'chart': return { cid: n }
      case 'user': return { touid: n }
    }
  }
  return raw ? { prefix: raw } : {}
}

const SAVE_ERROR_KEYS: Record<WikiSaveFailureReason, string> = {
  'not-login': 'Login expired, please sign in again.',
  'no-permission': 'You are not permitted to edit this page.',
  'restricted': 'Your account is restricted from editing right now.',
  'too-large': 'Content is too long, please shorten it and try again.',
  'server': 'Failed to save, please try again later.',
  'network': 'Network error, please check your connection.',
  'unknown': 'Failed to save, please try again later.',
}

const isSafeInternalPath = (raw: string): boolean => {
  if (!raw || !raw.startsWith('/')) return false
  if (raw.startsWith('//') || raw.startsWith('/\\')) return false
  return !/[\u0000-\u001f\u007f]/.test(raw)
}

const backUrl = (raw: string, from: string): string => {
  if (isSafeInternalPath(from)) return from
  const m = raw.match(/^(wiki|song|chart|skin|user)_(\d+)$/)
  if (!m) return '/wiki/2147'
  const n = m[2]
  switch (m[1]) {
    case 'wiki': return `/wiki/${n}`
    case 'song': return `/song/${n}`
    case 'chart': return `/chart/${n}`
    case 'skin': return `/store/skin/detail/${n}`
    case 'user': return `/accounts/user/${n}`
    default: return '/wiki/2147'
  }
}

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

export default function WikiEdit() {
  const { lang, t } = useI18n()
  const { isLoggedIn } = useAuth()
  const { navigate } = useRouter()
  const { toast } = useToast()

  const key = query('key')
  const from = query('from')
  const langCode = wikiLangFromLocale(query('lang')) ?? 'en'
  const langKey = wikiContentKey(key, langCode)
  const target: WikiTarget = langKey ? { prefix: langKey } : parseWikiKey(key)

  useEffect(() => {
    document.title = `${vt(lang, 'wikiEdit.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<Record<string, any>>(
    async () => {
      const resp = await fetchWiki({ ...target, lang: 0 })
      return (resp ?? {}) as Record<string, any>
    },
    [key, langKey],
    {} as Record<string, any>,
  )

  const [content, setContent] = useState('')
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setContent(String(data.wiki ?? data.content ?? ''))
  }, [data.wiki, data.content])

  const uid = getSession()?.uid ?? 1
  const returnHref = backUrl(key, from)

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
      table: '|-\n|! Header 1 | Header 2 |\n| Value 1 | Value 2 |',
    }
    const next = snippets[type] ?? selected
    setContent(content.slice(0, start) + next + content.slice(end))
    window.requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + next.length, start + next.length)
    })
  }

  const handlePreview = () => {
    setPreviewHtml(sanitizeHtml(wikiToHtml(content, { ignoreTemplates: true }).html))
  }

  const handleSave = async () => {
    if (saving) return
    if (uid <= 1) {
      toast(t('Please login'), 'error')
      return
    }
    setSaving(true)
    try {
      await saveWiki({ wiki: content, ...target, uid, lang: 0 })
      toast(vt(lang, 'talk.thread.saved'), 'success')
      navigate(returnHref, { replace: true })
    } catch (error) {
      const failure = classifyWikiSaveError(error)
      toast(t(SAVE_ERROR_KEYS[failure.reason]), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback={returnHref} fallbackLabel={vt(lang, 'wikiChange.backPage')} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link href="/wiki/2" className="btn-white btn-sm">
              {t('Markup Tutorial')}
            </Link>
            <span className="pill-tag mono">{langCode.toUpperCase()}</span>
          </div>
        </div>
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'wikiEdit.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'wikiEdit.sub')}</p>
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
                disabled={saving || loading || !isLoggedIn}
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
