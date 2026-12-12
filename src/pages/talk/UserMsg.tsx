import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { asArray, formatTime, num } from '../../utils/data'
import {
  fetchTalkMessage,
  fetchTalkList,
  fetchTalkRaw,
  saveTalk,
  operateTalk,
} from '../../network/pageAccount'
import { avatarUidUrl, avatarUrl } from '../../utils/formatters'
import { renderTalkHtml, renderTalkSmallHtml } from '../../utils/wikiRender'
import { sanitizeHtml } from '../../utils/security'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type TalkMessageItem = {
  tid: number
  uid?: number | string
  name?: string
  avatar?: string
  time?: number | string
  content?: string
  renderer?: string
  num?: number | string
  isOwn?: boolean
  canEdit?: boolean
  canDel?: boolean
  type?: number
}

type UserMsgState = {
  msg: string
  reply: number
  title: string
  items: TalkMessageItem[]
  next: number | boolean
}

const EMPTY: UserMsgState = { msg: '', reply: 0, title: '', items: [], next: 0 }

const unwrap = (res: unknown): Record<string, unknown> => {
  if (!res || typeof res !== 'object') return {}
  const d = (res as { data?: unknown }).data
  return (d && typeof d === 'object' ? d : res) as Record<string, unknown>
}

const normalize = (msgRes: unknown, listRes: unknown): UserMsgState => {
  const m = unwrap(msgRes)
  const l = unwrap(listRes)
  return {
    msg: String(m.msg ?? m.title ?? ''),
    reply: num(m.reply, 0),
    title: String(m.title ?? m.msg ?? ''),
    items: asArray<TalkMessageItem>(l),
    next: (l.next ?? 0) as number | boolean,
  }
}

const INSERTS: Record<string, string> = {
  bold: '** content **',
  italic: '// content //',
  list: '* item 1\n* item 2',
  img: '[img:https://example.com/image.png]',
  link: '[https://example.com title]',
}

export default function UserMsg() {
  const { lang } = useI18n()
  const { isLoggedIn } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const params = useParams<{ host: string; guest: string }>()
  const hostId = /^\d+$/.test(params.host ?? '') ? Number(params.host) : 0
  const guestId = /^\d+$/.test(params.guest ?? '') ? Number(params.guest) : 0
  const validThread = hostId > 0 && guestId > 0
  const host = String(hostId)
  const guest = String(guestId)
  const key = `user_${host}_${guest}`

  const { data, loading } = useLoad<UserMsgState>(
    async () => {
      if (!isLoggedIn || !validThread) return EMPTY
      const [msgRes, listRes] = await Promise.all([
        fetchTalkMessage(host, guest).catch(() => ({})),
        fetchTalkList({ topic: key, order: -1 }).catch(() => ({})),
      ])
      return normalize(msgRes, listRes)
    },
    [key, host, guest, isLoggedIn, validThread],
    EMPTY,
  )

  const displayTitle = data.title || ''
  const displayMsg = data.msg || ''

  const [items, setItems] = useState<TalkMessageItem[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [text, setText] = useState('')
  const [replyId, setReplyId] = useState(0)
  const [editId, setEditId] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const label = displayTitle || displayMsg
    document.title = label
      ? `${vt(lang, 'talk.thread.with', { name: label })} · Malody V`
      : `${vt(lang, 'talk.thread.title')} · Malody V`
  }, [lang, displayTitle, displayMsg])

  useEffect(() => {
    setItems(data.items)
    setHasMore(Boolean(data.next))
  }, [data.items, data.next])

  const openComposer = () => {
    setComposerOpen(true)
    window.requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const handleNew = () => {
    setReplyId(0)
    setEditId(0)
    openComposer()
  }

  const handleCancel = () => {
    setComposerOpen(false)
    setReplyId(0)
    setEditId(0)
  }

  const handleTool = (type: string) => {
    const el = textareaRef.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const selected = text.slice(start, end) || ' text '
    let replacement = INSERTS[type] ?? ''
    if (type === 'bold') replacement = `**${selected}**`
    else if (type === 'italic') replacement = `//${selected}//`
    setText(text.slice(0, start) + replacement + text.slice(end))
    window.requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + replacement.length, start + replacement.length)
    })
  }

  const handleSave = async () => {
    const content = text.trim()
    if (!isLoggedIn || !validThread || !content || submitting) return
    const payload: Record<string, string | number> = { key, content, hasOwner: 1 }
    if (replyId) payload.rep_id = replyId
    if (editId) payload.tid = editId
    if (data.reply) payload.rep_user = data.reply

    setSubmitting(true)
    try {
      const res = await saveTalk(payload)
      const d = unwrap(res)
      const nextItem: TalkMessageItem = {
        tid: num(d.tid ?? d.id, Date.now()),
        uid: d.uid as number | string | undefined,
        name: String(d.name ?? d.username ?? ''),
        time: (d.time as number | string | undefined) ?? Math.floor(Date.now() / 1000),
        content: String(d.content ?? content),
        isOwn: true,
        canEdit: true,
        canDel: true,
        type: 0,
      }
      if (editId) {
        setItems((prev) => prev.map((it) => (it.tid === editId ? { ...nextItem, tid: editId } : it)))
        toast(vt(lang, 'talk.thread.saved'), 'success')
      } else {
        setItems((prev) => [nextItem, ...prev])
        toast(vt(lang, 'talk.thread.sent'), 'success')
      }
      setText('')
      setReplyId(0)
      setEditId(0)
      setComposerOpen(false)
    } catch {
      toast(vt(lang, 'talk.thread.sendFailed'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleReply = (tid: number) => {
    const target = items.find((it) => it.tid === tid)
    setText(`@${target?.name ?? ''} `)
    setReplyId(tid)
    setEditId(0)
    openComposer()
  }

  const handleEdit = async (tid: number) => {
    if (!isLoggedIn) return
    try {
      const res = await fetchTalkRaw(tid)
      const d = unwrap(res)
      const raw = String(d.raw ?? '')
      setText(raw)
      setEditId(tid)
      setReplyId(0)
      openComposer()
    } catch {
      toast(vt(lang, 'talk.thread.sendFailed'), 'error')
    }
  }

  const handleDelete = async (tid: number) => {
    if (!isLoggedIn) return
    const ok = await confirm({
      title: vt(lang, 'talk.thread.deleteConfirmTitle'),
      message: vt(lang, 'talk.thread.deleteConfirmMsg'),
      confirmLabel: vt(lang, 'talk.thread.delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await operateTalk({ tid, type: 'del' })
      setItems((prev) => prev.filter((it) => it.tid !== tid))
      toast(vt(lang, 'talk.thread.deleted'), 'success')
    } catch {
      toast(vt(lang, 'talk.thread.deleteFailed'), 'error')
    }
  }

  const handleLoadMore = async () => {
    const last = items[items.length - 1]
    if (!last || loadingMore) return
    setLoadingMore(true)
    try {
      const res = await fetchTalkList({ topic: key, order: -1, start: last.time ?? 0 })
      const more = asArray<TalkMessageItem>(unwrap(res))
      if (more.length === 0) {
        setHasMore(false)
      } else {
        setItems((prev) => [...prev, ...more])
      }
    } catch {
      // ignore load more error
    } finally {
      setLoadingMore(false)
    }
  }

  const titleText = displayMsg
    ? vt(lang, 'talk.thread.with', { name: displayMsg })
    : vt(lang, 'talk.thread.title')

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/talk/user" fallbackLabel={vt(lang, 'talk.inbox.title')} />
          <Link href="/talk/user/notify" className="btn-white btn-sm">
            {vt(lang, 'bell.allNotify')}
          </Link>
        </div>

        <div className="page-head-row">
          <div>
            <h1>{titleText}</h1>
          </div>
          {isLoggedIn && validThread && (
            <button type="button" className="btn-ink btn-sm" onClick={handleNew}>
              {vt(lang, 'talk.thread.write')}
            </button>
          )}
        </div>
      </section>

      <section className="section-block">
        {composerOpen && (
          <div className="v3-composer-sheet">
            <div className="v3-composer-head">
              <strong style={{ fontSize: 14, color: 'var(--ink-900)' }}>
                {editId
                  ? vt(lang, 'talk.thread.editing', { id: editId })
                  : replyId
                    ? vt(lang, 'talk.thread.replyingTo', { id: replyId })
                    : vt(lang, 'talk.thread.write')}
              </strong>
              <div className="v3-composer-tools">
                {(
                  [
                    ['bold', 'talk.tool.bold'],
                    ['italic', 'talk.tool.italic'],
                    ['list', 'talk.tool.list'],
                    ['img', 'talk.tool.img'],
                    ['link', 'talk.tool.link'],
                  ] as const
                ).map(([type, labelKey]) => (
                  <button
                    key={type}
                    type="button"
                    className="v3-tool-btn"
                    onClick={() => handleTool(type)}
                  >
                    {vt(lang, labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              ref={textareaRef}
              className="v3-composer-textarea"
              value={text}
              placeholder={vt(lang, 'talk.thread.placeholder')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  void handleSave()
                }
              }}
            />

            <div className="v3-composer-foot">
              <button type="button" className="btn-white btn-sm" onClick={handleCancel}>
                {vt(lang, 'talk.thread.cancel')}
              </button>
              <button
                type="button"
                className="btn-ink btn-sm"
                disabled={submitting || !text.trim()}
                onClick={() => void handleSave()}
              >
                {editId ? vt(lang, 'talk.thread.saveEdit') : vt(lang, 'talk.thread.send')}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="v3-thread-list" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="v3-msg-card">
                <div className="skel-block" style={{ inlineSize: 40, blockSize: 40, borderRadius: '50%' }} />
                <div className="v3-msg-body">
                  <div className="skel-block" style={{ inlineSize: '30%', blockSize: 14 }} />
                  <div className="skel-block" style={{ inlineSize: '78%', blockSize: 14 }} />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'talk.thread.empty')}</p>
            {isLoggedIn && validThread && !composerOpen && (
              <button
                type="button"
                className="btn-ink btn-sm"
                style={{ marginBlockStart: 12 }}
                onClick={handleNew}
              >
                {vt(lang, 'talk.thread.write')}
              </button>
            )}
          </div>
        ) : (
          <div className="v3-thread-list">
            {items.map((item) => {
              const uidVal = num(item.uid, 0)
              const userHref = uidVal > 0 ? `/accounts/user/${uidVal}` : '#'
              const timeText = formatTime(item.time)

              if (item.type === 1) {
                const sysHtml = sanitizeHtml(
                  renderTalkSmallHtml(String(item.content ?? ''), item.renderer, {
                    name: String(item.name ?? ''),
                    userUrl: userHref,
                    time: timeText,
                  }),
                )
                return (
                  <div
                    key={item.tid}
                    className="v3-msg-card is-system"
                    dangerouslySetInnerHTML={{ __html: sysHtml }}
                  />
                )
              }

              const bodyHtml = sanitizeHtml(renderTalkHtml(String(item.content ?? ''), item.renderer))
              return (
                <article key={item.tid} className="v3-msg-card">
                  <Link href={userHref}>
                    <AvatarImage
                      src={item.avatar ? avatarUrl(item.avatar, uidVal || item.name, 64) : uidVal > 0 ? avatarUidUrl(uidVal) : undefined}
                      seed={uidVal || item.name}
                      alt={item.name ?? ''}
                      width={40}
                      height={40}
                      className="avatar-img"
                    />
                  </Link>
                  <div className="v3-msg-body">
                    <div className="v3-msg-meta">
                      <Link href={userHref} className="v3-msg-author">
                        {item.name || `UID ${uidVal}`}
                      </Link>
                      {item.num && <span className="pill-tag num">#{item.num}</span>}
                      <span className="num">{timeText}</span>
                      <div className="v3-msg-actions">
                        {isLoggedIn && !item.isOwn && (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => handleReply(item.tid)}
                          >
                            {vt(lang, 'talk.thread.reply')}
                          </button>
                        )}
                        {isLoggedIn && item.canEdit && (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => void handleEdit(item.tid)}
                          >
                            {vt(lang, 'talk.thread.edit')}
                          </button>
                        )}
                        {isLoggedIn && item.canDel && (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => void handleDelete(item.tid)}
                          >
                            {vt(lang, 'talk.thread.delete')}
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="v3-msg-content wiki-body"
                      dangerouslySetInnerHTML={{ __html: bodyHtml }}
                    />
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {hasMore && !loading && (
          <div className="v3-pager">
            <button
              type="button"
              className="btn-white"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {vt(lang, 'talk.thread.loadMore')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
