import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { getSession, type PackBase } from '../network/api'
import { useI18n } from '../i18n'
import { useAuth } from '../context/AuthContext'
import { useDialog } from '../context/DialogContext'
import { useToast } from '../context/ToastContext'
import { Link } from '../context/RouterContext'
import { avatarUidUrl } from '../utils/formatters'
import { ct } from '../utils/clarityText'
import AvatarImage from './AvatarImage'
import LoadMoreButton from './LoadMoreButton'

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

const formatTime = (ts?: number) => {
  if (!ts) return ''
  const date = new Date(ts * 1000)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

export function CommentThread({
  fetchComments,
  submitComment,
  deleteComment,
  resetKey,
}: CommentThreadProps) {
  const { lang, t } = useI18n()
  const { uid: sessionUid, userName, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const [comments, setComments] = useState<CommentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()
  const [draft, setDraft] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [deletingTid, setDeletingTid] = useState<number | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const reqTokenRef = useRef(0)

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

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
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
      toast(t('comment.submit'))
    } catch (err) {
      console.error(err)
      setSubmitError(t('comment.error.post'))
    } finally {
      setSubmitting(false)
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
    <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <form className="comment-composer" onSubmit={onSubmit}>
        {sessionUid && (
          <AvatarImage
            src={avatarUidUrl(sessionUid)}
            seed={sessionUid}
            alt={userName ?? ''}
            className="avatar-img avatar-md"
            width={38}
            height={38}
          />
        )}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <textarea
            className="clarity-textarea"
            value={draft}
            placeholder={t('comment.placeholder')}
            onChange={(e) => {
              setDraft(e.target.value)
              if (submitError) setSubmitError('')
            }}
            rows={3}
          />
          {submitError && <p className="dlg-err">{submitError}</p>}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span className="form-hint">
              {sessionUid ? t('comment.currentUser', { uid: sessionUid }) : t('comment.label')}
            </span>
            <button type="submit" className="btn-ink btn-sm" disabled={submitting}>
              {submitting && <span className="loading-spinner" aria-hidden="true" />}
              {submitting ? t('comment.submitting') : t('comment.submit')}
            </button>
          </div>
        </div>
      </form>

      {error && <div className="clarity-notice is-error">{error}</div>}
      {deleteError && <div className="clarity-notice is-error">{deleteError}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {[1, 2, 3].map((k) => (
            <div key={k} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div className="skel-block" style={{ inlineSize: 38, blockSize: 38, flex: 'none' }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="skel-block" style={{ inlineSize: '36%', blockSize: 13 }} />
                <div className="skel-block" style={{ inlineSize: '82%', blockSize: 13 }} />
              </div>
            </div>
          ))}
        </div>
      ) : comments.length === 0 && !error ? (
        <p style={{ textAlign: 'center', color: 'var(--ink-400)', paddingBlock: 18 }}>
          {t('comment.empty')}
        </p>
      ) : (
        <div>
          {comments.map((item) => (
            <div className="comment-item" key={`${item.tid}-${item.time}`}>
              <AvatarImage
                src={item.uid ? avatarUidUrl(item.uid) : undefined}
                seed={item.uid || item.name}
                alt={item.name}
                className="avatar-img avatar-md"
                width={38}
                height={38}
              />
              <div style={{ minInlineSize: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {item.uid ? (
                    <Link
                      href={`/player/${item.uid}`}
                      style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--ink-900)' }}
                    >
                      {item.name || t('comment.user.unknown')}
                    </Link>
                  ) : (
                    <strong style={{ fontSize: 13.5 }}>{item.name || t('comment.user.unknown')}</strong>
                  )}
                  {item.num !== undefined && (
                    <span className="pill-tag mono">#{item.num}</span>
                  )}
                  <span style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                    {formatTime(item.time)}
                  </span>
                  {sessionUid === item.uid && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ marginInlineStart: 'auto', fontSize: 12 }}
                      onClick={() => handleDelete(item.tid)}
                      disabled={deletingTid === item.tid}
                    >
                      {deletingTid === item.tid ? t('comment.deleting') : t('comment.delete')}
                    </button>
                  )}
                </div>
                <p
                  style={{
                    marginBlockStart: 6,
                    color: 'var(--ink-700)',
                    lineHeight: 1.65,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {item.content}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {hasMore && (
        <LoadMoreButton
          label={t('comment.loadMore')}
          loadingLabel={t('comment.loading')}
          loading={loadingMore}
          onClick={() => loadComments(false, next)}
        />
      )}
    </div>
  )
}

export default CommentThread
