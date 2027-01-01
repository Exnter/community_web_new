import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteWikiPage,
  fetchWiki,
  getSession,
  isAbortError,
  lockWikiPage,
  saveWiki,
  toggleWikiNews,
  updateWikiTitle,
  type RespWikiTemplate,
} from '../../network/api'
import { submitVote } from '../../network/pageAccount'
import { fetchWikiLang } from '../../network/pageWeb'
import { useI18n, type Locale } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import WikiContent, {
  extractFeishuWikiUrl,
  hydrateWikiTemplateList,
} from '../../components/WikiContent'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import {
  bindHiddenToggles,
  looksLikeLegacyHtml,
  renderWiki,
  type WikiLang,
  type WikiTemplate,
} from '../../utils/wiki'
import { avatarFallbackUrl } from '../../utils/formatters'
import { parsePositiveIntId, sanitizeHref, sanitizeHtml } from '../../utils/security'
import { isAdmin, isEditor, isOrgMember } from '../../utils/auth'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import { useFeatureFlag } from '../../config/features'

type DbLang = 1 | 2 | 3 | 4 | 5

const ALL_DB_LANGS: Array<{ db: DbLang; code: WikiLang; label: string }> = [
  { db: 1, code: 'en', label: 'EN' },
  { db: 2, code: 'sc', label: '简中' },
  { db: 3, code: 'tc', label: '繁中' },
  { db: 4, code: 'jp', label: '日本語' },
  { db: 5, code: 'kr', label: '한국어' },
]

const WIKI_LANG_CACHE_TTL_MS = 5 * 60_000
const wikiLangCache = new Map<string, { langs: DbLang[]; at: number }>()
const wikiLangInflight = new Map<string, Promise<DbLang[]>>()

const probeAvailableWikiLangs = (wikiKey: string): Promise<DbLang[]> => {
  const cached = wikiLangCache.get(wikiKey)
  if (cached && Date.now() - cached.at < WIKI_LANG_CACHE_TTL_MS) {
    return Promise.resolve(cached.langs)
  }
  const existing = wikiLangInflight.get(wikiKey)
  if (existing) return existing

  const task = Promise.all(
    ALL_DB_LANGS.map(async ({ db, code }) => {
      try {
        const resp = (await fetchWikiLang(wikiKey, code, true)) as {
          data?: unknown
          strict?: boolean
        } | null
        const text = typeof resp?.data === 'string' ? resp.data : ''
        const strict = resp?.strict === true
        return { db, code, text, strict }
      } catch {
        return { db, code, text: '', strict: true }
      }
    })
  )
    .then((entries) => {
      const enText = entries.find((e) => e.code === 'en')?.text ?? ''
      const configured = entries
        .filter((e) => {
          if (e.text.trim() === '') return false
          if (e.strict || e.code === 'en') return true
          return e.text !== enText
        })
        .map((e) => e.db)
      wikiLangCache.set(wikiKey, { langs: configured, at: Date.now() })
      return configured
    })
    .finally(() => {
      wikiLangInflight.delete(wikiKey)
    })

  wikiLangInflight.set(wikiKey, task)
  return task
}

const LOCALE_TO_DB_LANG: Record<Locale, DbLang> = {
  en: 1,
  'zh-hans': 2,
  'zh-hant': 3,
  ja: 4,
}

const DB_LANG_TO_API: Record<DbLang, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 3,
  5: 4,
}

const DB_LANG_BY_CODE: Record<string, DbLang> = {
  en: 1,
  sc: 2,
  zh: 2,
  'zh-cn': 2,
  'zh-hans': 2,
  tc: 3,
  'zh-tw': 3,
  'zh-hk': 3,
  'zh-hant': 3,
  jp: 4,
  ja: 4,
  kr: 5,
  ko: 5,
}

const parseDbLang = (raw: string | null): DbLang | undefined => {
  if (!raw) return undefined
  const lower = raw.trim().toLowerCase()
  if (DB_LANG_BY_CODE[lower]) return DB_LANG_BY_CODE[lower]
  const n = Number(lower)
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n
  if (n === 0) return 1
  return undefined
}

type WikiParams = {
  pid?: number
  sid?: number
  cid?: number
  touid?: number
  prefix?: string
  lang?: DbLang
}

const parseWikiParams = (pathname: string, search: string): WikiParams => {
  const sp = new URLSearchParams(search)
  const pathMatch = pathname.match(/\/wiki\/(\d+)/)
  const pid = pathMatch ? parsePositiveIntId(pathMatch[1]) : parsePositiveIntId(sp.get('pid'))
  const rawPrefix = sp.get('prefix')?.trim()
  const prefix = rawPrefix && /^[A-Za-z0-9_-]{1,64}$/.test(rawPrefix) ? rawPrefix : undefined

  return {
    pid,
    sid: parsePositiveIntId(sp.get('sid')),
    cid: parsePositiveIntId(sp.get('cid')),
    touid: parsePositiveIntId(sp.get('touid')),
    prefix,
    lang: parseDbLang(sp.get('lang')),
  }
}

export function WikiPage() {
  const { lang, t } = useI18n()
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid: sessionUid, groups, openAuth } = useAuth()
  const { confirm, prompt } = useDialog()
  const { toast } = useToast()

  const params = useMemo(
    () => parseWikiParams(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const showWikiCategories = useFeatureFlag('wikiCategories')
  const isSkinKey = Boolean(params.prefix?.startsWith('skin_'))
  const context = params.cid
    ? 'chart'
    : params.sid
      ? 'song'
      : params.touid
        ? 'user'
        : isSkinKey
          ? 'skin'
          : 'page'
  const hasTarget = Boolean(
    params.pid || params.sid || params.cid || params.touid || params.prefix
  )
  const wikiKey = useMemo(() => {
    if (params.cid) return `chart_${params.cid}`
    if (params.sid) return `song_${params.sid}`
    if (params.pid) return `wiki_${params.pid}`
    return ''
  }, [params.cid, params.sid, params.pid])
  const canManageWiki = useMemo(
    () => isLoggedIn && context === 'page' && Boolean(params.pid) && isOrgMember(groups),
    [isLoggedIn, context, groups, params.pid]
  )
  const canCreateWiki = useMemo(
    () => isLoggedIn && isEditor(groups),
    [isLoggedIn, groups]
  )

  const [langValue, setLangValue] = useState<DbLang>(
    () => params.lang ?? LOCALE_TO_DB_LANG[lang] ?? 1
  )
  const [availableLangs, setAvailableLangs] = useState<DbLang[] | null>(() => {
    if (!wikiKey) return []
    const hit = wikiLangCache.get(wikiKey)
    return hit && Date.now() - hit.at < WIKI_LANG_CACHE_TTL_MS ? hit.langs : null
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [locked, setLocked] = useState(false)
  const canEditCurrentWiki = useMemo(() => {
    if (!isLoggedIn) return false
    if (context === 'user' && params.touid) {
      return sessionUid === params.touid || isAdmin(groups)
    }
    return !locked || canManageWiki || isEditor(groups)
  }, [isLoggedIn, context, params.touid, sessionUid, locked, canManageWiki, groups])
  const [baseHtml, setBaseHtml] = useState('')
  const [feishuUrl, setFeishuUrl] = useState<string | null>(null)
  const [templates, setTemplates] = useState<WikiTemplate[]>([])
  const [templateResps, setTemplateResps] = useState<Array<RespWikiTemplate | null> | undefined>()
  const [draft, setDraft] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [mobileEditorTab, setMobileEditorTab] = useState<'edit' | 'preview'>('edit')
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false)
  const mobileActionsRef = useRef<HTMLDivElement>(null)

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const [manageBusy, setManageBusy] = useState(false)
  const [manageError, setManageError] = useState('')
  const [manageSuccess, setManageSuccess] = useState('')

  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (params.lang) {
      setLangValue(params.lang)
    } else {
      setLangValue(LOCALE_TO_DB_LANG[lang] ?? 1)
    }
    setEditMode(false)
    setMobileEditorTab('edit')
    setMobileActionsOpen(false)
    setSaveError('')
    setSaveSuccess('')
    setManageError('')
    setManageSuccess('')
  }, [params, lang])

  useEffect(() => {
    if (!mobileActionsOpen) return
    const onPointerDown = (ev: PointerEvent) => {
      if (mobileActionsRef.current && !mobileActionsRef.current.contains(ev.target as Node)) {
        setMobileActionsOpen(false)
      }
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMobileActionsOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mobileActionsOpen])

  useEffect(() => {
    if (!wikiKey) {
      setAvailableLangs([])
      return
    }
    const cached = wikiLangCache.get(wikiKey)
    if (cached && Date.now() - cached.at < WIKI_LANG_CACHE_TTL_MS) {
      setAvailableLangs(cached.langs)
      return
    }
    let cancelled = false
    setAvailableLangs(null)
    void probeAvailableWikiLangs(wikiKey).then((configured) => {
      if (cancelled) return
      setAvailableLangs(configured)
    })
    return () => {
      cancelled = true
    }
  }, [wikiKey])

  useEffect(() => {
    if (editMode || params.lang || !availableLangs || availableLangs.length === 0) return
    if (availableLangs.includes(langValue)) return
    const preferred = LOCALE_TO_DB_LANG[lang] ?? 1
    const fallback = availableLangs.includes(preferred)
      ? preferred
      : availableLangs.includes(1)
        ? 1
        : availableLangs[0]
    setLangValue(fallback)
  }, [availableLangs, editMode, lang, langValue, params.lang])

  const renderOptions = useMemo(
    () => ({
      hiddenLabel: t('wiki.hiddenLabel'),
      tocLabel: t('wiki.tocLabel'),
      templateLabel: t('wiki.templateLabel'),
      templateLoading: t('wiki.template.loading'),
    }),
    [t]
  )

  const fallbackTitle = useMemo(() => {
    if (context === 'chart' && params.cid) return t('wiki.title.chart', { id: params.cid })
    if (context === 'song' && params.sid) return t('wiki.title.song', { id: params.sid })
    if (context === 'user' && params.touid) return t('wiki.title.user', { id: params.touid })
    if (context === 'skin' && params.prefix) {
      const m = params.prefix.match(/^skin_(\d+)/)
      return t('wiki.title.skin', { id: m ? m[1] : params.prefix })
    }
    if (params.pid) return t('wiki.title.page', { id: params.pid })
    return t('wiki.title.fallback')
  }, [context, params, t])

  useEffect(() => {
    const label = title || fallbackTitle
    document.title = label ? `${label} · Malody V` : 'Wiki · Malody V'
  }, [title, fallbackTitle])

  useEffect(() => {
    if (!hasTarget) {
      setError(t('wiki.error.missingId'))
      setTitle(fallbackTitle)
      setBaseHtml('')
      setFeishuUrl(null)
      setTemplates([])
      setTemplateResps(undefined)
      setDraft('')
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setManageError('')
    setManageSuccess('')

    fetchWiki(
      {
        pid: params.pid,
        sid: params.sid,
        cid: params.cid,
        touid: params.touid,
        prefix: params.prefix,
        lang: DB_LANG_TO_API[langValue] ?? 0,
        raw: 1,
      },
      { priority: 'high', signal: controller.signal }
    )
      .then((resp) => {
        if (cancelled) return
        setTitle(resp.title || fallbackTitle)
        if (resp.code === -1000) {
          setError(t('common.loginRequired'))
          setLocked(false)
          setBaseHtml('')
          setFeishuUrl(null)
          setTemplates([])
          setTemplateResps(undefined)
          setDraft('')
          return
        }
        setLocked(Boolean(resp.locked))
        if (resp.code !== 0 || !resp.wiki) {
          setError(t('wiki.error.notFound'))
          setBaseHtml('')
          setFeishuUrl(null)
          setTemplates([])
          setTemplateResps(undefined)
          setDraft('')
          return
        }
        setDraft(resp.wiki)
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
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setError(t('wiki.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [fallbackTitle, hasTarget, langValue, params, renderOptions, t])

  useEffect(() => {
    if (!baseHtml || editMode || !templates.length) {
      setTemplateResps(undefined)
      return
    }

    let cancelled = false
    const hydrate = async () => {
      const resps = await hydrateWikiTemplateList(templates, lang)
      if (!cancelled) {
        setTemplateResps(resps)
      }
    }

    void hydrate()
    return () => {
      cancelled = true
    }
  }, [baseHtml, editMode, lang, templates])

  useEffect(() => {
    const el = contentRef.current
    if (!el) return
    const unbind = bindHiddenToggles(el)
    const onLinkClick = (ev: MouseEvent) => {
      const targetEl = ev.target as HTMLElement | null
      const voteBtn = targetEl?.closest('.g_tmpl_vote') as HTMLElement | null
      if (voteBtn && el.contains(voteBtn)) {
        ev.preventDefault()
        if (voteBtn.classList.contains('g_tmpl_voted')) return
        const session = getSession()
        if (!session || session.uid === 1) {
          openAuth('signin')
          return
        }
        const eid = voteBtn.dataset.eid ?? ''
        const choice = voteBtn.dataset.choice ?? ''
        void (async () => {
          const ok = await confirm({
            title: t('wiki.template.vote'),
            message: t('wiki.template.voteConfirm'),
            confirmLabel: ct(lang, 'common.confirm'),
            cancelLabel: ct(lang, 'common.cancel'),
          })
          if (!ok) return
          try {
            await submitVote({ eid, choice })
            voteBtn.classList.add('g_tmpl_voted')
            voteBtn.textContent = t('wiki.template.voted')
            toast(t('wiki.template.voteSuccess'), 'success')
          } catch {
            toast(t('wiki.template.voteFailed'), 'error')
          }
        })()
        return
      }
      const anchor = targetEl?.closest('a')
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
      unbind()
      el.removeEventListener('click', onLinkClick)
      el.removeEventListener('error', onImgError, true)
    }
  }, [baseHtml, templateResps, navigate, confirm, lang, openAuth, t, toast])

  const previewRendered = useMemo(() => {
    if (!editMode) return null
    const rendered = renderWiki(draft, renderOptions)
    return { ...rendered, html: sanitizeHtml(rendered.html) }
  }, [draft, editMode, renderOptions])

  const performSaveRef = useRef<() => Promise<void>>(async () => {})

  const performSave = useCallback(async () => {
    const session = getSession()
    if (!session || session.uid === 1) {
      setSaveError(t('wiki.error.auth'))
      openAuth('signin', () => {
        void performSaveRef.current()
      })
      return
    }
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      const resp = await saveWiki({
        pid: params.pid,
        sid: params.sid,
        cid: params.cid,
        touid: params.touid,
        prefix: params.prefix,
        lang: DB_LANG_TO_API[langValue] ?? 0,
        wiki: draft,
        uid: session.uid,
      })
      if (resp.code === -5) {
        setSaveError(t('wiki.error.auth'))
        openAuth('signin', () => {
          void performSaveRef.current()
        })
        return
      }
      if (resp.code !== 0) {
        setSaveError(t('wiki.error.save'))
        return
      }
      const feishu = extractFeishuWikiUrl(draft)
      setError('')
      if (feishu) {
        setFeishuUrl(feishu)
        setBaseHtml('')
        setTemplates([])
        setTemplateResps(undefined)
      } else if (looksLikeLegacyHtml(draft)) {
        setFeishuUrl(null)
        setBaseHtml(sanitizeHtml(draft))
        setTemplates([])
        setTemplateResps(undefined)
      } else {
        const rendered = renderWiki(draft, renderOptions)
        setFeishuUrl(null)
        setBaseHtml(sanitizeHtml(rendered.html))
        setTemplates(rendered.templates)
        setTemplateResps(undefined)
      }
      if (wikiKey) {
        wikiLangCache.delete(wikiKey)
        setAvailableLangs((prev) => {
          const next = new Set(prev ?? [])
          if (draft.trim()) next.add(langValue)
          else next.delete(langValue)
          return ALL_DB_LANGS.map((l) => l.db).filter((db) => next.has(db))
        })
      }
      setSaveSuccess(t('wiki.save.success'))
      setEditMode(false)
      toast(t('wiki.save.success'), 'success')
    } catch (err) {
      console.error(err)
      setSaveError(t('wiki.error.save'))
    } finally {
      setSaving(false)
    }
  }, [draft, langValue, openAuth, params, renderOptions, t, toast, wikiKey])

  useEffect(() => {
    performSaveRef.current = performSave
  }, [performSave])

  const requireOrgSession = () => {
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return undefined
    }
    return session
  }

  const handleToggleLock = async () => {
    if (!params.pid || manageBusy) return
    const session = requireOrgSession()
    if (!session) return
    setManageBusy(true)
    setManageError('')
    setManageSuccess('')
    try {
      const resp = await lockWikiPage({
        pid: params.pid,
        uid: session.uid,
        locked: locked ? 0 : 1,
      })
      if (resp.code === 0 || resp.code === 1) {
        const nextLocked = resp.code === 1
        setLocked(nextLocked)
        const msg = nextLocked
          ? t('wiki.manage.lockSuccess')
          : t('wiki.manage.unlockSuccess')
        setManageSuccess(msg)
        toast(msg)
      } else {
        setManageError(t('wiki.manage.error'))
      }
    } catch {
      setManageError(t('wiki.manage.error'))
    } finally {
      setManageBusy(false)
    }
  }

  const handleRename = async () => {
    if (!params.pid || manageBusy) return
    const session = requireOrgSession()
    if (!session) return
    const nextTitle = await prompt({
      title: t('wiki.manage.changeTitle'),
      message: t('wiki.manage.titlePrompt'),
      initialValue: title || t('wiki.title.fallback'),
      confirmLabel: ct(lang, 'common.confirm'),
      cancelLabel: ct(lang, 'common.cancel'),
    })
    const trimmed = nextTitle?.trim()
    if (!trimmed) return

    setManageBusy(true)
    setManageError('')
    setManageSuccess('')
    try {
      const resp = await updateWikiTitle({
        pid: params.pid,
        uid: session.uid,
        title: trimmed,
      })
      if (resp.code === -2) {
        setManageError(t('wiki.manage.titleExists'))
      } else if (resp.code === 0) {
        setTitle(trimmed)
        setManageSuccess(t('wiki.manage.titleChanged'))
        toast(t('wiki.manage.titleChanged'), 'success')
      } else {
        setManageError(t('wiki.manage.error'))
      }
    } catch {
      setManageError(t('wiki.manage.error'))
    } finally {
      setManageBusy(false)
    }
  }

  const handleToggleNews = async () => {
    if (!params.pid || manageBusy) return
    const session = requireOrgSession()
    if (!session) return
    setManageBusy(true)
    setManageError('')
    setManageSuccess('')
    try {
      const resp = await toggleWikiNews({ pid: params.pid, uid: session.uid })
      if (resp.code === 1) {
        setManageSuccess(t('wiki.manage.newsAdded'))
        toast(t('wiki.manage.newsAdded'), 'success')
      } else if (resp.code === 2) {
        setManageSuccess(t('wiki.manage.newsRemoved'))
        toast(t('wiki.manage.newsRemoved'))
      } else if (resp.code === -5) {
        setManageError(t('wiki.manage.permission'))
      } else {
        setManageError(t('wiki.manage.error'))
      }
    } catch {
      setManageError(t('wiki.manage.error'))
    } finally {
      setManageBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!params.pid || manageBusy) return
    const session = requireOrgSession()
    if (!session) return
    const ok = await confirm({
      title: t('wiki.manage.delete'),
      message: t('wiki.manage.confirmDelete'),
      confirmLabel: t('wiki.manage.delete'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return

    setManageBusy(true)
    setManageError('')
    setManageSuccess('')
    try {
      const resp = await deleteWikiPage({ pid: params.pid, uid: session.uid })
      if (resp.code === 0) {
        toast(t('wiki.manage.delete'))
        navigate('/')
      } else {
        setManageError(t('wiki.manage.error'))
      }
    } catch {
      setManageError(t('wiki.manage.error'))
    } finally {
      setManageBusy(false)
    }
  }

  const backHref =
    context === 'chart' && params.cid
      ? `/chart/${params.cid}`
      : context === 'song' && params.sid
        ? `/song/${params.sid}`
        : context === 'user' && params.touid
          ? `/player/${params.touid}`
          : context === 'skin' && params.prefix
            ? `/store/skin/detail/${params.prefix.replace(/^skin_/, '')}`
            : params.pid && params.pid !== 2147
              ? '/wiki/2147'
              : '/'

  const visibleLangs = editMode
    ? wikiKey
      ? ALL_DB_LANGS
      : []
    : availableLangs && availableLangs.length > 1
      ? ALL_DB_LANGS.filter((item) => availableLangs.includes(item.db))
      : []

  const showAdminActions = canManageWiki && !editMode
  const showEditBarActions = canEditCurrentWiki && editMode
  const showCrumbEdit = canEditCurrentWiki && !editMode
  const showHeadBar = visibleLangs.length > 0 || showAdminActions || showEditBarActions
  const mobileActionsLabel = vt(lang, 'common.actions')

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback={backHref} fallbackLabel={ct(lang, 'common.back')} />
          <div className="wiki-crumb-actions desktop-expanded-filters">
            {showCrumbEdit && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setSaveError('')
                  setSaveSuccess('')
                  setMobileEditorTab('edit')
                  setEditMode(true)
                }}
              >
                {t('wiki.edit')}
              </button>
            )}
            {params.pid && (
              <Link href={`/page/change?pid=${params.pid}`} className="btn-ghost">
                {vt(lang, 'wiki.action.history')}
              </Link>
            )}
            {showWikiCategories && (
              <Link href="/page/all/cate" className="btn-ghost">
                {vt(lang, 'nav.cate')}
              </Link>
            )}
            <Link href="/page/latest" className="btn-ghost">
              {vt(lang, 'nav.latest')}
            </Link>
            <Link href="/search?type=wiki" className="btn-ghost">
              {ct(lang, 'flyout.wiki.search')}
            </Link>
            {canCreateWiki && (
              <Link href="/wiki/create" className="btn-ghost">
                {ct(lang, 'flyout.wiki.create')}
              </Link>
            )}
          </div>
          <div className="wiki-mobile-actions-wrap" ref={mobileActionsRef}>
            <button
              type="button"
              className="btn-white btn-sm wiki-mobile-actions-btn"
              aria-haspopup="menu"
              aria-expanded={mobileActionsOpen}
              onClick={() => setMobileActionsOpen((v) => !v)}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <circle cx="3" cy="8" r="1.4" />
                <circle cx="8" cy="8" r="1.4" />
                <circle cx="13" cy="8" r="1.4" />
              </svg>
              <span>{mobileActionsLabel}</span>
            </button>
            {mobileActionsOpen && (
              <>
                <div
                  className="clarity-pop-backdrop"
                  aria-hidden="true"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                  }}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setMobileActionsOpen(false)
                  }}
                />
                <div
                  className="clarity-dropdown is-wiki-actions"
                  role="menu"
                  aria-label={mobileActionsLabel}
                >
                  <div className="account-menu-list">
                    {showCrumbEdit && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMobileActionsOpen(false)
                          setSaveError('')
                          setSaveSuccess('')
                          setMobileEditorTab('edit')
                          setEditMode(true)
                        }}
                      >
                        {t('wiki.edit')}
                      </button>
                    )}
                    {params.pid && (
                      <Link
                        href={`/page/change?pid=${params.pid}`}
                        role="menuitem"
                        onClick={() => setMobileActionsOpen(false)}
                      >
                        {vt(lang, 'wiki.action.history')}
                      </Link>
                    )}
                    {showWikiCategories && (
                      <Link
                        href="/page/all/cate"
                        role="menuitem"
                        onClick={() => setMobileActionsOpen(false)}
                      >
                        {vt(lang, 'nav.cate')}
                      </Link>
                    )}
                    <Link
                      href="/page/latest"
                      role="menuitem"
                      onClick={() => setMobileActionsOpen(false)}
                    >
                      {vt(lang, 'nav.latest')}
                    </Link>
                    <Link
                      href="/search?type=wiki"
                      role="menuitem"
                      onClick={() => setMobileActionsOpen(false)}
                    >
                      {ct(lang, 'flyout.wiki.search')}
                    </Link>
                    {canCreateWiki && (
                      <Link
                        href="/wiki/create"
                        role="menuitem"
                        onClick={() => setMobileActionsOpen(false)}
                      >
                        {ct(lang, 'flyout.wiki.create')}
                      </Link>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="wiki-head-title-row">
          <h1>{title || fallbackTitle}</h1>
          {locked && <span className="pill-tag is-ink">{t('wiki.locked')}</span>}
        </div>

        {showHeadBar && (
          <div className="wiki-head-bar">
            {visibleLangs.length > 0 && (
              <div className="wiki-head-langs">
                {visibleLangs.map(({ db, label }) => {
                  const isMissing = Boolean(
                    editMode && availableLangs && !availableLangs.includes(db)
                  )
                  return (
                    <button
                      key={db}
                      type="button"
                      className={isMissing ? 'chip is-unconfigured' : 'chip'}
                      aria-pressed={langValue === db}
                      onClick={() => setLangValue(db)}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}

            {(showAdminActions || showEditBarActions) && (
              <div className="wiki-head-controls">
                {showAdminActions && (
                  <div className="wiki-head-admin">
                    <button
                      type="button"
                      className="chip"
                      disabled={manageBusy}
                      onClick={handleToggleLock}
                    >
                      {locked ? t('wiki.manage.unlock') : t('wiki.manage.lock')}
                    </button>
                    <button
                      type="button"
                      className="chip"
                      disabled={manageBusy}
                      onClick={handleRename}
                    >
                      {t('wiki.manage.changeTitle')}
                    </button>
                    <button
                      type="button"
                      className="chip"
                      disabled={manageBusy}
                      onClick={handleToggleNews}
                    >
                      {t('wiki.manage.pushNews')}
                    </button>
                    <button
                      type="button"
                      className="btn-danger-soft"
                      disabled={manageBusy}
                      onClick={handleDelete}
                    >
                      {t('wiki.manage.delete')}
                    </button>
                  </div>
                )}

                {showEditBarActions && (
                  <div className="wiki-head-edit-actions">
                    <button
                      type="button"
                      className="btn-white btn-sm"
                      onClick={() => setEditMode(false)}
                    >
                      {t('wiki.edit.cancel')}
                    </button>
                    <button
                      type="button"
                      className="btn-ink btn-sm"
                      disabled={saving}
                      onClick={performSave}
                    >
                      {saving && <span className="loading-spinner" aria-hidden="true" />}
                      {saving ? t('wiki.save.saving') : t('wiki.save')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {manageError && <div className="clarity-notice is-error">{manageError}</div>}
      {manageSuccess && <div className="clarity-notice is-success">{manageSuccess}</div>}
      {saveSuccess && !editMode && (
        <div className="clarity-notice is-success">{saveSuccess}</div>
      )}

      <section className="section-block">
        {loading ? (
          <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="skel-block" style={{ inlineSize: '45%', blockSize: 22 }} />
            <div className="skel-block" style={{ inlineSize: '96%', blockSize: 14 }} />
            <div className="skel-block" style={{ inlineSize: '88%', blockSize: 14 }} />
            <div className="skel-block" style={{ inlineSize: '72%', blockSize: 14 }} />
          </div>
        ) : editMode ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {locked && <div className="clarity-notice is-mist">{t('wiki.locked')}</div>}
            {saveError && <div className="clarity-notice is-error">{saveError}</div>}
            <div className="wiki-editor-tabs" role="tablist" aria-label={t('wiki.editing')}>
              <button
                type="button"
                role="tab"
                className="chip"
                aria-selected={mobileEditorTab === 'edit'}
                aria-pressed={mobileEditorTab === 'edit'}
                onClick={() => setMobileEditorTab('edit')}
              >
                {t('wiki.editing')}
              </button>
              <button
                type="button"
                role="tab"
                className="chip"
                aria-selected={mobileEditorTab === 'preview'}
                aria-pressed={mobileEditorTab === 'preview'}
                onClick={() => setMobileEditorTab('preview')}
              >
                {t('wiki.preview')}
              </button>
            </div>
            <div className="wiki-editor-grid">
              <div
                className={`surface-sheet form-stack wiki-editor-pane${mobileEditorTab !== 'edit' ? ' is-hidden-mobile' : ''}`}
              >
                <span className="form-label">{t('wiki.editing')}</span>
                <textarea
                  className="clarity-textarea mono wiki-editor-textarea"
                  value={draft}
                  placeholder={t('wiki.draft.placeholder')}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={20}
                />
              </div>
              <div
                className={`surface-sheet form-stack wiki-editor-pane${mobileEditorTab !== 'preview' ? ' is-hidden-mobile' : ''}`}
              >
                <span className="form-label">{t('wiki.preview')}</span>
                <div
                  className="wiki-body"
                  dangerouslySetInnerHTML={{ __html: previewRendered?.html ?? '' }}
                />
              </div>
            </div>
            {canEditCurrentWiki && (
              <div className="wiki-editor-sticky-bar">
                <button
                  type="button"
                  className="btn-white btn-sm"
                  onClick={() => setEditMode(false)}
                >
                  {t('wiki.edit.cancel')}
                </button>
                <button
                  type="button"
                  className="btn-ink btn-sm"
                  disabled={saving}
                  onClick={performSave}
                >
                  {saving && <span className="loading-spinner" aria-hidden="true" />}
                  {saving ? t('wiki.save.saving') : t('wiki.save')}
                </button>
              </div>
            )}
          </div>
        ) : error ? (
          <div className="empty-state">
            <p>{error}</p>
            {hasTarget && canEditCurrentWiki && (
              <button
                type="button"
                className="btn-ink btn-sm"
                onClick={() => {
                  setMobileEditorTab('edit')
                  setEditMode(true)
                }}
              >
                {t('wiki.edit')}
              </button>
            )}
          </div>
        ) : (
          <article className="surface-sheet">
            <WikiContent
              contentRef={contentRef}
              baseHtml={baseHtml}
              templates={templates}
              templateResps={templateResps}
              feishuUrl={feishuUrl}
              feishuTitle={title || fallbackTitle}
            />
          </article>
        )}
      </section>
    </>
  )
}

export default WikiPage
