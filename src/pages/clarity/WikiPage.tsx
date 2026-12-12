import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteWikiPage,
  fetchWiki,
  fetchWikiTemplate,
  fetchWikiTemplateBatch,
  getSession,
  isAbortError,
  lockWikiPage,
  saveWiki,
  toggleWikiNews,
  updateWikiTitle,
  type WikiTemplateQuery,
} from '../../network/api'
import { useI18n, type Locale } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { bindHiddenToggles, renderWiki, type WikiTemplate } from '../../utils/wiki'
import { applyTemplateHtml, renderTemplateHtml } from '../../utils/wikiTemplates'
import { avatarFallbackUrl } from '../../utils/formatters'
import { parsePositiveIntId, sanitizeHref, sanitizeHtml } from '../../utils/security'
import { FEATURES } from '../../config/features'
import { getOrgParam } from '../../utils/locale'
import { isEditor, isOrgMember } from '../../utils/auth'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'

type DbLang = 1 | 2 | 4

const LOCALE_TO_DB_LANG: Record<Locale, DbLang> = {
  en: 1,
  'zh-hans': 2,
  'zh-hant': 2,
  ja: 4,
}

const DB_LANG_TO_API: Record<DbLang, number> = {
  1: 0,
  2: 1,
  4: 3,
}

const DB_LANG_BY_CODE: Record<string, DbLang> = {
  en: 1,
  sc: 2,
  zh: 2,
  'zh-cn': 2,
  jp: 4,
  ja: 4,
}

const parseDbLang = (raw: string | null): DbLang | undefined => {
  if (!raw) return undefined
  const lower = raw.trim().toLowerCase()
  if (DB_LANG_BY_CODE[lower]) return DB_LANG_BY_CODE[lower]
  const n = Number(lower)
  if (n === 1 || n === 2 || n === 4) return n
  if (Number.isInteger(n) && n >= 0 && n <= 2) {
    return ([1, 2, 4] as DbLang[])[n]
  }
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
  const { isLoggedIn, groups, openAuth } = useAuth()
  const { confirm, prompt } = useDialog()
  const { toast } = useToast()

  const params = useMemo(
    () => parseWikiParams(location.pathname, location.search),
    [location.pathname, location.search]
  )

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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [locked, setLocked] = useState(false)
  const canEditCurrentWiki = useMemo(
    () => isLoggedIn && (!locked || canManageWiki || isEditor(groups)),
    [isLoggedIn, locked, canManageWiki, groups]
  )
  const [baseHtml, setBaseHtml] = useState('')
  const [templates, setTemplates] = useState<WikiTemplate[]>([])
  const [wikiHtml, setWikiHtml] = useState('')
  const [draft, setDraft] = useState('')
  const [editMode, setEditMode] = useState(false)

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const [manageBusy, setManageBusy] = useState(false)
  const [manageError, setManageError] = useState('')
  const [manageSuccess, setManageSuccess] = useState('')

  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (params.lang) setLangValue(params.lang)
    setEditMode(false)
    setSaveError('')
    setSaveSuccess('')
    setManageError('')
    setManageSuccess('')
  }, [params])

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
    if (!hasTarget) {
      setError(t('wiki.error.missingId'))
      setTitle(fallbackTitle)
      setBaseHtml('')
      setTemplates([])
      setWikiHtml('')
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
          setTemplates([])
          setWikiHtml('')
          setDraft('')
          return
        }
        setLocked(Boolean(resp.locked))
        if (resp.code !== 0 || !resp.wiki) {
          setError(t('wiki.error.notFound'))
          setBaseHtml('')
          setTemplates([])
          setWikiHtml('')
          setDraft('')
          return
        }
        setDraft(resp.wiki)
        if (resp.raw === false) {
          const clean = sanitizeHtml(resp.wiki)
          setBaseHtml(clean)
          setTemplates([])
          setWikiHtml(clean)
          return
        }
        const rendered = renderWiki(resp.wiki, renderOptions)
        const cleanHtml = sanitizeHtml(rendered.html)
        setBaseHtml(cleanHtml)
        setTemplates(rendered.templates)
        if (!rendered.templates.length) setWikiHtml(cleanHtml)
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
    if (!baseHtml) {
      setWikiHtml('')
      return
    }
    if (editMode || !templates.length) {
      setWikiHtml(baseHtml)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    const hydrate = async () => {
      const queries: WikiTemplateQuery[] = templates.map((tmpl) => {
        const tplParams: Record<string, string | number | undefined> = {}
        Object.entries(tmpl.params).forEach(([k, v]) => {
          if (k === 'key' || k === '__proto__' || k === 'constructor' || k === 'prototype') return
          if (k === 'uid') {
            // uid 是 token 中间件的全局鉴权参数；后端 WikiTemplate 的业务 uid
            // 走 touid（user/first/grouplist/eventsum），_eventsum 沿用 _uid 兼容口径。
            if (tmpl.name === '_eventsum') tplParams._uid = v
            else tplParams.touid = v
            return
          }
          tplParams[k] = v
        })
        if (
          tmpl.name === '_chart' ||
          tmpl.name === '_activity' ||
          tmpl.name === '_event'
        ) {
          tplParams.org = getOrgParam(lang)
        }
        return { name: tmpl.name, ...tplParams }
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
        setWikiHtml(sanitizeHtml(applyTemplateHtml(baseHtml, blocks)))
      }
    }

    hydrate()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [baseHtml, editMode, lang, t, templates])

  useEffect(() => {
    const el = contentRef.current
    if (!el) return
    const unbind = bindHiddenToggles(el)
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
      unbind()
      el.removeEventListener('click', onLinkClick)
      el.removeEventListener('error', onImgError, true)
    }
  }, [wikiHtml, navigate])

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
      const rendered = renderWiki(draft, renderOptions)
      setError('')
      setBaseHtml(sanitizeHtml(rendered.html))
      setTemplates(rendered.templates)
      setSaveSuccess(t('wiki.save.success'))
      setEditMode(false)
      toast(t('wiki.save.success'), 'success')
    } catch (err) {
      console.error(err)
      setSaveError(t('wiki.error.save'))
    } finally {
      setSaving(false)
    }
  }, [draft, langValue, openAuth, params, renderOptions, t, toast])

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
            : '/'

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback={backHref} fallbackLabel={ct(lang, 'common.back')} />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {params.pid && (
              <Link href={`/page/change?pid=${params.pid}`} className="btn-ghost">
                {vt(lang, 'wiki.action.history')}
              </Link>
            )}
            {FEATURES.wikiCategories && (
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
        </div>

        <div className="page-head-row">
          <div style={{ minInlineSize: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1>{title || fallbackTitle}</h1>
              {locked && <span className="pill-tag is-ink">{t('wiki.locked')}</span>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(
              [
                [1, 'EN'],
                [2, '中文'],
                [4, '日本語'],
              ] as Array<[DbLang, string]>
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                className="chip"
                aria-pressed={langValue === code}
                onClick={() => setLangValue(code)}
              >
                {label}
              </button>
            ))}

            {canEditCurrentWiki &&
              (!editMode ? (
                <button
                  type="button"
                  className="btn-ink btn-sm"
                  onClick={() => {
                    setSaveError('')
                    setSaveSuccess('')
                    setEditMode(true)
                  }}
                >
                  {t('wiki.edit')}
                </button>
              ) : (
                <>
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
                </>
              ))}
          </div>
        </div>

        {canManageWiki && !editMode && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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
            <div className="wiki-editor-grid">
              <div className="surface-sheet form-stack">
                <span className="form-label">{t('wiki.editing')}</span>
                <textarea
                  className="clarity-textarea mono"
                  value={draft}
                  placeholder={t('wiki.draft.placeholder')}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={20}
                  style={{ minBlockSize: 420 }}
                />
              </div>
              <div className="surface-sheet form-stack">
                <span className="form-label">{t('wiki.preview')}</span>
                <div
                  className="wiki-body"
                  dangerouslySetInnerHTML={{ __html: previewRendered?.html ?? '' }}
                />
              </div>
            </div>
          </div>
        ) : error ? (
          <div className="empty-state">
            <p>{error}</p>
            {hasTarget && canEditCurrentWiki && (
              <button
                type="button"
                className="btn-ink btn-sm"
                onClick={() => setEditMode(true)}
              >
                {t('wiki.edit')}
              </button>
            )}
          </div>
        ) : (
          <article className="surface-sheet">
            <div
              ref={contentRef}
              className="wiki-body"
              dangerouslySetInnerHTML={{ __html: wikiHtml }}
            />
          </article>
        )}
      </section>
    </>
  )
}

export default WikiPage
