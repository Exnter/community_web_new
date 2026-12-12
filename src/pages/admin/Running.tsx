import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import {
  fetchRunningList,
  saveRunningConfig,
  saveRunningNews,
  type RunningConfigGroup,
} from '../../network/api'
import { isAdmin } from '../../utils/auth'
import { vt } from '../../utils/v3Text'
import { useSingleSheetSelection } from '../../hooks/useSingleSheetSelection'

type CfgRow = { id: number; key: string; val: string }
type CfgGroup = { type: number; name: string; rows: CfgRow[] }
type NewsRow = { id: number; title: string; desc: string; link: string }

const NEWS_KEY = -1

type Access = { allowed: boolean; groups: CfgGroup[]; news: NewsRow[] }
const FALLBACK: Access = { allowed: false, groups: [], news: [] }

const toGroups = (groups: RunningConfigGroup[]): CfgGroup[] =>
  groups.map((g) => ({
    type: g.type,
    name: g.name,
    rows: (g.rows ?? []).map((r) => ({ id: r.id, key: r.key, val: r.val })),
  }))

const GROUP_HINTS: Record<string, { zh: string; en: string }> = {
  client: {
    zh: '推送给客户端的自定义键值配置（key → value）',
    en: 'Pushed to clients as custom config (key → value)',
  },
  banner: {
    zh: '首页轮播横幅配置，格式：img|link',
    en: 'Home banner format: img|link',
  },
  update: {
    zh: '客户端热更新包配置，格式：hash|file',
    en: 'Client update package format: hash|file',
  },
  home: {
    zh: '首页推荐关键词，格式：title|link',
    en: 'Home keywords format: title|link',
  },
  extra: {
    zh: '扩展运行开关与动态参数',
    en: 'Extra runtime flags & parameters',
  },
}

const fetchAll = async (): Promise<Access> => {
  const res = await fetchRunningList()
  const config = Array.isArray(res?.data?.config) ? res.data!.config : []
  const news = Array.isArray(res?.data?.news) ? res.data!.news : []
  return {
    allowed: true,
    groups: toGroups(config),
    news: news.map((n) => ({ id: n.id, title: n.title, desc: n.desc, link: n.link })),
  }
}

export default function Running() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups: authGroups } = useAuth()
  const { toast } = useToast()
  const hasAdminRole = isLoggedIn && isAdmin(authGroups)
  const { data, loading } = useLoad<Access>(
    async () => {
      if (!hasAdminRole) return FALLBACK
      try {
        return await fetchAll()
      } catch {
        return FALLBACK
      }
    },
    [hasAdminRole],
    FALLBACK,
  )

  const [groups, setGroups] = useState<CfgGroup[]>([])
  const [news, setNews] = useState<NewsRow[]>([])
  const {
    getSelectedIndex: pick,
    selectRow: select,
    clearSelection,
  } = useSingleSheetSelection<number>()
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    if (hasAdminRole) {
      document.title = `${vt(lang, 'admin.running.title')} · Malody V`
    }
  }, [lang, hasAdminRole])

  useEffect(() => {
    setGroups(data.groups)
    setNews(data.news)
    clearSelection()
  }, [data, clearSelection])

  const refresh = async (): Promise<boolean> => {
    try {
      const next = await fetchAll()
      setGroups(next.groups)
      setNews(next.news)
      clearSelection()
      return true
    } catch {
      return false
    }
  }

  const send = async (fn: () => Promise<unknown>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const raw: unknown = await fn()
      const res = raw as { code?: number } | null
      if (typeof raw === 'string' || (res?.code ?? 0) < 0) {
        toast('Check the fields and try again', 'error')
        return
      }
      toast('Saved', 'success')
      if (!(await refresh())) toast('Please try again later', 'error')
    } catch {
      toast('Please try again later', 'error')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const editRow = (group: number, idx: number, patch: Partial<CfgRow>) =>
    setGroups((prev) =>
      prev.map((g) =>
        g.type === group
          ? { ...g, rows: g.rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)) }
          : g,
      ),
    )

  const addConfigRow = (group: number) => {
    if (inFlight.current) return
    const rows = groups.find((g) => g.type === group)?.rows ?? []
    setGroups((prev) =>
      prev.map((g) =>
        g.type === group ? { ...g, rows: [...g.rows, { id: 0, key: '', val: '' }] } : g,
      ),
    )
    select(group, rows.length)
  }

  const runConfig = (group: number, act: 'del' | 'save') => {
    const rows = groups.find((g) => g.type === group)?.rows ?? []
    const idx = pick(group)
    if (idx < 0 || idx >= rows.length) {
      toast(lang.startsWith('zh') ? '请先选中一行' : 'Select a row first', 'warning')
      return
    }
    const row = rows[idx]
    if (act === 'del' && row.id === 0) {
      setGroups((prev) =>
        prev.map((g) =>
          g.type === group ? { ...g, rows: g.rows.filter((_, i) => i !== idx) } : g,
        ),
      )
      select(group, -1)
      toast(lang.startsWith('zh') ? '已移除未保存行' : 'Removed', 'success')
      return
    }
    void send(() =>
      act === 'del'
        ? saveRunningConfig({ act, target: group, id: row.id })
        : saveRunningConfig({ act, target: group, id: row.id, key: row.key, val: row.val }),
    )
  }

  const editNews = (idx: number, patch: Partial<NewsRow>) =>
    setNews((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)))

  const addNews = () => {
    if (inFlight.current) return
    setNews((prev) => [...prev, { id: 0, title: '', desc: '', link: '' }])
    select(NEWS_KEY, news.length)
  }

  const runNews = (act: 'del' | 'save') => {
    const idx = pick(NEWS_KEY)
    if (idx < 0 || idx >= news.length) {
      toast(lang.startsWith('zh') ? '请先选中一行' : 'Select a row first', 'warning')
      return
    }
    const row = news[idx]
    if (act === 'del' && row.id === 0) {
      setNews((prev) => prev.filter((_, i) => i !== idx))
      select(NEWS_KEY, -1)
      toast(lang.startsWith('zh') ? '已移除未保存行' : 'Removed', 'success')
      return
    }
    void send(() =>
      act === 'del'
        ? saveRunningNews({ act, id: row.id })
        : saveRunningNews({
            act,
            id: row.id,
            title: row.title,
            desc: row.desc,
            link: row.link,
          }),
    )
  }

  if (!hasAdminRole) return <Error404 />

  if (loading) {
    return (
      <PageShell>
        <section className="page-head">
          <h1>{vt(lang, 'admin.running.title')}</h1>
          <p className="page-head-sub">{vt(lang, 'admin.running.sub')}</p>
        </section>
        <div className="surface-sheet form-stack" aria-busy="true">
          <div className="skel-block" style={{ inlineSize: '36%', blockSize: 18 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44 }} />
        </div>
      </PageShell>
    )
  }

  if (!data.allowed) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'admin.running.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'admin.running.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {groups.map((g) => {
          const hintObj = GROUP_HINTS[g.name]
          const hintText = hintObj ? (lang.startsWith('zh') ? hintObj.zh : hintObj.en) : ''
          const selectedIdx = pick(g.type)
          const hasSelection = selectedIdx >= 0 && selectedIdx < g.rows.length
          return (
            <article key={g.type} className="v3-config-sheet">
              <div className="v3-config-head">
                <div className="v3-config-title-group">
                  <h2 className="v3-config-title">{g.name}</h2>
                  <span className="pill-tag mono">type={g.type}</span>
                  {hintText && <span className="v3-config-hint">{hintText}</span>}
                </div>
                <div className="v3-config-actions">
                  <button type="button" className="btn-white btn-sm" onClick={() => addConfigRow(g.type)}>
                    + {t('Add')}
                  </button>
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={busy || !hasSelection}
                    onClick={() => runConfig(g.type, 'del')}
                  >
                    {t('Delete')}
                  </button>
                  <button
                    type="button"
                    className="btn-ink btn-sm"
                    disabled={busy || !hasSelection}
                    onClick={() => runConfig(g.type, 'save')}
                  >
                    {t('Save')}
                  </button>
                </div>
              </div>

              <div className="v3-config-body">
                <div className="v3-config-grid-wrap">
                  <div className="v3-config-cols is-kv" aria-hidden="true">
                    <span>ID</span>
                    <span>Key</span>
                    <span>Value</span>
                  </div>
                  <div className="v3-config-rows">
                    {g.rows.length === 0 ? (
                      <div className="v3-config-empty">
                        {lang.startsWith('zh') ? '暂无配置项' : 'No entries'}
                      </div>
                    ) : (
                      g.rows.map((row, idx) => (
                        <div
                          key={`${g.type}-${row.id}-${idx}`}
                          className={`v3-config-row is-kv${selectedIdx === idx ? ' is-selected' : ''}`}
                          onClick={() => select(g.type, idx)}
                        >
                          <span className="v3-config-id">
                            {row.id === 0 ? '(new)' : row.id}
                          </span>
                          <input
                            className="v3-config-input mono"
                            type="text"
                            value={row.key}
                            aria-label={`${g.name} key ${idx}`}
                            onFocus={() => select(g.type, idx)}
                            onChange={(e) => editRow(g.type, idx, { key: e.target.value })}
                          />
                          <input
                            className="v3-config-input mono"
                            type="text"
                            value={row.val}
                            aria-label={`${g.name} value ${idx}`}
                            onFocus={() => select(g.type, idx)}
                            onChange={(e) => editRow(g.type, idx, { val: e.target.value })}
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </article>
          )
        })}

        {(() => {
          const selectedNewsIdx = pick(NEWS_KEY)
          const hasNewsSelection = selectedNewsIdx >= 0 && selectedNewsIdx < news.length
          return (
            <article className="v3-config-sheet">
              <div className="v3-config-head">
                <div className="v3-config-title-group">
                  <h2 className="v3-config-title">news</h2>
                  <span className="v3-config-hint">
                    {lang.startsWith('zh')
                      ? '推送至客户端与社区首页公告，标题与链接必填'
                      : 'Pushed to clients and the home page; title and link are required'}
                  </span>
                </div>
                <div className="v3-config-actions">
                  <button type="button" className="btn-white btn-sm" onClick={addNews}>
                    + {t('Add')}
                  </button>
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={busy || !hasNewsSelection}
                    onClick={() => runNews('del')}
                  >
                    {t('Delete')}
                  </button>
                  <button
                    type="button"
                    className="btn-ink btn-sm"
                    disabled={busy || !hasNewsSelection}
                    onClick={() => runNews('save')}
                  >
                    {t('Save')}
                  </button>
                </div>
              </div>

              <div className="v3-config-body">
                <div className="v3-config-grid-wrap">
                  <div className="v3-config-cols is-news" aria-hidden="true">
                    <span>ID</span>
                    <span>Title</span>
                    <span>Desc</span>
                    <span>Link</span>
                  </div>
                  <div className="v3-config-rows">
                    {news.length === 0 ? (
                      <div className="v3-config-empty">
                        {lang.startsWith('zh') ? '暂无公告条目' : 'No news entries'}
                      </div>
                    ) : (
                      news.map((row, idx) => (
                        <div
                          key={`news-${row.id}-${idx}`}
                          className={`v3-config-row is-news${selectedNewsIdx === idx ? ' is-selected' : ''}`}
                          onClick={() => select(NEWS_KEY, idx)}
                        >
                          <span className="v3-config-id">
                            {row.id === 0 ? '(new)' : row.id}
                          </span>
                          <input
                            className="v3-config-input"
                            type="text"
                            value={row.title}
                            aria-label={`news title ${idx}`}
                            onFocus={() => select(NEWS_KEY, idx)}
                            onChange={(e) => editNews(idx, { title: e.target.value })}
                          />
                          <input
                            className="v3-config-input"
                            type="text"
                            value={row.desc}
                            aria-label={`news desc ${idx}`}
                            onFocus={() => select(NEWS_KEY, idx)}
                            onChange={(e) => editNews(idx, { desc: e.target.value })}
                          />
                          <input
                            className="v3-config-input mono"
                            type="text"
                            value={row.link}
                            aria-label={`news link ${idx}`}
                            onFocus={() => select(NEWS_KEY, idx)}
                            onChange={(e) => editNews(idx, { link: e.target.value })}
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </article>
          )
        })()}
      </section>
    </PageShell>
  )
}
