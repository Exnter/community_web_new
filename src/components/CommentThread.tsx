import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { getSession, type PackBase } from '../network/api'
import { useI18n } from '../i18n'
import { useAuth } from '../context/AuthContext'
import { useDialog } from '../context/DialogContext'
import { useToast } from '../context/ToastContext'
import { Link } from '../context/RouterContext'
import { avatarUidUrl } from '../utils/formatters'
import { ct } from '../utils/clarityText'
import { vt } from '../utils/v3Text'
import AvatarImage from './AvatarImage'
import LoadMoreButton from './LoadMoreButton'
import OverlayScrollbar from './OverlayScrollbar'

export type CommentItem = {
  tid: number
  uid: number
  name: string
  time: number
  content: string
  num?: number
  active?: number
  playTime?: number
}

export type CommentListResp = {
  code: number
  data?: CommentItem[]
  next?: number
  hasMore?: boolean
}

export type CommentAddResp = {
  code: number
  tid?: number
  time?: number
  num?: number
}

type CommentThreadProps = {
  fetchComments: (params: { from?: number }) => Promise<CommentListResp>
  submitComment: (content: string) => Promise<CommentAddResp>
  deleteComment: (tid: number) => Promise<PackBase>
  resetKey?: string | number
}

const formatFullTime = (ts?: number) => {
  if (!ts) return ''
  const date = new Date(ts * 1000)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

const formatCompactTime = (ts?: number, lang?: string) => {
  if (!ts) return ''
  const nowSec = Math.floor(Date.now() / 1000)
  const diff = Math.max(0, nowSec - ts)
  const locale = lang || 'zh-hans'
  if (diff < 60) return vt(locale, 'common.timeJustNow')
  if (diff < 3600) {
    const m = Math.floor(diff / 60)
    return vt(locale, 'common.timeMinutesAgo', { n: m })
  }
  if (diff < 86400) {
    const h = Math.floor(diff / 3600)
    return vt(locale, 'common.timeHoursAgo', { n: h })
  }
  const date = new Date(ts * 1000)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString()
}

export function CommentThread({
  fetchComments,
  submitComment,
  deleteComment,
  resetKey,
}: CommentThreadProps) {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: sessionUid, userName, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const [comments, setComments] = useState<CommentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()
  const [draft, setDraft] = useState('')
  const [isMultiline, setIsMultiline] = useState(false)
  const [composerAtTop, setComposerAtTop] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [deletingTid, setDeletingTid] = useState<number | null>(null)
  const [deleteError, setDeleteError] = useState('')

  const reqTokenRef = useRef(0)
  const boardSheetRef = useRef<HTMLDivElement>(null)
  const msgStreamRef = useRef<HTMLDivElement>(null)
  const composerDockRef = useRef<HTMLFormElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const loadComments = useCallback(
    async (reset = false, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')
      setDeleteError('')
      try {
        const resp = await fetchComments({ from: reset ? undefined : cursor })
        if (token !== reqTokenRef.current) return
        if (resp.code !== 0) {
          setError(t('comment.error.fetch'))
          if (reset) setComments([])
          setHasMore(false)
          setNext(undefined)
          return
        }
        const data = resp.data ?? []
        setComments((prev) => (reset ? data : [...prev, ...data]))
        setHasMore(Boolean(resp.hasMore))
        setNext(resp.next)
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('comment.error.fetch'))
        if (reset) {
          setComments([])
          setHasMore(false)
          setNext(undefined)
        }
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else setLoadingMore(false)
        }
      }
    },
    [fetchComments, t]
  )

  useEffect(() => {
    loadComments(true)
  }, [loadComments, resetKey])

  // Hide composer top hairline divider when docked flush against the top of the board sheet
  useEffect(() => {
    if (!isLoggedIn) {
      setComposerAtTop(false)
      return
    }
    const syncAtTop = () => {
      const sheet = boardSheetRef.current
      const dock = composerDockRef.current
      if (!sheet || !dock) return
      const topGap = dock.getBoundingClientRect().top - sheet.getBoundingClientRect().top
      setComposerAtTop(topGap <= 2)
    }
    syncAtTop()
    window.addEventListener('scroll', syncAtTop, { passive: true })
    window.addEventListener('resize', syncAtTop, { passive: true })
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncAtTop)
      if (boardSheetRef.current) ro.observe(boardSheetRef.current)
      if (composerDockRef.current) ro.observe(composerDockRef.current)
    }
    return () => {
      window.removeEventListener('scroll', syncAtTop)
      window.removeEventListener('resize', syncAtTop)
      ro?.disconnect()
    }
  }, [isLoggedIn, comments.length, loading, isMultiline])

  // Auto-grow composer textarea cleanly with smooth pill -> rounded-rect radius transition
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0px'
    const nextH = Math.min(144, Math.max(24, el.scrollHeight))
    el.style.height = `${nextH}px`
    setIsMultiline(nextH > 28 || draft.includes('\n'))
  }, [draft, isLoggedIn])

  const submitDraft = async () => {
    if (submitting) return
    const session = getSession()
    if (!session || session.uid === 1) {
      setSubmitError(t('comment.error.auth'))
      openAuth('signin')
      return
    }
    const content = draft.trim()
    if (!content) {
      setSubmitError(t('comment.error.empty'))
      return
    }
    setSubmitting(true)
    setSubmitError('')
    try {
      const resp = await submitComment(content)
      if (resp.code !== 0) {
        setSubmitError(t('comment.error.post'))
        return
      }
      const now = Math.floor(Date.now() / 1000)
      const newItem: CommentItem = {
        tid: resp.tid ?? now,
        uid: session.uid,
        name: userName ?? session.username ?? String(session.uid),
        time: resp.time ?? now,
        content,
        num: resp.num,
      }
      setComments((prev) => [newItem, ...prev])
      setDraft('')
      if (msgStreamRef.current) {
        const stream = msgStreamRef.current
        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth'
        const overflowY =
          typeof window !== 'undefined' ? window.getComputedStyle(stream).overflowY : 'auto'
        const isInternallyScrollable =
          overflowY !== 'visible' && stream.scrollHeight > stream.clientHeight + 2
        if (isInternallyScrollable) {
          stream.scrollTo({ top: 0, behavior })
        } else {
          window.requestAnimationFrame(() => {
            const firstRow =
              stream.firstElementChild instanceof HTMLElement
                ? stream.firstElementChild
                : stream
            firstRow.scrollIntoView({ behavior, block: 'nearest' })
          })
        }
      }
      toast(t('comment.submit'))
    } catch (err) {
      console.error(err)
      setSubmitError(t('comment.error.post'))
    } finally {
      setSubmitting(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submitDraft()
  }

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (draft.trim()) void submitDraft()
    }
  }

  const handleDelete = async (tid: number) => {
    if (deletingTid) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }
    const target = comments.find((item) => item.tid === tid)
    if (!target || target.uid !== session.uid) return

    const ok = await confirm({
      title: t('comment.delete'),
      message: t('comment.confirmDelete'),
      confirmLabel: t('comment.delete'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return

    setDeletingTid(tid)
    setDeleteError('')
    try {
      const resp = await deleteComment(tid)
      if (resp.code !== 0) {
        setDeleteError(t('comment.error.delete'))
        return
      }
      setComments((prev) => prev.filter((item) => item.tid !== tid))
      toast(t('comment.delete'))
    } catch (err) {
      console.error(err)
      setDeleteError(t('comment.error.delete'))
    } finally {
      setDeletingTid(null)
    }
  }

  return (
    <div ref={boardSheetRef} className="surface-sheet daily-board-sheet">
      {(error || deleteError) && (
        <div className="comment-thread-error">
          {error && <div className="clarity-notice is-error">{error}</div>}
          {deleteError && <div className="clarity-notice is-error">{deleteError}</div>}
        </div>
      )}

      <div className="daily-msg-stream-wrap">
        <div ref={msgStreamRef} className="daily-msg-stream">
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBlock: 14 }}>
              {[1, 2, 3].map((k) => (
                <div key={k} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  <div
                    className="skel-block"
                    style={{ inlineSize: 32, blockSize: 32, borderRadius: '50%', flex: 'none' }}
                  />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, paddingBlockStart: 2 }}>
                    <div className="skel-block" style={{ inlineSize: '28%', blockSize: 13 }} />
                    <div className="skel-block" style={{ inlineSize: '76%', blockSize: 13 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : comments.length === 0 && !error ? (
            <div className="daily-msg-empty">
              <p>{t('comment.empty')}</p>
            </div>
          ) : (
            <>
              {comments.map((item) => {
                const isRed = Boolean(item.active && Number(item.active) !== 0)
                return (
                  <div className="daily-msg-row" key={`${item.tid}-${item.time}`}>
                    <AvatarImage
                      src={item.uid ? avatarUidUrl(item.uid) : undefined}
                      seed={item.uid || item.name}
                      ringUid={item.uid}
                      showRing
                      alt={item.name}
                      className="avatar-img avatar-sm daily-msg-avatar"
                      width={32}
                      height={32}
                    />
                    <div className="daily-msg-body">
                      <div className="daily-msg-head">
                        {item.uid ? (
                          <Link
                            href={`/player/${item.uid}`}
                            className={`daily-msg-author${isRed ? ' is-red-name' : ''}`}
                          >
                            {item.name || t('comment.user.unknown')}
                          </Link>
                        ) : (
                          <strong className={`daily-msg-author${isRed ? ' is-red-name' : ''}`}>
                            {item.name || t('comment.user.unknown')}
                          </strong>
                        )}
                        {item.num !== undefined && item.num > 0 && (
                          <span className="daily-msg-floor mono num">#{item.num}</span>
                        )}
                        <span
                          className="daily-msg-time num"
                          title={formatFullTime(item.time) || undefined}
                        >
                          {formatCompactTime(item.time, lang)}
                        </span>
                        {sessionUid === item.uid && (
                          <button
                            type="button"
                            className="daily-msg-del"
                            onClick={() => handleDelete(item.tid)}
                            disabled={deletingTid === item.tid}
                          >
                            {deletingTid === item.tid ? t('comment.deleting') : t('comment.delete')}
                          </button>
                        )}
                      </div>
                      <p className="daily-msg-text">{item.content}</p>
                    </div>
                  </div>
                )
              })}

              {hasMore && (
                <div className="daily-msg-loadmore">
                  <LoadMoreButton
                    label={t('comment.loadMore')}
                    loadingLabel={t('comment.loading')}
                    loading={loadingMore}
                    onClick={() => loadComments(false, next)}
                  />
                </div>
              )}
            </>
          )}
        </div>
        <OverlayScrollbar targetRef={msgStreamRef} />
      </div>

      {isLoggedIn && (
        <form
          ref={composerDockRef}
          className={`daily-composer-dock${composerAtTop ? ' is-at-top' : ''}`}
          onSubmit={onSubmit}
        >
          <div className="daily-composer-row">
            {sessionUid && (
              <AvatarImage
                src={avatarUidUrl(sessionUid)}
                seed={sessionUid}
                ringUid={sessionUid}
                showRing
                ringWrapClassName="daily-composer-avatar-wrap"
                alt={userName ?? ''}
                className="avatar-img avatar-md daily-composer-avatar"
                width={38}
                height={38}
              />
            )}

            <div className={`daily-input-shell${isMultiline ? ' is-multiline' : ''}`}>
              <textarea
                ref={textareaRef}
                rows={1}
                className="daily-composer-textarea"
                value={draft}
                placeholder={t('comment.placeholder')}
                onChange={(e) => {
                  setDraft(e.target.value)
                  if (submitError) setSubmitError('')
                }}
                onKeyDown={handleComposerKeyDown}
              />
            </div>

            <button
              type="submit"
              className="btn-ink daily-send-btn"
              disabled={!draft.trim() || submitting}
            >
              {submitting && <span className="loading-spinner" aria-hidden="true" />}
              {submitting ? t('comment.submitting') : t('comment.submit')}
            </button>
          </div>
          {submitError && <p className="daily-composer-err">{submitError}</p>}
        </form>
      )}
    </div>
  )
}

export default CommentThread
