import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchGlobalRank, type RespGlobalRankItem } from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { avatarUidUrl } from '../utils/formatters'
import { MODE_OPTIONS } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'
import LoadMoreButton from '../components/LoadMoreButton'
import { TableSkeletonRows } from '../components/Skeletons'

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

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('rank.title')}</h1>
            <p className="page-head-sub">{t('rank.desc')}</p>
          </div>
          <span className="pill-tag num">
            {error ? error : t('rank.table.showing', { count: rows.length })}
          </span>
        </div>

        <div className="subtabs-line">
          <div className="subtabs-row" role="tablist">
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
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {MODE_OPTIONS.map((m) => (
            <button
              key={m.value}
              type="button"
              className="chip"
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
            >
              {t(m.key)}
            </button>
          ))}
        </div>
      </section>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        <div className="table-scroll">
          <table className="clarity-spaced-table">
            <thead>
              <tr>
                <th style={{ inlineSize: 64 }}>#</th>
                <th>{t('rank.table.player')}</th>
                <th className="is-num" style={{ inlineSize: 130 }}>
                  {rankType === 'mm' ? t('rank.table.score.mm') : t('rank.table.score.exp')}
                </th>
                <th className="is-num" style={{ inlineSize: 84 }}>{t('player.stat.level')}</th>
                <th className="is-num" style={{ inlineSize: 96 }}>{t('player.stat.playcount')}</th>
                <th className="is-num" style={{ inlineSize: 96 }}>{t('player.stat.acc')}</th>
                <th className="is-num" style={{ inlineSize: 96 }}>{t('player.stat.combo')}</th>
              </tr>
            </thead>
            <tbody className={!loading ? 'stagger-rows' : undefined}>
              {loading ? (
                <TableSkeletonRows rows={10} cols={7} />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28, borderRadius: 16 }}>
                    {t('rank.table.empty')}
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isMe = Boolean(sessionUid && row.uid === sessionUid)
                  const accText =
                    row.acc !== undefined && Number.isFinite(row.acc)
                      ? `${row.acc.toFixed(2)}%`
                      : '—'
                  return (
                    <tr
                      key={`${row.rank}-${row.uid}`}
                      className={`${isMe ? 'is-me ' : ''}stagger-item`}
                    >
                      <td>
                        <span className={`rank-circle${row.rank === 1 ? ' is-top' : ''}`}>
                          {row.rank}
                        </span>
                      </td>
                      <td>
                        <div className="table-player-cell">
                          <AvatarImage
                            src={avatarUidUrl(row.uid)}
                            seed={row.uid}
                            alt={row.username}
                            className="avatar-img avatar-sm"
                            width={28}
                            height={28}
                          />
                          <Link href={`/player/${row.uid}`}>
                            {row.username || `${t('rank.table.player')} ${row.uid}`}
                          </Link>
                        </div>
                      </td>
                      <td className="is-num table-score-val">
                        {row.value.toLocaleString()}
                      </td>
                      <td className="is-num">{row.level ?? '—'}</td>
                      <td className="is-num">
                        {row.playcount !== undefined ? row.playcount.toLocaleString() : '—'}
                      </td>
                      <td className="is-num">{accText}</td>
                      <td className="is-num">
                        {row.combo !== undefined ? row.combo.toLocaleString() : '—'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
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
