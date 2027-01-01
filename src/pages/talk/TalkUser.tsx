import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { stripMessageSnippet } from '../../utils/snippet'
import { fetchTalkInbox } from '../../network/pageAccount'
import { getJson } from '../../network/api'
import { avatarUidUrl } from '../../utils/formatters'
import { formatTime, num } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import {
  FEEDBACK_TARGET_UID,
  parseFeedbackPayload,
} from '../../utils/feedbackPayload'
import AvatarImage from '../../components/AvatarImage'

type TopicUserItem = {
  meta?: { count?: number | string; last_content?: string; content?: string }
  host_user?: { id?: number | string; username?: string }
  send_user?: { id?: number | string; username?: string }
  last_reply_str?: string
  last_reply?: number | string
  preview?: string
  last_content?: string
  last_msg?: string
  content?: string
  feedbackContent?: string
}

type TalkUserState = {
  items: TopicUserItem[]
  total: number
  page: number
  prev: number | null
  next: number | null
  guest: number
  user: { id?: number | string }
}

const EMPTY: TalkUserState = {
  items: [],
  total: 1,
  page: 1,
  prev: null,
  next: null,
  guest: 0,
  user: {},
}

const unwrap = (res: unknown): Record<string, unknown> => {
  if (!res || typeof res !== 'object') return {}
  const d = (res as { data?: unknown }).data
  return (d && typeof d === 'object' ? d : res) as Record<string, unknown>
}

const normalize = (res: unknown, guest: number): TalkUserState => {
  const d = unwrap(res)
  return {
    items: Array.isArray(d.items) ? (d.items as TopicUserItem[]) : [],
    total: Math.max(1, num(d.total, 1)),
    page: Math.max(1, num(d.page, 1)),
    prev: d.prev === undefined || d.prev === null ? null : num(d.prev),
    next: d.next === undefined || d.next === null || d.next === 0 ? null : num(d.next),
    guest: num(d.guest, guest),
    user: (d.user && typeof d.user === 'object' ? d.user : {}) as { id?: number | string },
  }
}

const extractThreadRawPreview = (item: TopicUserItem): string =>
  String(
    item.preview ??
      item.last_content ??
      item.last_msg ??
      item.content ??
      item.meta?.last_content ??
      item.meta?.content ??
      '',
  )

export default function TalkUser() {
  const { lang } = useI18n()
  const { isLoggedIn, uid } = useAuth()
  const [sp] = useSearchParams()

  const [guest, setGuest] = useState(() => (num(sp.get('guest'), 0) === 1 ? 1 : 0))
  const [page, setPage] = useState(() => Math.max(1, num(sp.get('page'), 1)))
  const [feedbackOnly, setFeedbackOnly] = useState(false)

  useEffect(() => {
    document.title = `${vt(lang, 'talk.inbox.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<TalkUserState>(
    async () => {
      if (!isLoggedIn) return EMPTY
      const res =
        guest === 1
          ? await getJson<unknown>('/talk/user', { params: { page, guest: 1 } })
          : await fetchTalkInbox(page)
      return normalize(res, guest)
    },
    [page, guest, uid, isLoggedIn],
    EMPTY,
  )

  const profileUid = num(data.user?.id, uid ?? 0)
  const isUid33Viewer = profileUid === FEEDBACK_TARGET_UID || uid === FEEDBACK_TARGET_UID

  useEffect(() => {
    if (!isUid33Viewer && feedbackOnly) {
      setFeedbackOnly(false)
    }
  }, [isUid33Viewer, feedbackOnly])

  const displayItems: TopicUserItem[] =
    isUid33Viewer && feedbackOnly
      ? data.items.filter(
          (item) =>
            parseFeedbackPayload(item.feedbackContent || extractThreadRawPreview(item)) !== null,
        )
      : data.items

  const switchBox = (nextGuest: number) => {
    if (nextGuest === guest) return
    setGuest(nextGuest)
    setPage(1)
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={profileUid > 0 ? `/accounts/user/${profileUid}` : '/'}
            fallbackLabel={vt(lang, 'notify.page.backProfile')}
          />
          <Link href="/talk/user/notify" className="btn-white btn-sm">
            {vt(lang, 'bell.allNotify')}
          </Link>
        </div>

        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'talk.inbox.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'talk.inbox.sub')}</p>
          </div>
        </div>

        <div className="v3-chip-row">
          <button
            type="button"
            className="chip"
            aria-pressed={guest === 0}
            onClick={() => switchBox(0)}
          >
            {vt(lang, 'talk.inbox.tabIn')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={guest === 1}
            onClick={() => switchBox(1)}
          >
            {vt(lang, 'talk.inbox.tabOut')}
          </button>
          {isUid33Viewer && (
            <button
              type="button"
              className="chip v3-fb-filter-chip"
              aria-pressed={feedbackOnly}
              onClick={() => setFeedbackOnly((prev) => !prev)}
            >
              {vt(lang, 'talk.feedback.filterChip')}
            </button>
          )}
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-list-sheet" aria-busy="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="v3-row-card">
                <div className="skel-block" style={{ inlineSize: 40, blockSize: 40, borderRadius: '50%' }} />
                <div className="v3-row-main">
                  <div className="skel-block" style={{ inlineSize: '36%', blockSize: 15 }} />
                  <div className="skel-block" style={{ inlineSize: '22%', blockSize: 12, marginBlockStart: 4 }} />
                </div>
              </div>
            ))}
          </div>
        ) : displayItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'talk.inbox.empty')}</p>
          </div>
        ) : (
          <div className="v3-list-sheet">
            {displayItems.map((item, i) => {
              const rawPreview = extractThreadRawPreview(item)
              const directFeedback = parseFeedbackPayload(rawPreview)
              const feedback = directFeedback ?? parseFeedbackPayload(item.feedbackContent)
              const host = item.host_user ?? {}
              const send = item.send_user ?? {}
              const hostId = num(host.id, feedback ? FEEDBACK_TARGET_UID : 0)
              const sendId = num(send.id, 0)
              const peer = guest === 1 ? host : send
              const peerId = num(peer.id, 0)
              const peerName = String(peer.username ?? 'Player')
              const href = `/talk/user/${hostId}/${sendId}`
              const count = num(item.meta?.count, 0)
              const timeStr = item.last_reply_str ?? formatTime(item.last_reply)

              if (feedback) {
                const descSnippet = directFeedback
                  ? feedback.description.replace(/\s+/g, ' ').trim()
                  : stripMessageSnippet(item.feedbackContent || rawPreview, 110, lang)
                return (
                  <Link
                    key={`${href}-${i}`}
                    href={href}
                    className="v3-row-card v3-inbox-card is-feedback"
                  >
                    <AvatarImage
                      src={avatarUidUrl(peerId)}
                      seed={peerId || peerName}
                      ringUid={peerId}
                      showRing
                      alt={peerName}
                      width={40}
                      height={40}
                      className="avatar-img"
                    />
                    <div className="v3-row-main">
                      <div className="v3-row-title">
                        <span className="v3-fb-pill">{vt(lang, 'talk.feedback.badge')}</span>
                        <span style={{ fontSize: 12.5, color: 'var(--ink-400)' }}>
                          {vt(lang, guest === 1 ? 'talk.inbox.to' : 'talk.inbox.from')}
                        </span>
                        <strong>{peerName}</strong>
                        <span
                          className="num"
                          style={{ fontSize: 12, color: 'var(--ink-400)', marginInlineStart: 4 }}
                        >
                          {timeStr}
                        </span>
                      </div>

                      <div className="v3-fb-inbox-meta">
                        <span className="v3-fb-path-pill mono">{feedback.url}</span>
                        {feedback.modules.length > 0 && (
                          <>
                            <span className="v3-fb-mod-pill is-count">
                              {vt(lang, 'talk.feedback.moduleCount', {
                                count: feedback.modules.length,
                              })}
                            </span>
                            {feedback.modules.slice(0, 2).map((tag, idx) => (
                              <span key={`${tag}-${idx}`} className="v3-fb-mod-pill">
                                #{tag}
                              </span>
                            ))}
                          </>
                        )}
                      </div>

                      {descSnippet ? (
                        <div className="v3-row-sub v3-snippet-clamp">{descSnippet}</div>
                      ) : null}
                    </div>
                    <div className="v3-row-trail">
                      {count > 0 && (
                        <span className="pill-tag num">
                          {vt(lang, 'talk.inbox.replies', { count })}
                        </span>
                      )}
                      <span className="v3-row-arrow" aria-hidden="true">→</span>
                    </div>
                  </Link>
                )
              }

              const snippet = stripMessageSnippet(rawPreview, 110, lang)

              return (
                <Link key={`${href}-${i}`} href={href} className="v3-row-card v3-inbox-card">
                  <AvatarImage
                    src={avatarUidUrl(peerId)}
                    seed={peerId || peerName}
                    ringUid={peerId}
                    showRing
                    alt={peerName}
                    width={40}
                    height={40}
                    className="avatar-img"
                  />
                  <div className="v3-row-main">
                    <div className="v3-row-title">
                      <span style={{ fontSize: 12.5, color: 'var(--ink-400)' }}>
                        {vt(lang, guest === 1 ? 'talk.inbox.to' : 'talk.inbox.from')}
                      </span>
                      <strong>{peerName}</strong>
                      <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)', marginInlineStart: 4 }}>
                        {timeStr}
                      </span>
                    </div>
                    {snippet ? (
                      <div className="v3-row-sub v3-snippet-clamp">
                        {snippet}
                      </div>
                    ) : null}
                  </div>
                  <div className="v3-row-trail">
                    {count > 0 && (
                      <span className="pill-tag num">
                        {vt(lang, 'talk.inbox.replies', { count })}
                      </span>
                    )}
                    <span className="v3-row-arrow" aria-hidden="true">→</span>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {data.total > 1 && (
          <div className="v3-pager">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={data.prev === null}
              onClick={() => data.prev !== null && setPage(data.prev)}
            >
              {vt(lang, 'talk.inbox.prev')}
            </button>
            <span className="v3-pager-info num">
              {data.page} / {data.total}
            </span>
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={data.next === null}
              onClick={() => data.next !== null && setPage(data.next)}
            >
              {vt(lang, 'talk.inbox.next')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
