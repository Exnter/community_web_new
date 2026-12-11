import { useEffect, useMemo, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { stripMessageSnippet } from '../../utils/snippet'
import { resolveSafeTopicLink } from '../../utils/security'
import { fetchTalkNotify, deleteUserMsg } from '../../network/pageAccount'
import { avatarUidUrl } from '../../utils/formatters'
import { num } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type NotifyItem = {
  read?: boolean
  content?: string
  talk?: {
    user?: { id?: number | string; username?: string }
    topic?: { key?: string }
    content?: string
    raw?: string
    msg?: string
  }
}

type NotifyState = {
  items: NotifyItem[]
  count: number
  user: { id?: number | string }
}

const EMPTY: NotifyState = { items: [], count: 0, user: {} }

const unwrap = (res: unknown): Record<string, unknown> => {
  if (!res || typeof res !== 'object') return {}
  const d = (res as { data?: unknown }).data
  return (d && typeof d === 'object' ? d : res) as Record<string, unknown>
}

const normalize = (res: unknown): NotifyState => {
  const d = unwrap(res)
  const items: NotifyItem[] = Array.isArray(d.items) ? (d.items as NotifyItem[]) : []
  return {
    items,
    count: d.count === undefined ? items.length : num(d.count),
    user: (d.user && typeof d.user === 'object' ? d.user : {}) as { id?: number | string },
  }
}

export default function Notify() {
  const { lang } = useI18n()
  const { isLoggedIn, uid } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const [clearedLocal, setClearedLocal] = useState(false)

  const { data, loading, reload } = useLoad<NotifyState>(
    async () => {
      if (!isLoggedIn) return EMPTY
      return normalize(await fetchTalkNotify())
    },
    [uid, isLoggedIn],
    EMPTY,
  )

  const effectiveItems = clearedLocal ? [] : data.items

  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [viewed, setViewed] = useState<Record<number, boolean>>({})
  const [clearing, setClearing] = useState(false)

  useEffect(() => {
    document.title = `${vt(lang, 'notify.page.title')} · Malody V`
  }, [lang])

  useEffect(() => {
    setViewed({})
  }, [data])

  const unreadCount = useMemo(
    () => effectiveItems.filter((it, idx) => it.read === false && !viewed[idx]).length,
    [effectiveItems, viewed],
  )

  const visibleItems = useMemo(
    () =>
      effectiveItems
        .map((item, idx) => ({ item, idx, isNew: item.read === false && !viewed[idx] }))
        .filter((entry) => (filter === 'unread' ? entry.isNew : true)),
    [effectiveItems, filter, viewed],
  )

  const onDeleteAll = async () => {
    if (clearing || effectiveItems.length === 0) return
    const ok = await confirm({
      title: vt(lang, 'notify.page.clearConfirmTitle'),
      message: vt(lang, 'notify.page.clearConfirmMsg'),
      confirmLabel: vt(lang, 'notify.page.clearAll'),
      danger: true,
    })
    if (!ok) return
    setClearing(true)
    try {
      await deleteUserMsg()
      toast(vt(lang, 'notify.page.clearSuccess'), 'success')
      setClearedLocal(true)
      reload()
    } catch {
      toast(vt(lang, 'notify.page.clearFailed'), 'error')
    } finally {
      setClearing(false)
    }
  }

  const profileUid = num(data.user?.id, uid ?? 0)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={profileUid > 0 ? `/accounts/user/${profileUid}` : '/'}
            fallbackLabel={vt(lang, 'notify.page.backProfile')}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link href="/talk/user" className="btn-white btn-sm">
              {vt(lang, 'bell.inbox')}
            </Link>
            {effectiveItems.length > 0 && (
              <button
                type="button"
                className="btn-white btn-sm"
                disabled={clearing}
                onClick={() => void onDeleteAll()}
              >
                {vt(lang, 'notify.page.clearAll')}
              </button>
            )}
          </div>
        </div>

        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'notify.page.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'notify.page.sub')}</p>
          </div>
        </div>

        <div className="v3-chip-row">
          <button
            type="button"
            className="chip"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            {vt(lang, 'notify.page.filterAll')}
            {!loading && effectiveItems.length > 0 && (
              <span className="num" style={{ opacity: 0.7 }}>{effectiveItems.length}</span>
            )}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={filter === 'unread'}
            onClick={() => setFilter('unread')}
          >
            {vt(lang, 'notify.page.filterUnread')}
            {!loading && unreadCount > 0 && (
              <span className="num" style={{ opacity: 0.7 }}>{unreadCount}</span>
            )}
          </button>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: 38, blockSize: 38, borderRadius: '50%' }} />
                <div className="v3-row-main">
                  <div className="skel-block" style={{ inlineSize: '42%', blockSize: 15 }} />
                  <div className="skel-block" style={{ inlineSize: '20%', blockSize: 11, marginBlockStart: 4 }} />
                </div>
              </div>
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, filter === 'unread' ? 'notify.page.emptyUnread' : 'notify.page.empty')}</p>
          </div>
        ) : (
          <div className="v3-list-sheet">
            {visibleItems.map(({ item, idx, isNew }) => {
              const user = item.talk?.user ?? {}
              const senderId = num(user.id, 0)
              const senderName = String(user.username ?? 'Player')
              const key = String(item.talk?.topic?.key ?? '')
              const { href, tagKey } = resolveSafeTopicLink(key, '/talk/user')
              const rawSnippet =
                item.talk?.content ?? item.talk?.raw ?? item.talk?.msg ?? item.content ?? ''
              const snippet = stripMessageSnippet(rawSnippet)
              return (
                <div key={`${key}-${idx}`} className={`v3-row-card${isNew ? ' is-unread' : ''}`}>
                  <Link href={senderId > 0 ? `/accounts/user/${senderId}` : '#'}>
                    <AvatarImage
                      src={avatarUidUrl(senderId)}
                      seed={senderId || senderName}
                      alt={senderName}
                      width={38}
                      height={38}
                      className="avatar-img"
                    />
                  </Link>
                  <div className="v3-row-main">
                    <div className="v3-row-title">
                      {isNew && (
                        <span className="pill-tag is-ink">{vt(lang, 'notify.page.newBadge')}</span>
                      )}
                      <Link
                        href={senderId > 0 ? `/accounts/user/${senderId}` : '#'}
                        style={{ color: 'var(--ink-900)', textDecoration: 'none' }}
                      >
                        <strong>{senderName}</strong>
                      </Link>
                      <span style={{ color: 'var(--ink-600)' }}>{vt(lang, 'notify.page.replied')}</span>
                      <span className="pill-tag">{vt(lang, tagKey)}</span>
                    </div>
                    {snippet && (
                      <div
                        className="v3-row-sub"
                        style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      >
                        {snippet}
                      </div>
                    )}
                  </div>
                  <div className="v3-row-trail">
                    <Link
                      href={href}
                      className="btn-white btn-sm"
                      onClick={() => setViewed((prev) => ({ ...prev, [idx]: true }))}
                    >
                      {vt(lang, 'notify.page.view')} →
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </PageShell>
  )
}
