import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchGlobalRank, type RespGlobalRankItem } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { avatarUidUrl } from '../../utils/formatters'
import { MODE_OPTIONS } from '../../utils/clarityText'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import AvatarImage from '../../components/AvatarImage'
import LoadMoreButton from '../../components/LoadMoreButton'
import ModeIcon from '../../components/ModeIcon'
import { RankBoardSkeletonRows } from '../../components/Skeletons'
import { SubtabsBar } from '../../components/SubtabsBar'

type RankType = 'exp' | 'mm'

const parseInitial = (search: string): { rankType: RankType; mode: number } => {
  const params = new URLSearchParams(search)
  const typeParam = params.get('type')
  const modeRaw = params.get('mode')
  const parsedMode = modeRaw !== null && modeRaw !== '' ? Number(modeRaw) : 0
  return {
    rankType: typeParam === 'mm' ? 'mm' : 'exp',
    mode: MODE_OPTIONS.some((m) => m.value === parsedMode) ? parsedMode : 0,
  }
}

export function PlayerRankPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const { uid: sessionUid } = useAuth()

  const [rankType, setRankType] = useState<RankType>(() => parseInitial(location.search).rankType)
  const [mode, setMode] = useState<number>(() => parseInitial(location.search).mode)
  const [rows, setRows] = useState<RespGlobalRankItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState<number | undefined>()

  const reqTokenRef = useRef(0)

  useEffect(() => {
    document.title = `${t('rank.title')} · Malody V`
  }, [t])

  useEffect(() => {
    const parsed = parseInitial(location.search)
    setRankType(parsed.rankType)
    setMode(parsed.mode)
  }, [location.search])

  const loadRank = useCallback(
    async (reset: boolean, targetType: RankType, targetMode: number, cursor?: number) => {
      const token = ++reqTokenRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)
      setError('')

      try {
        const resp = await fetchGlobalRank({
          mm: targetType === 'mm' ? 1 : 0,
          mode: targetMode,
          from: reset ? 0 : (cursor ?? 0),
          ver: 0,
        })
        if (token !== reqTokenRef.current) return
        if (resp.code !== 0 || !resp.data) {
          setError(t('rank.error.fetch'))
          if (reset) setRows([])
          setHasMore(false)
          setNext(undefined)
          return
        }
        seedPlayerBanners(resp.data)
        setRows((prev) => (reset ? resp.data! : [...prev, ...resp.data!]))
        setHasMore(Boolean(resp.hasMore))
        setNext(resp.next)
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        setError(t('rank.error.network'))
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else setLoadingMore(false)
        }
      }
    },
    [t]
  )

  useEffect(() => {
    loadRank(true, rankType, mode)
  }, [loadRank, mode, rankType])

  const top3Uids = useMemo(
    () =>
      rows
        .filter((row, idx) => (row.rank ?? idx + 1) <= 3)
        .slice(0, 3)
        .map((row) => row.uid),
    [rows]
  )

  const {
    getRowBannerState,
    handleRowPointerEnter,
    handleRowPointerLeave,
    markBannerLoaded,
    markBannerFailed,
  } = usePlayerBanners(top3Uids, 220)

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('rank.title')}</h1>
            <p className="page-head-sub">{t('rank.desc')}</p>
          </div>
        </div>

        <SubtabsBar activeKey={rankType}>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={rankType === 'exp'}
            onClick={() => setRankType('exp')}
          >
            {t('rank.table.score.exp')}
          </button>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={rankType === 'mm'}
            onClick={() => setRankType('mm')}
          >
            {t('rank.table.score.mm')}
          </button>
        </SubtabsBar>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {MODE_OPTIONS.map((m) => (
            <button
              key={m.value}
              type="button"
              className="chip"
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
            >
              <ModeIcon mode={m.value} size={14} />
              {t(m.key)}
            </button>
          ))}
        </div>
      </section>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        <div className="table-scroll">
          <div className="rank-board rank-board-global" role="table" aria-label={t('rank.title')}>
            <div className="rank-board-head" role="row">
              <div className="rank-head-col" role="columnheader">#</div>
              <div className="rank-head-col" role="columnheader">{t('rank.table.player')}</div>
              <div className="rank-head-col is-num" role="columnheader">
                {rankType === 'mm' ? t('rank.table.score.mm') : t('rank.table.score.exp')}
              </div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.level')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.playcount')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.acc')}</div>
              <div className="rank-head-col is-num" role="columnheader">{t('player.stat.combo')}</div>
            </div>

            <div className={`rank-board-body${!loading ? ' stagger-rows' : ''}`} role="rowgroup">
              {loading ? (
                <RankBoardSkeletonRows rows={10} cols={7} />
              ) : rows.length === 0 ? (
                <div className="rank-board-empty">{t('rank.table.empty')}</div>
              ) : (
                rows.map((row, idx) => {
                  const rankNo = row.rank ?? idx + 1
                  const isTop3 = rankNo <= 3
                  const isMe = Boolean(sessionUid && row.uid === sessionUid)
                  const banner = getRowBannerState(row.uid, isTop3)
                  const accText =
                    row.acc !== undefined && Number.isFinite(row.acc)
                      ? `${row.acc.toFixed(2)}%`
                      : '—'
                  return (
                    <div
                      key={`${row.rank}-${row.uid}`}
                      role="row"
                      data-rank={rankNo}
                      data-uid={row.uid}
                      className={[
                        'rank-row',
                        isTop3 ? 'is-top3' : '',
                        isMe ? 'is-me' : '',
                        banner.visible ? 'has-banner' : '',
                        'stagger-item',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onPointerEnter={(ev) => handleRowPointerEnter(row.uid, isTop3, ev.pointerType)}
                      onPointerLeave={() => handleRowPointerLeave(row.uid)}
                    >
                      {banner.url && (
                        <div
                          className={`rank-row-banner${banner.visible ? ' is-visible' : ''}`}
                          aria-hidden="true"
                        >
                          <img
                            src={banner.url}
                            alt=""
                            referrerPolicy="no-referrer"
                            onLoad={() => markBannerLoaded(banner.url!)}
                            onError={() => markBannerFailed(banner.url!)}
                          />
                        </div>
                      )}

                      <div className="rank-cell-col" role="cell">
                        <span
                          className={`rank-circle${rankNo === 1 ? ' is-top' : ''}${isTop3 ? ' is-podium' : ''}`}
                        >
                          {rankNo}
                        </span>
                      </div>

                      <div className="rank-cell-col" role="cell">
                        <div className="table-player-cell">
                          <AvatarImage
                            src={avatarUidUrl(row.uid)}
                            seed={row.uid}
                            alt={row.username}
                            className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                            width={isTop3 ? 52 : 28}
                            height={isTop3 ? 52 : 28}
                          />
                          <Link
                            href={`/player/${row.uid}`}
                            className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}
                          >
                            {row.username || `${t('rank.table.player')} ${row.uid}`}
                          </Link>
                        </div>
                      </div>

                      <div className="rank-cell-col is-num table-score-val" role="cell">
                        {Number.isFinite(row.value) ? row.value.toLocaleString() : '—'}
                      </div>
                      <div className="rank-cell-col is-num" role="cell">
                        {row.level ?? '—'}
                      </div>
                      <div className="rank-cell-col is-num" role="cell">
                        {typeof row.playcount === 'number' && Number.isFinite(row.playcount)
                          ? row.playcount.toLocaleString()
                          : '—'}
                      </div>
                      <div className="rank-cell-col is-num" role="cell">
                        {accText}
                      </div>
                      <div className="rank-cell-col is-num" role="cell">
                        {typeof row.combo === 'number' && Number.isFinite(row.combo)
                          ? row.combo.toLocaleString()
                          : '—'}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {hasMore && !loading && (
          <LoadMoreButton
            label={t('rank.table.loadMore')}
            loadingLabel={t('rank.table.loading')}
            loading={loadingMore}
            onClick={() => loadRank(false, rankType, mode, next)}
          />
        )}
      </section>
    </>
  )
}

export default PlayerRankPage
