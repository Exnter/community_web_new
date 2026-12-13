export function BeatmapSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="beatmap-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bm-skeleton">
          <div className="skel-block bm-skeleton-thumb" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div className="skel-block" style={{ inlineSize: '68%', blockSize: 15 }} />
            <div className="skel-block" style={{ inlineSize: '46%', blockSize: 12 }} />
            <div style={{ display: 'flex', gap: 6, marginBlockStart: 4 }}>
              <div className="skel-block" style={{ inlineSize: 48, blockSize: 18 }} />
              <div className="skel-block" style={{ inlineSize: 42, blockSize: 18 }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function CardSkeletonGrid3({ count = 6 }: { count?: number }) {
  return (
    <div className="news-grid-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="news-skeleton">
          <div className="skel-block news-skeleton-media" />
          <div className="news-skeleton-body">
            <div className="skel-block" style={{ inlineSize: '80%', blockSize: 15 }} />
            <div className="skel-block" style={{ inlineSize: '48%', blockSize: 11, marginBlockStart: 4 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function TableSkeletonRows({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} aria-hidden="true">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx}>
              <div
                className="skel-block"
                style={{
                  inlineSize: cIdx === 0 ? 28 : cIdx === 1 ? 140 : 64,
                  blockSize: cIdx === 0 ? 26 : 14,
                  marginInlineStart: cIdx >= 2 ? 'auto' : undefined,
                }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

export function RankBoardSkeletonRows({ rows = 10, cols = 7 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => {
        const isTop3 = rIdx < 3
        return (
          <div
            key={rIdx}
            className={`rank-row is-skeleton${isTop3 ? ' is-top3' : ''}`}
            aria-hidden="true"
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div key={cIdx} className={`rank-cell-col${cIdx >= 2 ? ' is-num' : ''}`}>
                <div
                  className="skel-block"
                  style={{
                    inlineSize: cIdx === 0 ? (isTop3 ? 30 : 26) : cIdx === 1 ? (isTop3 ? 168 : 136) : 64,
                    blockSize: cIdx === 0 ? (isTop3 ? 30 : 26) : isTop3 ? 16 : 14,
                    borderRadius: cIdx === 0 ? '50%' : undefined,
                    marginInlineStart: cIdx >= 2 ? 'auto' : undefined,
                  }}
                />
              </div>
            ))}
          </div>
        )
      })}
    </>
  )
}

export function PageLoadingFallback() {
  return (
    <div
      className="container-page"
      style={{ paddingBlock: 'var(--sp-7)', minBlockSize: '42vh' }}
      aria-busy="true"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxInlineSize: 520 }}>
        <div className="skel-block" style={{ inlineSize: '36%', blockSize: 22 }} />
        <div className="skel-block" style={{ inlineSize: '82%', blockSize: 14 }} />
        <div className="skel-block" style={{ inlineSize: '64%', blockSize: 14 }} />
      </div>
    </div>
  )
}
