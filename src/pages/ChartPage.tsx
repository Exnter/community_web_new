import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  addComment,
  clearChartRanking,
  deleteComment,
  donateChart,
  fetchChartDonateList,
  fetchChartInfo,
  fetchComments,
  fetchRankingFirst5,
  fetchRankingList,
  getSession,
  type RespChartDonate,
  type RespChartInfo,
  type RespRanking,
  type RespRankingFirst5,
  type RespRankingItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useDialog } from '../context/DialogContext'
import { useToast } from '../context/ToastContext'
import {
  avatarUidUrl,
  chartTypeBadge,
  coverUrl,
  modeLabel,
} from '../utils/formatters'
import { getOrgParam } from '../utils/locale'
import { isPublisher } from '../utils/auth'
import { ct } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'
import CommentThread from '../components/CommentThread'
import WikiViewer from '../components/WikiViewer'
import { TableSkeletonRows } from '../components/Skeletons'

type ChartTab = 'ranking' | 'comment' | 'donate' | 'wiki'
type RankSort = 'score' | 'combo' | 'acc'
type RankMod = 'all' | 'noMod' | 'noSpeed' | 'noModNoSpeed'

const RANK_GRADE_MAP: Record<number, number> = {
  0: 0,
  1: 5,
  2: 4,
  3: 3,
  4: 2,
  5: 1,
}

const MOD_FLAGS: Array<[number, string]> = [
  [1 << 0, 'Auto'],
  [1 << 1, 'Luck'],
  [1 << 2, 'Flip'],
  [1 << 3, 'Const'],
  [1 << 4, 'Dash'],
  [1 << 5, 'Rush'],
  [1 << 6, 'Hide'],
  [1 << 7, 'Origin'],
  [1 << 8, 'Slow'],
  [1 << 9, 'Death'],
  [1 << 10, 'Fair'],
  [1 << 11, 'Invert'],
]

const parseChartId = (pathname: string, search: string): number | undefined => {
  const match = pathname.match(/\/chart\/(\d+)/)
  if (match) return Number(match[1])
  const cid = new URLSearchParams(search).get('cid')
  if (!cid) return undefined
  const num = Number(cid)
  return Number.isFinite(num) ? num : undefined
}

const decodeMods = (mask?: number): string[] => {
  if (mask === undefined || mask === null) return []
  if (mask === 0) return ['No Mod']
  const list: string[] = []
  MOD_FLAGS.forEach(([bit, label]) => {
    if ((mask & bit) !== 0) list.push(label)
  })
  return list
}

const formatDuration = (sec?: number) => {
  if (!sec || !Number.isFinite(sec)) return '—'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const buildOrderMask = (sort: RankSort, mod: RankMod): number => {
  let order = 0
  if (sort === 'combo') order |= 1
  else if (sort === 'acc') order |= 2
  if (mod === 'noMod') order |= 4
  else if (mod === 'noSpeed') order |= 8
  else if (mod === 'noModNoSpeed') order |= 12
  return order
}

export function ChartPage() {
  const { lang, t } = useI18n()
  const { location } = useRouter()
  const { uid: sessionUid, groups, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const chartId = useMemo(
    () => parseChartId(location.pathname, location.search),
    [location.pathname, location.search]
  )
  const orgParam = useMemo(() => getOrgParam(lang), [lang])
  const prefersOrgTitle = orgParam === 1
  const canManageRanking = useMemo(() => isPublisher(groups), [groups])

  const [info, setInfo] = useState<RespChartInfo | undefined>()
  const [infoError, setInfoError] = useState('')
  const [loadingInfo, setLoadingInfo] = useState(false)

  const [first5, setFirst5] = useState<RespRankingFirst5 | undefined>()
  const [loadingFirst5, setLoadingFirst5] = useState(false)

  const [activeTab, setActiveTab] = useState<ChartTab>('ranking')

  const [pro, setPro] = useState<0 | 1>(0)
  const [rankSort, setRankSort] = useState<RankSort>('score')
  const [rankMod, setRankMod] = useState<RankMod>('all')
  const [ranking, setRanking] = useState<RespRanking | undefined>()
  const [loadingRanking, setLoadingRanking] = useState(false)
  const [rankingError, setRankingError] = useState('')
  const [clearingRank, setClearingRank] = useState(false)

  const [donates, setDonates] = useState<RespChartDonate[]>([])
  const [loadingDonate, setLoadingDonate] = useState(false)
  const [donateError, setDonateError] = useState('')
  const [donateAmount, setDonateAmount] = useState('10')
  const [donating, setDonating] = useState(false)

  useEffect(() => {
    if (!chartId || Number.isNaN(chartId)) {
      setInfoError(t('chart.error.missingId'))
      return
    }
    let cancelled = false
    setLoadingInfo(true)
    setLoadingFirst5(true)
    setInfoError('')

    fetchChartInfo({ cid: chartId, org: orgParam })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setInfoError(t('chart.error.load'))
          setInfo(undefined)
        } else {
          setInfo(resp)
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setInfoError(t('chart.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoadingInfo(false)
      })

    fetchRankingFirst5({ cid: chartId })
      .then((resp) => {
        if (!cancelled && resp.code === 0) setFirst5(resp)
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (!cancelled) setLoadingFirst5(false)
      })

    return () => {
      cancelled = true
    }
  }, [chartId, orgParam, t])

  const loadRanking = useCallback(async () => {
    if (!chartId) return
    setLoadingRanking(true)
    setRankingError('')
    try {
      const resp = await fetchRankingList({
        cid: chartId,
        pro,
        order: buildOrderMask(rankSort, rankMod),
      })
      if (resp.code !== 0) {
        setRankingError(t('chart.ranking.error'))
        setRanking(undefined)
        return
      }
      setRanking(resp)
    } catch (err) {
      console.error(err)
      setRankingError(t('chart.ranking.error'))
    } finally {
      setLoadingRanking(false)
    }
  }, [chartId, pro, rankMod, rankSort, t])

  useEffect(() => {
    loadRanking()
  }, [loadRanking])

  const loadDonateList = useCallback(async () => {
    if (!chartId) return
    setLoadingDonate(true)
    setDonateError('')
    try {
      const resp = await fetchChartDonateList({ cid: chartId })
      if (resp.code !== 0) {
        setDonateError(t('chart.donate.error'))
        setDonates([])
      } else {
        setDonates(resp.data ?? [])
      }
    } catch (err) {
      console.error(err)
      setDonateError(t('chart.donate.error'))
    } finally {
      setLoadingDonate(false)
    }
  }, [chartId, t])

  useEffect(() => {
    if (activeTab === 'donate') {
      loadDonateList()
    }
  }, [activeTab, loadDonateList])

  const handleCopyId = async () => {
    if (!chartId) return
    const text = `c${chartId}`
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    toast(`${t('common.copied')} · ${text}`)
  }

  const handleClearRanking = async () => {
    if (!chartId || clearingRank) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }
    const ok = await confirm({
      title: t('chart.ranking.clear'),
      message: t('chart.ranking.confirmClear'),
      confirmLabel: t('chart.ranking.clear'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return

    setClearingRank(true)
    try {
      const resp = await clearChartRanking({ cid: chartId })
      if (resp.code === -1000) {
        openAuth('signin')
        return
      }
      if (resp.code !== 0) {
        toast(t('chart.ranking.clearError'), 'error')
        return
      }
      toast(t('chart.ranking.clearSuccess'), 'success')
      loadRanking()
    } catch (err) {
      console.error(err)
      toast(t('chart.ranking.clearError'), 'error')
    } finally {
      setClearingRank(false)
    }
  }

  const handleDonateSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!chartId || donating) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }
    const gold = Number(donateAmount)
    if (!Number.isFinite(gold) || gold <= 0) {
      setDonateError(t('chart.donate.invalid'))
      return
    }
    setDonating(true)
    setDonateError('')
    try {
      const resp = await donateChart({ cid: chartId, gold })
      if (resp.code !== 0) {
        setDonateError(t('chart.donate.error'))
        return
      }
      setDonateAmount('10')
      toast(`${t('chart.donate.send')} · ${gold}g`, 'success')
      loadDonateList()
    } catch (err) {
      console.error(err)
      setDonateError(t('chart.donate.error'))
    } finally {
      setDonating(false)
    }
  }

  const formatRelTime = (ts?: number) => {
    if (!ts) return '—'
    const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - ts)
    const mins = Math.floor(diffSec / 60)
    if (mins <= 1) return t('chart.ranking.time.justNow')
    if (mins < 60) return t('chart.ranking.time.withinHour')
    const hours = Math.floor(mins / 60)
    if (hours < 24) return t('chart.ranking.time.withinDay')
    const days = Math.floor(hours / 24)
    if (days < 7) return t('chart.ranking.time.withinWeek')
    if (days < 30) return t('chart.ranking.time.withinMonth')
    return t('chart.ranking.time.days', { value: days })
  }

  const fetchChartCommentsCb = useCallback(
    (params: { from?: number }) => fetchComments({ cid: chartId ?? 0, from: params.from }),
    [chartId]
  )
  const submitChartCommentCb = useCallback(
    (content: string) => addComment({ cid: chartId ?? 0, content }),
    [chartId]
  )
  const deleteChartCommentCb = useCallback(
    (tid: number) => deleteComment({ tid }),
    []
  )

  const displayTitle =
    (prefersOrgTitle ? info?.titleOrg : info?.title) ||
    info?.title ||
    t('chart.placeholder.title')
  const displayArtist =
    (prefersOrgTitle ? info?.artistOrg : info?.artist) ||
    info?.artist ||
    t('chart.placeholder.artist')
  const typeBadge = chartTypeBadge(info?.type)
  const rankLevel = ranking?.meta?.level

  const totalVotes = (info?.like ?? 0) + (info?.dislike ?? 0)
  const hasRating = totalVotes >= 10
  const positivePct = hasRating ? Math.round(((info?.like ?? 0) / totalVotes) * 100) : 0
  const score5 = hasRating ? (((info?.like ?? 0) / totalVotes) * 5).toFixed(1) : '--'

  const rows: RespRankingItem[] = ranking?.data ?? []
  const top1 = rows[0]

  const first5Slots = [
    { key: 'first3', level: 2, data: first5?.first3, label: 'Judge C' },
    { key: 'first4', level: 3, data: first5?.first4, label: 'Judge D' },
    { key: 'first5', level: 4, data: first5?.first5, label: 'Judge E' },
  ]

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <Link
            href={info?.sid ? `/song/${info.sid}` : '/all_chart'}
            className="btn-ghost"
          >
            ← {info?.sid ? t('song.eyebrow') : t('nav.charts')}
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {chartId && (
              <span className="mono" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                /chart/{chartId}
              </span>
            )}
            {chartId && (
              <Link href={`/chart/${chartId}/edit`} className="btn-white btn-sm">
                {t('chart.edit.open')}
              </Link>
            )}
          </div>
        </div>

        {infoError ? (
          <div className="clarity-notice is-error">{infoError}</div>
        ) : (
          <div className="detail-hero-card">
            <div className="detail-banner-strip">
              <img
                src={coverUrl(info?.cover)}
                alt={displayTitle}
                referrerPolicy="no-referrer"
              />
              <div className="detail-banner-scrim">
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {chartId && (
                    <button
                      type="button"
                      className="pill-tag is-ink is-clickable mono"
                      onClick={handleCopyId}
                    >
                      c{chartId}
                    </button>
                  )}
                  <span className="pill-tag">{modeLabel(info?.mode)}</span>
                  {typeBadge && (
                    <span className={`pill-tag${info?.type === 2 ? ' is-ink' : ''}`}>
                      {typeBadge.label}
                    </span>
                  )}
                  {info?.freeStyle === 1 && (
                    <span className="pill-tag">{t('charts.badge.freestyle')}</span>
                  )}
                </div>
                {rankLevel !== undefined && (
                  <span className="pill-tag is-ink mono num">Lv.{rankLevel}</span>
                )}
              </div>
            </div>

            <div className="detail-hero-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {loadingInfo ? (
                  <>
                    <div className="skel-block" style={{ inlineSize: '60%', blockSize: 28 }} />
                    <div className="skel-block" style={{ inlineSize: '42%', blockSize: 16 }} />
                  </>
                ) : (
                  <>
                    <div>
                      <h1 style={{ fontSize: 'clamp(22px, 3vw, 30px)' }}>{displayTitle}</h1>
                      <p style={{ fontSize: 14.5, color: 'var(--ink-500)', marginBlockStart: 4 }}>
                        {displayArtist} · {info?.version || t('chart.placeholder.version')}
                      </p>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', fontSize: 13, color: 'var(--ink-500)' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        <AvatarImage
                          src={info?.uid ? avatarUidUrl(info.uid) : undefined}
                          seed={info?.uid ?? info?.creator}
                          alt={info?.creator ?? ''}
                          className="avatar-img avatar-sm"
                          width={28}
                          height={28}
                        />
                        <span>
                          {t('chart.meta.creator')}{' '}
                          {info?.uid ? (
                            <Link href={`/player/${info.uid}`} style={{ fontWeight: 600, color: 'var(--ink-900)' }}>
                              {info.creator || `UID ${info.uid}`}
                            </Link>
                          ) : (
                            <strong style={{ color: 'var(--ink-900)' }}>
                              {info?.creator || t('chart.placeholder.creator')}
                            </strong>
                          )}
                        </span>
                      </div>

                      {(info?.publisher || info?.publisherId) && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                          <AvatarImage
                            src={info.publisherId ? avatarUidUrl(info.publisherId) : undefined}
                            seed={info.publisherId ?? info.publisher}
                            alt={info.publisher ?? ''}
                            className="avatar-img avatar-sm"
                            width={28}
                            height={28}
                          />
                          <span>
                            {t('chart.meta.publisher')}{' '}
                            {info.publisherId ? (
                              <Link href={`/player/${info.publisherId}`} style={{ fontWeight: 600, color: 'var(--ink-900)' }}>
                                {info.publisher || `UID ${info.publisherId}`}
                              </Link>
                            ) : (
                              <strong style={{ color: 'var(--ink-900)' }}>{info.publisher}</strong>
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="detail-meters">
                <div
                  className="mono num"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--ink-500)',
                    paddingBlockEnd: 6,
                    borderBlockEnd: '1px solid var(--hairline)',
                  }}
                >
                  <span>{formatDuration(info?.length)}</span>
                  <span>
                    {t('chart.meta.hot')} {(info?.hot ?? 0).toLocaleString()}
                  </span>
                  <span>{rankLevel !== undefined ? `Lv.${rankLevel}` : modeLabel(info?.mode)}</span>
                </div>

                <div className="meter-row">
                  <span>{t('chart.score.title')}</span>
                  <span className="meter-track">
                    <i style={{ inlineSize: hasRating ? `${positivePct}%` : '0%' }} />
                  </span>
                  <span className="mono num" style={{ textAlign: 'right' }}>
                    {hasRating ? `${score5} / 5` : '--'}
                  </span>
                </div>

                {hasRating && (
                  <div style={{ fontSize: 11.5, color: 'var(--ink-400)', textAlign: 'right' }}>
                    {t('chart.score.percent', { value: positivePct })}
                  </div>
                )}

                {rankLevel !== undefined && (
                  <div className="meter-row">
                    <span>Level</span>
                    <span className="meter-track">
                      <i style={{ inlineSize: `${Math.min(100, rankLevel * 2.5)}%` }} />
                    </span>
                    <span className="mono num" style={{ textAlign: 'right' }}>
                      Lv.{rankLevel}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* First Clear (First5) Section */}
      <section className="section-block" aria-label={t('chart.first5.title')}>
        <div className="section-bar">
          <h2>{t('chart.first5.title')}</h2>
        </div>

        <div className="first5-grid">
          {first5Slots.map((slot) =>
            loadingFirst5 ? (
              <div key={slot.key} className="first5-card" aria-hidden="true">
                <div className="skel-block" style={{ inlineSize: 44, blockSize: 44, flex: 'none' }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="skel-block" style={{ inlineSize: '58%', blockSize: 14 }} />
                  <div className="skel-block" style={{ inlineSize: '36%', blockSize: 11 }} />
                </div>
              </div>
            ) : slot.data ? (
              <Link key={slot.key} href={`/player/${slot.data.uid}`} className="first5-card">
                <AvatarImage
                  src={avatarUidUrl(slot.data.uid)}
                  seed={slot.data.uid}
                  alt={slot.data.username}
                  className="avatar-img avatar-lg"
                  width={48}
                  height={48}
                />
                <div style={{ minInlineSize: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span className={`judge-dot is-j${slot.level}`} />
                    <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {slot.data.username}
                    </strong>
                  </div>
                  <div className="num" style={{ fontSize: 12, color: 'var(--ink-400)', marginBlockStart: 3 }}>
                    {slot.label} · {new Date(slot.data.time * 1000).toLocaleDateString()}
                  </div>
                </div>
              </Link>
            ) : (
              <div key={slot.key} className="first5-card" style={{ opacity: 0.65 }}>
                <span className="avatar-img avatar-lg" aria-hidden="true" />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span className={`judge-dot is-j${slot.level}`} />
                    <strong style={{ fontSize: 14, color: 'var(--ink-500)' }}>
                      {t('chart.first5.vacant')}
                    </strong>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBlockStart: 2 }}>
                    {slot.label}
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      </section>

      {/* Main Content Subtabs */}
      <section className="section-block">
        <div className="subtabs-line">
          <div className="subtabs-row" role="tablist">
            {(
              [
                ['ranking', t('chart.tab.ranking')],
                ['comment', t('chart.tab.comment')],
                ['donate', t('chart.tab.donate')],
                ['wiki', t('chart.tab.wiki')],
              ] as Array<[ChartTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                className="subtab"
                aria-selected={activeTab === tabId}
                onClick={() => setActiveTab(tabId)}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'wiki' && chartId && (
            <Link href={`/wiki/?cid=${chartId}`} className="btn-ghost" style={{ paddingBlockEnd: 10 }}>
              {t('chart.wiki.viewFull')} →
            </Link>
          )}
        </div>

        {/* Tab 1: Ranking */}
        {activeTab === 'ranking' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="filter-bar">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={pro === 0}
                  onClick={() => setPro(0)}
                >
                  Default
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={pro === 1}
                  onClick={() => setPro(1)}
                >
                  Pro
                </button>
                <span style={{ inlineSize: 1, blockSize: 16, background: 'var(--hairline-mid)', marginInline: 4 }} />
                {(
                  [
                    ['score', t('chart.ranking.sort.score')],
                    ['combo', t('chart.ranking.sort.combo')],
                    ['acc', t('chart.ranking.sort.acc')],
                  ] as Array<[RankSort, string]>
                ).map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    className="chip"
                    aria-pressed={rankSort === s}
                    onClick={() => setRankSort(s)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {(
                  [
                    ['all', t('chart.ranking.mod.all')],
                    ['noMod', t('chart.ranking.noMod')],
                    ['noSpeed', t('chart.ranking.noSpeed')],
                    ['noModNoSpeed', t('chart.ranking.noModNoSpeed')],
                  ] as Array<[RankMod, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className="chip"
                    aria-pressed={rankMod === m}
                    onClick={() => setRankMod(m)}
                  >
                    {label}
                  </button>
                ))}

                {canManageRanking && (
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={clearingRank}
                    onClick={handleClearRanking}
                  >
                    {t('chart.ranking.clear')}
                  </button>
                )}
              </div>
            </div>

            {rankingError && <div className="clarity-notice is-error">{rankingError}</div>}

            {top1 && !loadingRanking && (
              <div className="top1-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span className="pill-tag is-ink" style={{ padding: '5px 11px' }}>
                    #1 · {top1.rank !== undefined && RANK_GRADE_MAP[top1.rank] !== undefined ? `M${RANK_GRADE_MAP[top1.rank]}` : '-'}
                  </span>
                  <AvatarImage
                    src={avatarUidUrl(top1.uid)}
                    seed={top1.uid}
                    alt={top1.username}
                    className="avatar-img avatar-md"
                    width={38}
                    height={38}
                  />
                  <div>
                    <Link href={`/player/${top1.uid}`} style={{ fontWeight: 700, fontSize: 15.5 }}>
                      {top1.username || t('chart.ranking.unknown')}
                    </Link>
                    <div style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                      {formatRelTime(top1.time)} · {decodeMods(top1.mod).join(' · ') || 'No Mod'}
                    </div>
                  </div>
                </div>
                <div className="num" style={{ display: 'flex', gap: 24, alignItems: 'baseline' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--ink-400)', display: 'block' }}>
                      {t('chart.ranking.score')}
                    </span>
                    <strong style={{ fontSize: 19, fontFamily: 'var(--font-display)' }}>
                      {top1.score.toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--ink-400)', display: 'block' }}>
                      {t('chart.ranking.acc')}
                    </span>
                    <strong style={{ fontSize: 16 }}>{(top1.acc ?? 0).toFixed(2)}%</strong>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--ink-400)', display: 'block' }}>
                      {t('chart.ranking.combo')}
                    </span>
                    <strong style={{ fontSize: 16 }}>
                      {top1.combo.toLocaleString()}x{top1.fc ? ' · FC' : ''}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            <div className="table-scroll">
              <table className="clarity-spaced-table">
                <thead>
                  <tr>
                    <th style={{ inlineSize: 56 }}>#</th>
                    <th>{t('chart.ranking.player')}</th>
                    <th style={{ inlineSize: 96 }}>{t('chart.ranking.level')}</th>
                    <th className="is-num" style={{ inlineSize: 116 }}>{t('chart.ranking.score')}</th>
                    <th className="is-num" style={{ inlineSize: 96 }}>{t('chart.ranking.acc')}</th>
                    <th className="is-num" style={{ inlineSize: 108 }}>{t('chart.ranking.combo')}</th>
                    <th className="is-num" style={{ inlineSize: 132 }}>{t('chart.ranking.time')}</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingRanking ? (
                    <TableSkeletonRows rows={8} cols={7} />
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 28, borderRadius: 16 }}>
                        {t('chart.ranking.empty')}
                      </td>
                    </tr>
                  ) : (
                    rows.map((item, idx) => {
                      const rankNo = item.ranking ?? idx + 1
                      const gradeMapped =
                        item.rank !== undefined ? RANK_GRADE_MAP[item.rank] : undefined
                      const gradeText = gradeMapped !== undefined ? `M${gradeMapped}` : '-'
                      const mods = decodeMods(item.mod)
                      const hasCounts =
                        Number.isFinite(item.best) ||
                        Number.isFinite(item.cool) ||
                        Number.isFinite(item.good) ||
                        Number.isFinite(item.miss)
                      const hasTooltip = hasCounts || mods.length > 0
                      const isMe = Boolean(sessionUid && item.uid === sessionUid)

                      return (
                        <tr key={`${item.uid}-${rankNo}-${idx}`} className={isMe ? 'is-me' : undefined}>
                          <td>
                            <span className={`rank-circle${rankNo === 1 ? ' is-top' : ''}`}>
                              {rankNo}
                            </span>
                          </td>
                          <td>
                            <div className="table-player-cell">
                              <AvatarImage
                                src={avatarUidUrl(item.uid)}
                                seed={item.uid}
                                alt={item.username}
                                className="avatar-img avatar-sm"
                                width={28}
                                height={28}
                              />
                              <Link href={`/player/${item.uid}`}>
                                {item.username || t('chart.ranking.unknown')}
                              </Link>
                            </div>
                          </td>
                          <td>
                            <div className="grade-cell" tabIndex={hasTooltip ? 0 : undefined}>
                              {item.judge !== undefined && item.judge >= 0 && item.judge <= 4 && (
                                <span className={`judge-dot is-j${item.judge}`} />
                              )}
                              <span className={`pill-tag${gradeText === 'M5' ? ' is-ink' : ''}`}>
                                {gradeText}
                              </span>
                              {hasTooltip && (
                                <div className="grade-tooltip mono">
                                  {hasCounts && (
                                    <div>
                                      B:{item.best ?? 0} · C:{item.cool ?? 0} · G:{item.good ?? 0} · M:{item.miss ?? 0}
                                    </div>
                                  )}
                                  {mods.length > 0 && (
                                    <div style={{ opacity: 0.8 }}>{mods.join(' · ')}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="is-num table-score-val">{item.score.toLocaleString()}</td>
                          <td className="is-num">{(item.acc ?? 0).toFixed(2)}%</td>
                          <td className="is-num">
                            <span style={{ fontWeight: item.fc ? 700 : 400 }}>
                              {item.combo.toLocaleString()}x
                            </span>
                            {item.fc && (
                              <span className="pill-tag is-ink" style={{ marginInlineStart: 6 }}>
                                FC
                              </span>
                            )}
                          </td>
                          <td
                            className="is-num table-time-cell"
                            title={item.time ? new Date(item.time * 1000).toLocaleString() : undefined}
                          >
                            {formatRelTime(item.time)}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Comments */}
        {activeTab === 'comment' && chartId && (
          <CommentThread
            resetKey={chartId}
            fetchComments={fetchChartCommentsCb}
            submitComment={submitChartCommentCb}
            deleteComment={deleteChartCommentCb}
          />
        )}

        {/* Tab 3: Donate */}
        {activeTab === 'donate' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <form
              className="surface-sheet"
              onSubmit={handleDonateSubmit}
              style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
            >
              <span style={{ fontSize: 13.5, color: 'var(--ink-500)', fontWeight: 500 }}>
                {t('chart.tab.donate')}
              </span>
              <input
                className="dlg-input mono"
                type="number"
                min={1}
                max={1000}
                value={donateAmount}
                onChange={(e) => setDonateAmount(e.target.value)}
                style={{ inlineSize: 120 }}
              />
              <button type="submit" className="btn-ink btn-sm" disabled={donating}>
                {donating ? t('chart.donate.sending') : t('chart.donate.send')}
              </button>
              {donateError && <span className="dlg-err">{donateError}</span>}
            </form>

            {loadingDonate ? (
              <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="skel-block" style={{ inlineSize: '60%', blockSize: 16 }} />
                <div className="skel-block" style={{ inlineSize: '48%', blockSize: 16 }} />
              </div>
            ) : donates.length === 0 ? (
              <div className="empty-state">
                <p>{t('chart.donate.empty')}</p>
              </div>
            ) : (
              <div className="topic-stack">
                {donates.map((item, idx) => (
                  <div key={`${item.uid}-${item.time}-${idx}`} className="topic-card">
                    <div className="table-player-cell">
                      <AvatarImage
                        src={item.uid ? avatarUidUrl(item.uid) : undefined}
                        seed={item.uid}
                        alt={item.username ?? ''}
                        className="avatar-img avatar-sm"
                        width={28}
                        height={28}
                      />
                      {item.uid ? (
                        <Link href={`/player/${item.uid}`} style={{ fontWeight: 600 }}>
                          {item.username || `UID ${item.uid}`}
                        </Link>
                      ) : (
                        <strong>{item.username || '—'}</strong>
                      )}
                      <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                        {item.time ? new Date(item.time * 1000).toLocaleDateString() : ''}
                      </span>
                    </div>
                    <span className="pill-tag is-ink mono num">
                      {t('chart.donate.gold', { value: item.gold })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Wiki */}
        {activeTab === 'wiki' && chartId && (
          <WikiViewer cid={chartId} emptyText={t('chart.wiki.empty')} />
        )}
      </section>
    </>
  )
}

export default ChartPage
