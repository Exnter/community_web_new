import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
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
import { parsePositiveIntId } from '../utils/security'
import { ct } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'
import CommentThread from '../components/CommentThread'
import WikiViewer from '../components/WikiViewer'
import ModeIcon from '../components/ModeIcon'
import { RankBoardSkeletonRows } from '../components/Skeletons'
import { usePlayerBanners } from '../hooks/usePlayerBanners'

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

const JUDGE_LABELS: Record<number, string> = {
  0: 'Judge A',
  1: 'Judge B',
  2: 'Judge C',
  3: 'Judge D',
  4: 'Judge E',
}

const formatFirst5DateTime = (ts?: number): string => {
  if (!ts || !Number.isFinite(ts)) return '—'
  try {
    return new Date(ts * 1000).toLocaleString(undefined, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return new Date(ts * 1000).toLocaleDateString()
  }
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
  if (match) return parsePositiveIntId(match[1])
  return parsePositiveIntId(new URLSearchParams(search).get('cid'))
}

const decodeMods = (mask?: number, noModLabel = 'No Mod'): string[] => {
  if (mask === undefined || mask === null) return []
  if (mask === 0) return [noModLabel]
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
  const [baseRankingRows, setBaseRankingRows] = useState<RespRankingItem[]>([])
  const [proRankingRows, setProRankingRows] = useState<RespRankingItem[]>([])
  const [loadingRanking, setLoadingRanking] = useState(false)
  const [rankingError, setRankingError] = useState('')
  const [clearingRank, setClearingRank] = useState(false)

  const [donates, setDonates] = useState<RespChartDonate[]>([])
  const [loadingDonate, setLoadingDonate] = useState(false)
  const [donateError, setDonateError] = useState('')
  const [donateAmount, setDonateAmount] = useState('10')
  const [donating, setDonating] = useState(false)

  const rankReqTokenRef = useRef(0)
  const donateReqTokenRef = useRef(0)

  useEffect(() => {
    setInfo(undefined)
    setFirst5(undefined)
    setRanking(undefined)
    setBaseRankingRows([])
    setProRankingRows([])
    setDonates([])
    setDonateError('')
    setRankingError('')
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
    const token = ++rankReqTokenRef.current
    setLoadingRanking(true)
    setRankingError('')
    try {
      const resp = await fetchRankingList({
        cid: chartId,
        pro,
        order: buildOrderMask(rankSort, rankMod),
      })
      if (token !== rankReqTokenRef.current) return
      if (resp.code !== 0) {
        setRankingError(t('chart.ranking.error'))
        setRanking(undefined)
        return
      }
      setRanking(resp)
      if (rankSort === 'score' && rankMod === 'all') {
        if (pro === 0) setBaseRankingRows(resp.data ?? [])
        else setProRankingRows(resp.data ?? [])
      }
    } catch (err) {
      console.error(err)
      if (token !== rankReqTokenRef.current) return
      setRankingError(t('chart.ranking.error'))
    } finally {
      if (token === rankReqTokenRef.current) setLoadingRanking(false)
    }
  }, [chartId, pro, rankMod, rankSort, t])

  useEffect(() => {
    loadRanking()
  }, [loadRanking])

  const loadDonateList = useCallback(async () => {
    if (!chartId) return
    const token = ++donateReqTokenRef.current
    setLoadingDonate(true)
    setDonateError('')
    try {
      const resp = await fetchChartDonateList({ cid: chartId })
      if (token !== donateReqTokenRef.current) return
      if (resp.code !== 0) {
        setDonateError(t('chart.donate.error'))
        setDonates([])
      } else {
        setDonates(resp.data ?? [])
      }
    } catch (err) {
      console.error(err)
      if (token !== donateReqTokenRef.current) return
      setDonateError(t('chart.donate.error'))
    } finally {
      if (token === donateReqTokenRef.current) setLoadingDonate(false)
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
    const gold = Number(donateAmount.trim())
    if (!Number.isInteger(gold) || gold < 1 || gold > 1000) {
      setDonateError(t('chart.donate.invalid'))
      return
    }
    const ok = await confirm({
      title: ct(lang, 'confirm.donate.title'),
      message: ct(lang, 'confirm.donate.msg').replace('{{gold}}', String(gold)),
      confirmLabel: t('chart.donate.send'),
      cancelLabel: ct(lang, 'common.cancel'),
    })
    if (!ok) return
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

  const rows: RespRankingItem[] = useMemo(() => ranking?.data ?? [], [ranking?.data])
  const top3ChartUids = useMemo(
    () =>
      rows
        .filter((item, idx) => (item.ranking ?? idx + 1) <= 3)
        .slice(0, 3)
        .map((item) => item.uid),
    [rows]
  )
  const {
    getRowBannerState: getChartRowBanner,
    handleRowPointerEnter: onChartRowEnter,
    handleRowPointerLeave: onChartRowLeave,
    markBannerLoaded: markChartBannerLoaded,
    markBannerFailed: markChartBannerFailed,
  } = usePlayerBanners(top3ChartUids, 220)

  const first5Slots = [
    { key: 'first3', level: 2, data: first5?.first3, label: 'Judge C' },
    { key: 'first4', level: 3, data: first5?.first4, label: 'Judge D' },
    { key: 'first5', level: 4, data: first5?.first5, label: 'Judge E' },
  ]

  const findFirst5Score = useCallback(
    (uid: number, firstTime: number, judgeLevel: number) => {
      const pools: RespRankingItem[][] = [baseRankingRows, proRankingRows, rows]
      const candidates: Array<{ item: RespRankingItem; rankNo: number }> = []
      const seen = new Set<string>()
      for (const pool of pools) {
        for (let i = 0; i < pool.length; i++) {
          const item = pool[i]
          if (item.uid !== uid) continue
          const dedupeKey = `${item.time ?? 0}-${item.score}-${item.judge ?? -1}-${item.pro ? 1 : 0}`
          if (seen.has(dedupeKey)) continue
          seen.add(dedupeKey)
          candidates.push({ item, rankNo: item.ranking ?? i + 1 })
        }
      }
      if (candidates.length === 0) return undefined
      const exact = candidates.find(
        (c) => c.item.time !== undefined && Math.abs(c.item.time - firstTime) <= 120
      )
      if (exact) return exact
      const sameJudge = candidates.find((c) => c.item.judge === judgeLevel)
      return sameJudge ?? candidates[0]
    },
    [baseRankingRows, proRankingRows, rows]
  )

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
                CID {chartId}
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
                      title={ct(lang, 'chart.copyId')}
                    >
                      c{chartId}
                    </button>
                  )}
                  <span className="pill-tag">
                    <ModeIcon mode={info?.mode} size={12} />
                    {modeLabel(info?.mode)}
                  </span>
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
                    <span>{t('chart.edit.field.level')}</span>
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
      <section className="section-block first5-section" aria-label={t('chart.first5.title')}>
        <div className="section-bar">
          <h2>{t('chart.first5.title')}</h2>
        </div>

        <div className="first5-grid">
          {first5Slots.map((slot) => {
            if (loadingFirst5) {
              return (
                <div key={slot.key} className="first5-card" aria-hidden="true">
                  <div className="skel-block" style={{ inlineSize: 44, blockSize: 44, flex: 'none' }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="skel-block" style={{ inlineSize: '58%', blockSize: 14 }} />
                    <div className="skel-block" style={{ inlineSize: '36%', blockSize: 11 }} />
                  </div>
                </div>
              )
            }
            if (!slot.data) {
              return (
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
            }

            const matchedHit = findFirst5Score(slot.data.uid, slot.data.time, slot.level)
            const matched = matchedHit?.item
            const popId = `first5-pop-${slot.key}`
            const isExactFirstRun = Boolean(
              matched?.time !== undefined && Math.abs(matched.time - slot.data.time) <= 120
            )
            const gradeMapped =
              matched?.rank !== undefined ? RANK_GRADE_MAP[matched.rank] : undefined
            const gradeText = gradeMapped !== undefined ? `M${gradeMapped}` : 'M5'
            const hasCounts = Boolean(
              matched &&
                (Number.isFinite(matched.best) ||
                  Number.isFinite(matched.cool) ||
                  Number.isFinite(matched.good) ||
                  Number.isFinite(matched.miss))
            )
            const mods = matched ? decodeMods(matched.mod, t('chart.ranking.mod.none')) : []
            const judgeName =
              matched?.judge !== undefined && JUDGE_LABELS[matched.judge]
                ? JUDGE_LABELS[matched.judge]
                : slot.label

            return (
              <div key={slot.key} className="first5-slot">
                <Link
                  href={`/player/${slot.data.uid}`}
                  className="first5-card"
                  aria-describedby={popId}
                >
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
                      <strong
                        style={{
                          fontSize: 14.5,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {slot.data.username}
                      </strong>
                    </div>
                    <div
                      className="num"
                      style={{ fontSize: 12, color: 'var(--ink-400)', marginBlockStart: 3 }}
                    >
                      {slot.label} · {new Date(slot.data.time * 1000).toLocaleDateString()}
                    </div>
                  </div>
                </Link>

                <div
                  id={popId}
                  className="first5-popover"
                  role="tooltip"
                  aria-label={ct(lang, 'chart.first5.detailLabel')}
                >
                  {matched ? (
                    <>
                      <div className="first5-pop-head">
                        <div className="first5-pop-badges">
                          <span className={`judge-dot is-j${matched.judge ?? slot.level}`} />
                          <span className={`pill-tag${gradeText === 'M5' ? ' is-ink' : ''}`}>
                            {gradeText}
                          </span>
                          {matchedHit?.rankNo && (
                            <span className="first5-pop-rank num">#{matchedHit.rankNo}</span>
                          )}
                          {matched.fc && <span className="pill-tag is-ink">FC</span>}
                        </div>
                        <span className="first5-pop-tag">
                          {isExactFirstRun ? slot.label : ct(lang, 'chart.first5.currentRanked')}
                        </span>
                      </div>

                      <div className="first5-pop-metrics num">
                        <div className="first5-pop-metric">
                          <span>{t('chart.ranking.score')}</span>
                          <strong>
                            {Number.isFinite(matched.score) ? matched.score.toLocaleString() : '—'}
                          </strong>
                        </div>
                        <div className="first5-pop-metric">
                          <span>{t('chart.ranking.acc')}</span>
                          <strong>
                            {Number.isFinite(matched.acc) ? `${matched.acc.toFixed(2)}%` : '—'}
                          </strong>
                        </div>
                        <div className="first5-pop-metric">
                          <span>{t('chart.ranking.combo')}</span>
                          <strong>
                            {Number.isFinite(matched.combo)
                              ? `${matched.combo.toLocaleString()}x`
                              : '—'}
                          </strong>
                        </div>
                      </div>

                      {hasCounts && (
                        <div className="first5-pop-judges mono">
                          <div>
                            <span>BEST</span>
                            <strong>{(matched.best ?? 0).toLocaleString()}</strong>
                          </div>
                          <div>
                            <span>COOL</span>
                            <strong>{(matched.cool ?? 0).toLocaleString()}</strong>
                          </div>
                          <div>
                            <span>GOOD</span>
                            <strong>{(matched.good ?? 0).toLocaleString()}</strong>
                          </div>
                          <div>
                            <span>MISS</span>
                            <strong>{(matched.miss ?? 0).toLocaleString()}</strong>
                          </div>
                        </div>
                      )}

                      <div className="first5-pop-foot">
                        <span className="first5-pop-mods">
                          {judgeName}
                          {mods.length > 0 ? ` · ${mods.join(' · ')}` : ''}
                        </span>
                        <span className="first5-pop-time num">
                          {isExactFirstRun
                            ? formatFirst5DateTime(slot.data.time)
                            : `${ct(lang, 'chart.first5.achievedAt')} ${formatFirst5DateTime(slot.data.time)}`}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="first5-pop-head">
                        <div className="first5-pop-badges">
                          <span className={`judge-dot is-j${slot.level}`} />
                          <strong style={{ fontSize: 13, color: 'var(--ink-900)' }}>
                            {slot.label}
                          </strong>
                          <span className="pill-tag is-ink">M5</span>
                        </div>
                        <span className="first5-pop-tag mono">UID {slot.data.uid}</span>
                      </div>
                      <div className="first5-pop-meta-line">
                        <span>{ct(lang, 'chart.first5.achievedAt')}</span>
                        <strong className="num">{formatFirst5DateTime(slot.data.time)}</strong>
                      </div>
                      <div className="first5-pop-empty">
                        {ct(lang, 'chart.first5.noScoreDetail')}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )
          })}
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
                  {ct(lang, 'chart.ranking.default')}
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={pro === 1}
                  onClick={() => setPro(1)}
                >
                  {ct(lang, 'chart.ranking.pro')}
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
                    {clearingRank && <span className="loading-spinner" aria-hidden="true" />}
                    {clearingRank ? t('chart.ranking.clearing') : t('chart.ranking.clear')}
                  </button>
                )}
              </div>
            </div>

            {rankingError && <div className="clarity-notice is-error">{rankingError}</div>}

            <div className="table-scroll">
              <div
                className="rank-board rank-board-chart"
                data-lang={lang}
                role="table"
                aria-label={t('chart.tab.ranking')}
              >
                <div className="rank-board-head" role="row">
                  <div className="rank-head-col" role="columnheader">#</div>
                  <div className="rank-head-col" role="columnheader">{t('chart.ranking.player')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.level')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.score')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.acc')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.combo')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.time')}</div>
                </div>
                <div className="rank-board-body" role="rowgroup">
                  {loadingRanking ? (
                    <RankBoardSkeletonRows rows={8} cols={7} />
                  ) : rows.length === 0 ? (
                    <div className="rank-board-empty">{t('chart.ranking.empty')}</div>
                  ) : (
                    rows.map((item, idx) => {
                      const rankNo = item.ranking ?? idx + 1
                      const isTop3 = rankNo <= 3
                      const gradeMapped =
                        item.rank !== undefined ? RANK_GRADE_MAP[item.rank] : undefined
                      const gradeText = gradeMapped !== undefined ? `M${gradeMapped}` : '-'
                      const mods = decodeMods(item.mod, t('chart.ranking.mod.none'))
                      const hasCounts =
                        Number.isFinite(item.best) ||
                        Number.isFinite(item.cool) ||
                        Number.isFinite(item.good) ||
                        Number.isFinite(item.miss)
                      const hasTooltip = hasCounts || mods.length > 0
                      const isMe = Boolean(sessionUid && item.uid === sessionUid)
                      const banner = getChartRowBanner(item.uid, isTop3)

                      return (
                        <div
                          key={`${item.uid}-${rankNo}-${idx}`}
                          role="row"
                          data-rank={rankNo}
                          data-uid={item.uid}
                          className={[
                            'rank-row',
                            isTop3 ? 'is-top3' : '',
                            isMe ? 'is-me' : '',
                            banner.visible ? 'has-banner' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onPointerEnter={(ev) => onChartRowEnter(item.uid, isTop3, ev.pointerType)}
                          onPointerLeave={() => onChartRowLeave(item.uid)}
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
                                onLoad={() => markChartBannerLoaded(banner.url!)}
                                onError={() => markChartBannerFailed(banner.url!)}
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
                                src={avatarUidUrl(item.uid)}
                                seed={item.uid}
                                alt={item.username}
                                className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                                width={isTop3 ? 52 : 28}
                                height={isTop3 ? 52 : 28}
                              />
                              <Link
                                href={`/player/${item.uid}`}
                                className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}
                              >
                                {item.username || t('chart.ranking.unknown')}
                              </Link>
                            </div>
                          </div>
                          <div className="rank-cell-col is-num" role="cell">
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
                          </div>
                          <div className="rank-cell-col is-num table-score-val" role="cell">
                            {Number.isFinite(item.score) ? item.score.toLocaleString() : '—'}
                          </div>
                          <div className="rank-cell-col is-num" role="cell">
                            {Number.isFinite(item.acc) ? `${item.acc.toFixed(2)}%` : '—'}
                          </div>
                          <div className="rank-cell-col is-num table-combo-cell" role="cell">
                            <span style={{ fontWeight: item.fc ? 700 : 400 }}>
                              {Number.isFinite(item.combo) ? item.combo.toLocaleString() : 0}x
                            </span>
                            {item.fc && (
                              <span className="pill-tag is-ink" style={{ marginInlineStart: 6 }}>
                                FC
                              </span>
                            )}
                          </div>
                          <div
                            className="rank-cell-col is-num table-time-cell"
                            role="cell"
                            title={item.time ? new Date(item.time * 1000).toLocaleString() : undefined}
                          >
                            {formatRelTime(item.time)}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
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
                className="clarity-field-control mono"
                type="number"
                min={1}
                max={1000}
                value={donateAmount}
                onChange={(e) => setDonateAmount(e.target.value)}
                style={{ inlineSize: 120 }}
              />
              <button type="submit" className="btn-ink btn-sm" disabled={donating}>
                {donating && <span className="loading-spinner" aria-hidden="true" />}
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
