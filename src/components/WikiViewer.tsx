import { useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchWiki,
  fetchWikiTemplate,
  fetchWikiTemplateBatch,
  isAbortError,
  type WikiTemplateQuery,
} from '../network/api'
import { bindHiddenToggles, renderWiki, type WikiTemplate } from '../utils/wiki'
import { applyTemplateHtml, renderTemplateHtml } from '../utils/wikiTemplates'
import { avatarFallbackUrl } from '../utils/formatters'
import { sanitizeHref, sanitizeHtml } from '../utils/security'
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
  maxHeight?: number
  hideIfEmpty?: boolean
  className?: string
  onStatusChange?: (status: { loading: boolean; hasContent: boolean }) => void
}

const localeToApiLang: Record<Locale, number> = {
  en: 0,
  'zh-hans': 1,
  'zh-hant': 1,
  ja: 2,
}

export function WikiViewer({
  sid,
  cid,
  touid,
  prefix,
  passLang = false,
  emptyText,
  maxHeight,
  hideIfEmpty = false,
  className,
  onStatusChange,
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
    const controller = new AbortController()

    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const resp = await fetchWiki(
          {
            sid,
            cid,
            touid,
            prefix,
            lang: passLang ? (localeToApiLang[lang] ?? 0) : undefined,
            raw: 1,
          },
          { priority: 'normal', signal: controller.signal }
        )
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
          const clean = sanitizeHtml(resp.wiki)
          setBaseHtml(clean)
          setTemplates([])
          setHtml(clean)
          return
        }
        const rendered = renderWiki(resp.wiki, renderOptions)
        const cleanHtml = sanitizeHtml(rendered.html)
        setBaseHtml(cleanHtml)
        setTemplates(rendered.templates)
        if (!rendered.templates.length) {
          setHtml(cleanHtml)
        }
      } catch (err) {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setError(t('wiki.error.load'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [cid, lang, passLang, prefix, renderOptions, sid, t, touid])

  useEffect(() => {
    if (!baseHtml || !templates.length) return
    let cancelled = false
    const controller = new AbortController()

    const hydrate = async () => {
      setTemplateLoading(true)
      try {
        const queries: WikiTemplateQuery[] = templates.map((tmpl) => {
          const params: Record<string, string | number | undefined> = {}
          Object.entries(tmpl.params).forEach(([k, v]) => {
            if (k === 'key' || k === '__proto__' || k === 'constructor' || k === 'prototype') return
            if (k === 'uid') {
              if (tmpl.name === '_eventsum') params._uid = v
              return
            }
            params[k] = v
          })
          if (
            tmpl.name === '_chart' ||
            tmpl.name === '_activity' ||
            tmpl.name === '_event'
          ) {
            params.org = getOrgParam(lang)
          }
          return { name: tmpl.name, ...params }
        })

        let blocks: string[] | undefined
        if (queries.length > 1) {
          try {
            const batchResp = await fetchWikiTemplateBatch(queries, {
              priority: 'low',
              signal: controller.signal,
            })
            if (
              !cancelled &&
              batchResp.code === 0 &&
              Array.isArray(batchResp.items) &&
              batchResp.items.length === templates.length
            ) {
              blocks = templates.map((tmpl, idx) =>
                renderTemplateHtml(t, tmpl, batchResp.items[idx])
              )
            }
          } catch (err) {
            if (cancelled || isAbortError(err)) return
          }
        }

        if (!blocks) {
          blocks = await Promise.all(
            templates.map(async (tmpl, idx) => {
              try {
                const resp = await fetchWikiTemplate(queries[idx], {
                  priority: 'low',
                  signal: controller.signal,
                })
                return renderTemplateHtml(t, tmpl, resp)
              } catch (err) {
                if (cancelled || isAbortError(err)) return ''
                return `<div class="wiki-template-placeholder wiki-template-warning">${t(
                  'wiki.template.error'
                )}</div>`
              }
            })
          )
        }
        if (!cancelled) {
          setHtml(sanitizeHtml(applyTemplateHtml(baseHtml, blocks)))
        }
      } finally {
        if (!cancelled) setTemplateLoading(false)
      }
    }

    hydrate()
    return () => {
      cancelled = true
      controller.abort()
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
      if (!href) return
      const safe = sanitizeHref(href, { allowExternal: false, allowHash: false })
      if (!safe) return
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
      ev.preventDefault()
      navigate(safe.href)
    }
    const onImgError = (ev: Event) => {
      const img = ev.target as HTMLImageElement | null
      if (!img || img.tagName !== 'IMG' || img.dataset.fallbackApplied) return
      const fallbackUid = img.dataset.fallbackUid
      if (!fallbackUid) return
      img.dataset.fallbackApplied = '1'
      img.src = avatarFallbackUrl(Number(fallbackUid) || fallbackUid)
    }
    el.addEventListener('click', onLinkClick)
    el.addEventListener('error', onImgError, true)
    return () => {
      unbindToggles()
      el.removeEventListener('click', onLinkClick)
      el.removeEventListener('error', onImgError, true)
    }
  }, [html, navigate])

  useEffect(() => {
    onStatusChange?.({
      loading: loading || templateLoading,
      hasContent: Boolean(html),
    })
  }, [html, loading, onStatusChange, templateLoading])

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
    if (hideIfEmpty) return null
    return (
      <div className="surface-sheet" style={{ textAlign: 'center', color: 'var(--ink-400)', paddingBlock: 32 }}>
        {emptyText}
      </div>
    )
  }

  return (
    <div
      className={`surface-sheet${maxHeight ? ' wiki-bounded' : ''}${className ? ` ${className}` : ''}`}
      style={maxHeight ? { maxBlockSize: maxHeight } : undefined}
    >
      <div
        ref={contentRef}
        className="wiki-body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}

export default WikiViewer
