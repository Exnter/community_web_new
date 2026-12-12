import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  fetchWiki,
  isAbortError,
  type RespWikiTemplate,
} from '../network/api'
import {
  bindHiddenToggles,
  looksLikeLegacyHtml,
  renderWiki,
  type WikiTemplate,
} from '../utils/wiki'
import { avatarFallbackUrl } from '../utils/formatters'
import { sanitizeHref, sanitizeHtml } from '../utils/security'
import { useI18n, type Locale } from '../i18n'
import { useRouter } from '../context/RouterContext'
import WikiContent, {
  extractFeishuWikiUrl,
  hydrateWikiTemplateList,
} from './WikiContent'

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
  'zh-hant': 2,
  ja: 3,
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
  const sheetRef = useRef<HTMLDivElement>(null)
  const prevMaxHeightRef = useRef<number | undefined>(maxHeight)

  const [loading, setLoading] = useState(false)
  const [templateLoading, setTemplateLoading] = useState(false)
  const [error, setError] = useState('')
  const [baseHtml, setBaseHtml] = useState('')
  const [feishuUrl, setFeishuUrl] = useState<string | null>(null)
  const [templates, setTemplates] = useState<WikiTemplate[]>([])
  const [templateResps, setTemplateResps] = useState<Array<RespWikiTemplate | null> | undefined>()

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
          setFeishuUrl(null)
          setTemplates([])
          setTemplateResps(undefined)
          return
        }
        if (resp.code !== 0 || !resp.wiki) {
          setBaseHtml('')
          setFeishuUrl(null)
          setTemplates([])
          setTemplateResps(undefined)
          return
        }
        const feishu = extractFeishuWikiUrl(resp.wiki)
        if (feishu) {
          setFeishuUrl(feishu)
          setBaseHtml('')
          setTemplates([])
          setTemplateResps(undefined)
          return
        }
        setFeishuUrl(null)
        if (resp.raw === false || looksLikeLegacyHtml(resp.wiki)) {
          const clean = sanitizeHtml(resp.wiki)
          setBaseHtml(clean)
          setTemplates([])
          setTemplateResps(undefined)
          return
        }
        const rendered = renderWiki(resp.wiki, renderOptions)
        const cleanHtml = sanitizeHtml(rendered.html)
        setBaseHtml(cleanHtml)
        setTemplates(rendered.templates)
        setTemplateResps(undefined)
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

    const hydrate = async () => {
      setTemplateLoading(true)
      try {
        const resps = await hydrateWikiTemplateList(templates, lang)
        if (!cancelled) {
          setTemplateResps(resps)
        }
      } finally {
        if (!cancelled) setTemplateLoading(false)
      }
    }

    void hydrate()
    return () => {
      cancelled = true
    }
  }, [baseHtml, lang, templates])

  useEffect(() => {
    const el = contentRef.current
    if (!el) return
    const unbindToggles = bindHiddenToggles(el)
    const onLinkClick = (ev: MouseEvent) => {
      const anchor = (ev.target as HTMLElement | null)?.closest('a')
      if (!anchor || !anchor.closest('.wiki-html-seg')) return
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
  }, [baseHtml, templateResps, navigate])

  const hasContent = Boolean(baseHtml || feishuUrl)

  // Smooth measured max-block-size glide when toggling bounded <-> expanded (e.g. PlayerPage bio)
  useLayoutEffect(() => {
    const el = sheetRef.current
    const prev = prevMaxHeightRef.current
    prevMaxHeightRef.current = maxHeight
    if (!el) return

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    // Initial mount or unchanged maxHeight: sync directly without animation
    if (prev === maxHeight || reduced) {
      el.style.transition = ''
      el.style.overflow = ''
      el.style.maxBlockSize = maxHeight ? `${maxHeight}px` : ''
      return
    }

    let timer: number | null = null
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      el.removeEventListener('transitionend', onEnd)
      el.style.transition = ''
      el.style.overflow = ''
      el.style.maxBlockSize = maxHeight ? `${maxHeight}px` : ''
    }
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target === el && ev.propertyName === 'max-block-size') finish()
    }

    if (prev !== undefined && maxHeight === undefined) {
      // Expanding: bounded -> natural full height
      el.style.transition = 'none'
      el.style.maxBlockSize = `${prev}px`
      const startH = el.getBoundingClientRect().height
      el.style.maxBlockSize = 'none'
      const targetH = el.getBoundingClientRect().height
      if (targetH <= startH + 2) {
        el.style.transition = ''
        el.style.maxBlockSize = ''
        return
      }
      el.style.maxBlockSize = `${startH}px`
      el.style.overflow = 'hidden'
      void el.offsetHeight
      el.addEventListener('transitionend', onEnd)
      el.style.transition = 'max-block-size 380ms var(--ease-apple-sheet)'
      el.style.maxBlockSize = `${targetH}px`
      timer = window.setTimeout(finish, 410)
    } else if (prev === undefined && maxHeight !== undefined) {
      // Collapsing: natural full height -> bounded
      el.style.transition = 'none'
      el.style.maxBlockSize = 'none'
      const startH = el.getBoundingClientRect().height
      if (startH <= maxHeight + 2) {
        el.style.transition = ''
        el.style.maxBlockSize = `${maxHeight}px`
        return
      }
      el.style.maxBlockSize = `${startH}px`
      el.style.overflow = 'hidden'
      void el.offsetHeight
      el.addEventListener('transitionend', onEnd)
      el.style.transition = 'max-block-size 380ms var(--ease-apple-sheet)'
      el.style.maxBlockSize = `${maxHeight}px`
      timer = window.setTimeout(finish, 410)
    } else {
      el.style.transition = ''
      el.style.overflow = ''
      el.style.maxBlockSize = maxHeight ? `${maxHeight}px` : ''
    }

    return () => {
      if (timer !== null) window.clearTimeout(timer)
      el.removeEventListener('transitionend', onEnd)
    }
  }, [maxHeight, loading, templateLoading, hasContent])

  useEffect(() => {
    onStatusChange?.({
      loading: loading || templateLoading,
      hasContent,
    })
  }, [hasContent, loading, onStatusChange, templateLoading])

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

  if (!hasContent) {
    if (hideIfEmpty) return null
    return (
      <div className="surface-sheet" style={{ textAlign: 'center', color: 'var(--ink-400)', paddingBlock: 32 }}>
        {emptyText}
      </div>
    )
  }

  return (
    <div
      ref={sheetRef}
      className={`surface-sheet${maxHeight ? ' wiki-bounded' : ''}${className ? ` ${className}` : ''}`}
    >
      <WikiContent
        contentRef={contentRef}
        baseHtml={baseHtml}
        templates={templates}
        templateResps={templateResps}
        feishuUrl={feishuUrl}
      />
    </div>
  )
}

export default WikiViewer
