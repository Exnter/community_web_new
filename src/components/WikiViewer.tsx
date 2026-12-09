import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchWiki, fetchWikiTemplate } from '../network/api'
import { bindHiddenToggles, renderWiki, type WikiTemplate } from '../utils/wiki'
import { applyTemplateHtml, renderTemplateHtml } from '../utils/wikiTemplates'
import { getOrgParam } from '../utils/locale'
import { useI18n, type Locale } from '../i18n'
import { useRouter } from '../context/RouterContext'

type WikiViewerProps = {
  sid?: number
  cid?: number
  touid?: number
  prefix?: string
  passLang?: boolean
  emptyText: string
}

const localeToApiLang: Record<Locale, number> = {
  'en-US': 0,
  'zh-CN': 1,
  ja: 2,
}

export function WikiViewer({
  sid,
  cid,
  touid,
  prefix,
  passLang = false,
  emptyText,
}: WikiViewerProps) {
  const { lang, t } = useI18n()
  const { navigate } = useRouter()
  const contentRef = useRef<HTMLDivElement>(null)

  const [loading, setLoading] = useState(false)
  const [templateLoading, setTemplateLoading] = useState(false)
  const [error, setError] = useState('')
  const [baseHtml, setBaseHtml] = useState('')
  const [templates, setTemplates] = useState<WikiTemplate[]>([])
  const [html, setHtml] = useState('')

  const renderOptions = useMemo(
    () => ({
      hiddenLabel: t('wiki.hiddenLabel'),
      tocLabel: t('wiki.tocLabel'),
      templateLabel: t('wiki.templateLabel'),
      templateLoading: t('wiki.template.loading'),
    }),
    [t]
  )

  useEffect(() => {
    if (!sid && !cid && !touid && !prefix) return
    let cancelled = false

    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const resp = await fetchWiki({
          sid,
          cid,
          touid,
          prefix,
          lang: passLang ? (localeToApiLang[lang] ?? 0) : undefined,
          raw: 1,
        })
        if (cancelled) return
        if (resp.code === -1000) {
          setError(t('common.loginRequired'))
          setBaseHtml('')
          setTemplates([])
          setHtml('')
          return
        }
        if (resp.code !== 0 || !resp.wiki) {
          setBaseHtml('')
          setTemplates([])
          setHtml('')
          return
        }
        if (resp.raw === false) {
          setBaseHtml(resp.wiki)
          setTemplates([])
          setHtml(resp.wiki)
          return
        }
        const rendered = renderWiki(resp.wiki, renderOptions)
        setBaseHtml(rendered.html)
        setTemplates(rendered.templates)
        if (!rendered.templates.length) {
          setHtml(rendered.html)
        }
      } catch (err) {
        console.error(err)
        if (!cancelled) setError(t('wiki.error.load'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [cid, lang, passLang, prefix, renderOptions, sid, t, touid])

  useEffect(() => {
    if (!baseHtml || !templates.length) return
    let cancelled = false

    const hydrate = async () => {
      setTemplateLoading(true)
      try {
        const blocks = await Promise.all(
          templates.map(async (tmpl) => {
            const params: Record<string, string | number | undefined> = {
              ...tmpl.params,
            }
            if (
              tmpl.name === '_chart' ||
              tmpl.name === '_activity' ||
              tmpl.name === '_event'
            ) {
              params.org = getOrgParam(lang)
            }
            if (tmpl.name === '_eventsum' && params.uid) {
              params._uid = params.uid
              delete params.uid
            }
            try {
              const resp = await fetchWikiTemplate({ name: tmpl.name, ...params })
              return renderTemplateHtml(t, tmpl, resp)
            } catch {
              return `<div class="wiki-template-placeholder wiki-template-warning">${t(
                'wiki.template.error'
              )}</div>`
            }
          })
        )
        if (!cancelled) {
          setHtml(applyTemplateHtml(baseHtml, blocks))
        }
      } finally {
        if (!cancelled) setTemplateLoading(false)
      }
    }

    hydrate()
    return () => {
      cancelled = true
    }
  }, [baseHtml, lang, t, templates])

  useEffect(() => {
    const el = contentRef.current
    if (!el) return
    const unbindToggles = bindHiddenToggles(el)
    const onLinkClick = (ev: MouseEvent) => {
      const anchor = (ev.target as HTMLElement | null)?.closest('a')
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href || !href.startsWith('/')) return
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
      ev.preventDefault()
      navigate(href)
    }
    el.addEventListener('click', onLinkClick)
    return () => {
      unbindToggles()
      el.removeEventListener('click', onLinkClick)
    }
  }, [html, navigate])

  if (loading || templateLoading) {
    return (
      <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="skel-block" style={{ inlineSize: '42%', blockSize: 20 }} />
        <div className="skel-block" style={{ inlineSize: '92%', blockSize: 13 }} />
        <div className="skel-block" style={{ inlineSize: '86%', blockSize: 13 }} />
        <div className="skel-block" style={{ inlineSize: '64%', blockSize: 13 }} />
      </div>
    )
  }

  if (error) {
    return <div className="clarity-notice is-error">{error}</div>
  }

  if (!html) {
    return (
      <div className="surface-sheet" style={{ textAlign: 'center', color: 'var(--ink-400)', paddingBlock: 32 }}>
        {emptyText}
      </div>
    )
  }

  return (
    <div className="surface-sheet">
      <div
        ref={contentRef}
        className="wiki-body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}

export default WikiViewer
