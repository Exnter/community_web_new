import { useEffect, useMemo, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { getJson, getSession, togglePlayerFriend } from '../../network/api'
import { avatarUrl } from '../../utils/formatters'
import { asString as s, asArray, num } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { isRedName } from '../../utils/profile'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type FriendData = { items: Rec[]; next: number; hasMore: boolean }
const FALLBACK: FriendData = { items: [], next: 0, hasMore: false }

const extractTargetUid = (item: Rec): number => {
  const u: Rec = (item.user ?? item.to_user ?? item) as Rec
  return num(item.uid ?? item.user_id ?? u.id, 0)
}

const isMutualFriend = (item: Rec, u: Rec): boolean => {
  const ft = num(item.friend ?? item.friend_type ?? item.friendType ?? item.type ?? u.friend, 0)
  return ft === 2 || Boolean(item.mutual || item.both || u.mutual)
}

export default function FriendList() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid: myUid, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const [cursors, setCursors] = useState<number[]>([0])
  const [removedUids, setRemovedUids] = useState<Set<number>>(() => new Set())
  const [busyUid, setBusyUid] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const accountEpochRef = useRef(0)
  const busyUidRef = useRef<number | null>(null)
  const from = cursors[cursors.length - 1]
  const page = cursors.length

  useEffect(() => {
    document.title = `${vt(lang, 'friends.title')} · Malody V`
  }, [lang])

  useEffect(() => {
    accountEpochRef.current += 1
    busyUidRef.current = null
    setBusyUid(null)
    setCursors([0])
    setRemovedUids(new Set())
    setQuery('')
  }, [isLoggedIn, myUid])

  useEffect(() => {
    setRemovedUids(new Set())
  }, [from])

  const { data, loading } = useLoad<FriendData>(
    async () => {
      if (!isLoggedIn || !myUid || myUid <= 1) return FALLBACK
      const res = (await getJson<Rec>('/player/friend', { params: { from } })) as Rec
      const d: Rec = (res ?? {}) as Rec
      const items = asArray<Rec>(d.data ?? d.list ?? d.items ?? res)
      return {
        items,
        next: num(d.next, 0),
        hasMore: Boolean(d.hasMore),
      }
    },
    [from, isLoggedIn, myUid],
    FALLBACK,
  )

  const displayItems = useMemo(
    () => data.items.filter((item) => !removedUids.has(extractTargetUid(item))),
    [data.items, removedUids],
  )

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return displayItems
    return displayItems.filter((item) => {
      const u: Rec = (item.user ?? item.to_user ?? item) as Rec
      const uid = extractTargetUid(item)
      const name = (s(u.username ?? item.username) || '').toLowerCase()
      return name.includes(q) || String(uid).includes(q)
    })
  }, [displayItems, query])

  const handleRemoveFriend = async (targetUid: number, name: string) => {
    if (targetUid <= 1 || targetUid === myUid || busyUidRef.current !== null) return
    const expectedUid = getSession()?.uid
    const epoch = accountEpochRef.current
    const ok = await confirm({
      title: ct(lang, 'player.friend.removeConfirmTitle'),
      message: ct(lang, 'player.friend.removeConfirmBody').replace('{{name}}', name),
      confirmLabel: ct(lang, 'player.friend.removeAction'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok || epoch !== accountEpochRef.current) return

    const currentSession = getSession()
    if (!currentSession || currentSession.uid <= 1 || currentSession.uid !== expectedUid) {
      toast(t('Operation failed'), 'error')
      return
    }

    busyUidRef.current = targetUid
    setBusyUid(targetUid)
    try {
      const resp = await togglePlayerFriend(targetUid)
      if (epoch !== accountEpochRef.current) return
      const code = resp && typeof resp === 'object' ? resp.code : -1
      if (code !== 0 && code !== 1 && code !== 2) {
        toast(t('Operation failed'), 'error')
        return
      }
      if (code === 0) {
        setRemovedUids((prev) => new Set(prev).add(targetUid))
        toast(ct(lang, 'player.friend.removed'), 'success')
      } else {
        toast(ct(lang, 'player.friend.added'), 'success')
      }
    } catch {
      if (epoch === accountEpochRef.current) toast(t('Operation failed'), 'error')
    } finally {
      if (epoch === accountEpochRef.current) {
        busyUidRef.current = null
        setBusyUid(null)
      }
    }
  }

  const canNext = Boolean(data.hasMore && data.next > 0 && data.next !== from)
  const goNext = () => {
    if (canNext) {
      setQuery('')
      setCursors((c) => [...c, data.next])
    }
  }
  const goPrev = () => {
    if (cursors.length > 1) {
      setQuery('')
      setCursors((c) => c.slice(0, -1))
    }
  }

  const showSignInGate = !isLoggedIn

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={myUid ? `/accounts/user/${myUid}` : '/'}
            fallbackLabel={vt(lang, 'notify.page.backProfile')}
          />
          {isLoggedIn && (
            <Link href="/talk/user" className="btn-white btn-sm">
              {vt(lang, 'bell.inbox')}
            </Link>
          )}
        </div>

        <div className="page-head-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1>{vt(lang, 'friends.title')}</h1>
              {!showSignInGate && !loading && displayItems.length > 0 && (
                <span className="pill-tag mono num">{displayItems.length}</span>
              )}
            </div>
            <p className="page-head-sub">{vt(lang, 'friends.sub')}</p>
          </div>

          {!showSignInGate && !loading && (displayItems.length > 3 || query.trim().length > 0) && (
            <div className="v3-friend-search">
              <input
                type="search"
                className="clarity-field-control"
                value={query}
                placeholder={vt(lang, 'friends.search')}
                aria-label={vt(lang, 'friends.search')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
        </div>
      </section>

      <section className="section-block">
        {showSignInGate ? (
          <div className="empty-state">
            <p>{vt(lang, 'friends.login')}</p>
            <button
              type="button"
              className="btn-ink btn-sm"
              style={{ marginBlockStart: 12 }}
              onClick={() => openAuth('signin')}
            >
              {t('topbar.signIn')}
            </button>
          </div>
        ) : loading ? (
          <div className="v3-player-grid" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="v3-player-tile">
                <div className="skel-block" style={{ inlineSize: 42, blockSize: 42, borderRadius: '50%' }} />
                <div className="skel-block" style={{ inlineSize: '52%', blockSize: 15 }} />
              </div>
            ))}
          </div>
        ) : displayItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'friends.empty')}</p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'friends.noMatch')}</p>
            {query.trim() && (
              <button
                type="button"
                className="btn-white btn-sm"
                style={{ marginBlockStart: 10 }}
                onClick={() => setQuery('')}
              >
                {ct(lang, 'player.edit.birth.clear')}
              </button>
            )}
          </div>
        ) : (
          <div className="v3-player-grid">
            {filteredItems.map((item: Rec, i: number) => {
              const u: Rec = (item.user ?? item.to_user ?? item) as Rec
              const targetUid = extractTargetUid(item)
              const name = s(u.username ?? item.username) || `UID ${targetUid}`
              const red = isRedName(u) || isRedName(item)
              const mutual = isMutualFriend(item, u)
              const rawRing = item.ring ?? u.ring
              const explicitRing =
                rawRing !== undefined && rawRing !== null && typeof rawRing !== 'boolean' && rawRing !== ''
                  ? num(rawRing, 0)
                  : undefined
              const isBusy = busyUid === targetUid

              return (
                <div className="v3-player-tile" key={`${targetUid}-${i}`}>
                  <Link href={`/player/${targetUid}`} className="v3-player-tile-link">
                    <AvatarImage
                      src={avatarUrl(s(u.avatar), targetUid, 64)}
                      seed={targetUid || name}
                      ringUid={targetUid}
                      ring={explicitRing}
                      showRing
                      hydrateRing
                      alt={name}
                      width={42}
                      height={42}
                      className="avatar-img"
                    />
                    <div className="v3-player-tile-meta">
                      <div className="v3-player-tile-head">
                        <span className={`v3-player-tile-name${red ? ' is-red-name' : ''}`}>
                          {name}
                        </span>
                        {mutual && (
                          <span className="pill-tag v3-friend-mutual-pill">
                            {vt(lang, 'friends.mutual')}
                          </span>
                        )}
                      </div>
                      {targetUid > 0 && (
                        <span className="v3-player-tile-sub mono num">UID {targetUid}</span>
                      )}
                    </div>
                  </Link>
                  {targetUid > 1 && myUid !== targetUid && (
                    <div className="v3-friend-actions" data-stop-row-click="true">
                      {Boolean(myUid && myUid > 1) && (
                        <Link
                          href={`/talk/user/${targetUid}/${myUid}`}
                          className="btn-white btn-sm friend-msg-btn"
                          data-stop-row-click="true"
                        >
                          {vt(lang, 'friends.message')}
                        </Link>
                      )}
                      <button
                        type="button"
                        className="btn-ghost btn-sm v3-friend-remove-btn"
                        disabled={isBusy}
                        title={vt(lang, 'friends.remove')}
                        aria-label={`${vt(lang, 'friends.remove')} ${name}`}
                        onClick={() => void handleRemoveFriend(targetUid, name)}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                          <path
                            d="M4 4l8 8M12 4l-8 8"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {(page > 1 || canNext) && !loading && (
          <div className="v3-pager">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page <= 1}
              onClick={goPrev}
            >
              {vt(lang, 'talk.inbox.prev')}
            </button>
            <span className="v3-pager-info num">{page}</span>
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={!canNext}
              onClick={goNext}
            >
              {vt(lang, 'talk.inbox.next')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
