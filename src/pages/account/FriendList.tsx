import { useEffect, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { getJson } from '../../network/api'
import { avatarUrl } from '../../utils/formatters'
import { asString as s, asArray, num } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'

type FriendData = { items: Rec[]; next: number; hasMore: boolean }
const FALLBACK: FriendData = { items: [], next: 0, hasMore: false }

export default function FriendList() {
  const { lang } = useI18n()
  const { isLoggedIn, uid: myUid } = useAuth()
  const [cursors, setCursors] = useState<number[]>([0])
  const from = cursors[cursors.length - 1]
  const page = cursors.length

  useEffect(() => {
    document.title = `${vt(lang, 'friends.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<FriendData>(
    async () => {
      if (!isLoggedIn) return FALLBACK
      const res = (await getJson<Rec>('/player/friend', { params: { from } })) as Rec
      const d: Rec = (res ?? {}) as Rec
      const items = asArray<Rec>(d.data ?? d.list ?? d.items ?? res)
      return {
        items,
        next: num(d.next, 0),
        hasMore: Boolean(d.hasMore),
      }
    },
    [from, isLoggedIn],
    FALLBACK,
  )

  const displayItems: Rec[] = data.items

  const goNext = () => {
    if (data.hasMore && data.next > 0) setCursors((c) => [...c, data.next])
  }
  const goPrev = () => {
    if (cursors.length > 1) setCursors((c) => c.slice(0, -1))
  }

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={myUid ? `/accounts/user/${myUid}` : '/'}
            fallbackLabel={vt(lang, 'notify.page.backProfile')}
          />
          <Link href="/talk/user" className="btn-white btn-sm">
            {vt(lang, 'bell.inbox')}
          </Link>
        </div>

        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'friends.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'friends.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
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
        ) : (
          <div className="v3-player-grid">
            {displayItems.map((item: Rec, i: number) => {
              const u: Rec = (item.user ?? item.to_user ?? item) as Rec
              const targetUid = num(item.uid ?? item.user_id ?? u.id, 0)
              const name = s(u.username ?? item.username) || `UID ${targetUid}`
              return (
                <div className="v3-player-tile" key={`${targetUid}-${i}`}>
                  <Link href={`/accounts/user/${targetUid}`} className="v3-player-tile-link">
                    <AvatarImage
                      src={avatarUrl(s(u.avatar), targetUid, 64)}
                      seed={targetUid || name}
                      alt={name}
                      width={42}
                      height={42}
                      className="avatar-img"
                    />
                    <span className="v3-player-tile-name">{name}</span>
                  </Link>
                  {myUid && targetUid > 0 && myUid !== targetUid && (
                    <Link
                      href={`/talk/user/${targetUid}/${myUid}`}
                      className="btn-white btn-sm friend-msg-btn"
                      data-stop-row-click="true"
                    >
                      {vt(lang, 'friends.message')}
                    </Link>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {(page > 1 || data.hasMore) && !loading && (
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
              disabled={!data.hasMore}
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
