import { Link } from '../context/RouterContext'
import { avatarUidUrl } from '../utils/formatters'
import AvatarImage from './AvatarImage'

export type RankingBarItem = {
  uid?: number
  name?: string
  value?: number
  rank?: number
}

type RankingBarsProps = {
  items: RankingBarItem[]
  highlightUid?: number
}

const toNumber = (val?: number) => (Number.isFinite(val) ? Number(val) : 0)

export function RankingBars({ items, highlightUid }: RankingBarsProps) {
  const max = Math.max(...items.map((item) => toNumber(item.value)), 1)

  return (
    <div className="ranking-bars-list stagger-rows">
      {items.map((item, index) => {
        const rank = item.rank ?? index + 1
        const val = toNumber(item.value)
        const percent = Math.round((val / max) * 100)
        const displayName = item.name ?? (item.uid ? `#${item.uid}` : '-')
        const isMe = Boolean(highlightUid && item.uid === highlightUid)

        return (
          <div
            key={`${item.uid ?? 'row'}-${rank}-${index}`}
            className="ranking-bar-row stagger-item"
            style={
              isMe
                ? {
                    background:
                      'linear-gradient(100deg, var(--me-grad-start) 0%, var(--me-grad-mid) 48%, var(--me-grad-end) 100%)',
                  }
                : undefined
            }
          >
            <span className={`rank-circle${rank === 1 ? ' is-top' : ''}`}>{rank}</span>

            <div className="table-player-cell">
              <AvatarImage
                src={item.uid ? avatarUidUrl(item.uid) : undefined}
                seed={item.uid ?? displayName}
                alt={displayName}
                className="avatar-img avatar-sm"
                width={28}
                height={28}
              />
              {item.uid ? (
                <Link href={`/player/${item.uid}`} style={{ fontWeight: 500 }}>
                  {displayName}
                </Link>
              ) : (
                <span>{displayName}</span>
              )}
            </div>

            <div className="ranking-bar-track" aria-hidden="true">
              <div className="ranking-bar-fill" style={{ inlineSize: `${percent}%` }} />
            </div>

            <strong className="num" style={{ textAlign: 'right', color: 'var(--ink-900)' }}>
              {val.toLocaleString()}
            </strong>
          </div>
        )
      })}
    </div>
  )
}

export default RankingBars
