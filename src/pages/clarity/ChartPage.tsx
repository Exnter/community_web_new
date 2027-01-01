import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import {
  BizError,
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
  promoteChart,
  type RespChartDonate,
  type RespChartInfo,
  type RespRanking,
  type RespRankingFirst5,
  type RespRankingItem,
} from '../../network/api'
import { operateScore } from '../../network/pageContent'
import { fetchChartDownload, fetchChartPage, operateWikiPage } from '../../network/pageWeb'
import { scoreOperationErrorKey, SCORE_OP_FALLBACK_KEY } from '../score/scoreMessages'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import {
  avatarUidUrl,
  chartTypeBadge,
  coverUrl,
} from '../../utils/formatters'
import { formatChartModeLabel } from '../../utils/chartMode'
import { getOrgParam } from '../../utils/locale'
import { resolveChartPermissions } from '../../utils/auth'
import { parsePositiveIntId, sanitizeExternalUrl } from '../../utils/security'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import { readPageSnapshot, writePageSnapshot } from '../../utils/pageSnapshot'
import { asArray } from '../../utils/data'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import {
  JUDGE_LABELS,
  formatGradePill,
  normalizeJudgeLevel,
  resolveMGrade,
} from '../../utils/scoreGrade'
import AvatarImage from '../../components/AvatarImage'
import BackLink from '../../components/BackLink'
import CommentThread from '../../components/CommentThread'
import WikiViewer from '../../components/WikiViewer'
import ModeIcon from '../../components/ModeIcon'
import { ModIcons, decodeModKeys } from '../../components/ModIcons'
import ScoreGradeBadge from '../../components/ScoreGradeBadge'
import OverlayScrollbar from '../../components/OverlayScrollbar'
import { RankBoardSkeletonRows } from '../../components/Skeletons'
import { SubtabsBar } from '../../components/SubtabsBar'
import DockFilterMenu, { type DockFilterOption } from '../../components/DockFilterMenu'
import ChartMoveDialog from '../../components/ChartMoveDialog'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import { useFeatureFlag } from '../../config/features'

type ChartTab = 'ranking' | 'donate' | 'wiki'
type RankSort = 'score' | 'combo' | 'acc'
type RankMod = 'all' | 'noMod' | 'noSpeed'
type RankJudge = -1 | 0 | 1 | 2 | 3 | 4
type ChartDownloadItem = { name?: string; url?: string }
type ChartPageExtra = {
  bpm?: number
  length?: number
  level?: number
  playcount?: number
  chartUid?: number
  chartType?: number
  canDel?: boolean
  canMerge?: boolean
  canEdit?: boolean
  isAdmin?: boolean
}

type ChartViewSnapshot = {
  activeTab: ChartTab
  pro: 0 | 1
  rankJudge: RankJudge
  rankSort: RankSort
  rankMod: RankMod
  ranking?: RespRanking
}

const formatBpm = (bpm?: number): string => {
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return '—'
  return Number.isInteger(bpm) ? String(bpm) : Number(bpm.toFixed(2)).toString()
}

const getFileExtLabel = (name: string): string => {
  const dotMatch = name.trim().match(/\.([a-zA-Z0-9]{2,5})$/)
  if (dotMatch) return dotMatch[1].toUpperCase()
  const tailMatch = name.trim().match(/(mcz|zip|ogg|mp3|wav|jpg|jpeg|png)$/i)
  if (tailMatch) return tailMatch[1].toUpperCase()
  return ''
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

const parseChartId = (pathname: string, search: string): number | undefined => {
  const match = pathname.match(/\/chart\/(\d+)/)
  if (match) return parsePositiveIntId(match[1])
  return parsePositiveIntId(new URLSearchParams(search).get('cid'))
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
  return order
}

export function ChartPage() {
  const { lang, t } = useI18n()
  const { location, navigate, isRestoringBack } = useRouter()
  const { isLoggedIn, uid: sessionUid, groups, openAuth } = useAuth()
  const showNoteCount = useFeatureFlag('noteCount')
  const { confirm } = useDialog()
  const { toast } = useToast()

  const chartId = useMemo(
    () => parseChartId(location.pathname, location.search),
    [location.pathname, location.search]
  )
  const orgParam = useMemo(() => getOrgParam(lang), [lang])
  const prefersOrgTitle = orgParam === 1

  const [info, setInfo] = useState<RespChartInfo | undefined>()
  const [infoError, setInfoError] = useState('')
  const [loadingInfo, setLoadingInfo] = useState(false)
  const [pageExtra, setPageExtra] = useState<ChartPageExtra | undefined>()
  const [loadingPageExtra, setLoadingPageExtra] = useState(false)

  const chartPerms = useMemo(
    () =>
      resolveChartPermissions({
        isLoggedIn,
        sessionUid,
        groups,
        info,
        page: pageExtra,
      }),
    [isLoggedIn, sessionUid, groups, info, pageExtra],
  )
  const canManageRanking = chartPerms.canManageRanking

  const [first5, setFirst5] = useState<RespRankingFirst5 | undefined>()
  const [loadingFirst5, setLoadingFirst5] = useState(false)
  const [openFirst5Key, setOpenFirst5Key] = useState<string | null>(null)

  const initialViewSnap = useMemo(() => {
    if (!isRestoringBack || !chartId) return undefined
    const snap = readPageSnapshot<ChartViewSnapshot>(`chart-view:${chartId}`)
    if (snap?.ranking?.data) seedPlayerBanners(snap.ranking.data)
    return snap
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [activeTab, setActiveTab] = useState<ChartTab>(() => initialViewSnap?.activeTab ?? 'ranking')

  const [pro, setPro] = useState<0 | 1>(() => initialViewSnap?.pro ?? 0)
  const [rankJudge, setRankJudge] = useState<RankJudge>(() => initialViewSnap?.rankJudge ?? -1)
  const [judgeMenuOpen, setJudgeMenuOpen] = useState(false)
  const [mobileRankMenu, setMobileRankMenu] = useState<'pro' | 'judge' | 'sort' | 'mod' | null>(null)
  const [rankSort, setRankSort] = useState<RankSort>(() => initialViewSnap?.rankSort ?? 'score')
  const [rankMod, setRankMod] = useState<RankMod>(() => initialViewSnap?.rankMod ?? 'all')
  const [ranking, setRanking] = useState<RespRanking | undefined>(() => initialViewSnap?.ranking)
  const restoredRankSigRef = useRef<string | null>(
    initialViewSnap?.ranking && chartId
      ? `${chartId}|${initialViewSnap.pro}|${initialViewSnap.rankJudge}|${initialViewSnap.rankSort}|${initialViewSnap.rankMod}`
      : null
  )
  const [baseRankingRows, setBaseRankingRows] = useState<RespRankingItem[]>([])
  const [proRankingRows, setProRankingRows] = useState<RespRankingItem[]>([])
  const [loadingRanking, setLoadingRanking] = useState(false)
  const [rankingError, setRankingError] = useState('')
  const [clearingRank, setClearingRank] = useState(false)
  const [deletingMyScore, setDeletingMyScore] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const [deletingChart, setDeletingChart] = useState(false)
  const [moveDialogOpen, setMoveDialogOpen] = useState(false)
  const [chartReloadNonce, setChartReloadNonce] = useState(0)

  // Chart download dropdown popover (requires authenticated session)
  const [dlOpen, setDlOpen] = useState(false)
  const [isCompactOrTouch, setIsCompactOrTouch] = useState(false)
  const [dlItems, setDlItems] = useState<ChartDownloadItem[]>([])
  const [dlLoading, setDlLoading] = useState(false)
  const [dlError, setDlError] = useState('')
  const dlWrapRef = useRef<HTMLDivElement>(null)
  const dlDropRef = useRef<HTMLDivElement>(null)
  const dlListRef = useRef<HTMLDivElement>(null)
  const dlFetchedForRef = useRef<number | null>(null)
  const dlReqTokenRef = useRef(0)

  const [donates, setDonates] = useState<RespChartDonate[]>([])
  const [loadingDonate, setLoadingDonate] = useState(false)
  const [donateError, setDonateError] = useState('')
  const [donateAmount, setDonateAmount] = useState('10')
  const [donating, setDonating] = useState(false)

  const rankReqTokenRef = useRef(0)
  const donateReqTokenRef = useRef(0)

  useEffect(() => {
    setInfo(undefined)
    setPageExtra(undefined)
    setFirst5(undefined)
    setRanking(undefined)
    setBaseRankingRows([])
    setProRankingRows([])
    setDonates([])
    setDonateError('')
    setRankingError('')
    setJudgeMenuOpen(false)
    setMobileRankMenu(null)
    setDlOpen(false)
    setMoveDialogOpen(false)
    setDlItems([])
    setDlError('')
    setDlLoading(false)
    dlFetchedForRef.current = null
    if (!chartId || Number.isNaN(chartId)) {
      setInfoError(t('chart.error.missingId'))
      return
    }
    let cancelled = false
    setLoadingInfo(true)
    setLoadingPageExtra(true)
    setLoadingFirst5(true)
    setInfoError('')

    fetchChartInfo({ cid: chartId, org: orgParam, meta: 1 })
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

    fetchChartPage(chartId)
      .then((resp) => {
        if (cancelled) return
        const payload = (resp?.data ?? resp ?? {}) as Record<string, any>
        const song = (payload.song ?? {}) as Record<string, unknown>
        const chart = (payload.chart ?? {}) as Record<string, any>
        const rawBpm = Number(song.bpm ?? chart.bpm)
        const rawLength = Number(chart.length)
        const rawLevel = Number(chart.level)
        const rawHot = Number(chart.playcount)
        const rawChartUid = Number(chart.uid ?? chart.author?.id ?? chart.author?.uid)
        const rawChartType = Number(chart.type)
        setPageExtra({
          bpm: Number.isFinite(rawBpm) && rawBpm > 0 ? rawBpm : undefined,
          length: Number.isFinite(rawLength) && rawLength > 0 ? rawLength : undefined,
          level: Number.isFinite(rawLevel) && rawLevel > 0 ? rawLevel : undefined,
          playcount: Number.isFinite(rawHot) && rawHot >= 0 ? rawHot : undefined,
          chartUid: Number.isSafeInteger(rawChartUid) && rawChartUid > 0 ? rawChartUid : undefined,
          chartType: Number.isInteger(rawChartType) ? rawChartType : undefined,
          canDel: payload.canDel === true,
          canMerge: payload.canMerge === true,
          canEdit: payload.canEdit === true,
          isAdmin: payload.isAdmin === true,
        })
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPageExtra(false)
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
  }, [chartId, orgParam, isLoggedIn, sessionUid, chartReloadNonce, t])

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
        ...(rankJudge >= 0 ? { judge: rankJudge } : {}),
      })
      if (token !== rankReqTokenRef.current) return
      if (resp.code !== 0) {
        setRankingError(t('chart.ranking.error'))
        setRanking(undefined)
        return
      }
      seedPlayerBanners(resp.data)
      setRanking(resp)
      if (rankSort === 'score' && rankMod === 'all' && rankJudge === -1) {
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
  }, [chartId, pro, rankJudge, rankMod, rankSort, t])

  useEffect(() => {
    const sig = chartId ? `${chartId}|${pro}|${rankJudge}|${rankSort}|${rankMod}` : ''
    if (restoredRankSigRef.current !== null && restoredRankSigRef.current === sig) {
      return
    }
    restoredRankSigRef.current = null
    loadRanking()
  }, [loadRanking, chartId, pro, rankJudge, rankSort, rankMod])

  useEffect(() => {
    if (!chartId || loadingRanking) return
    writePageSnapshot<ChartViewSnapshot>(`chart-view:${chartId}`, {
      activeTab,
      pro,
      rankJudge,
      rankSort,
      rankMod,
      ranking,
    })
  }, [chartId, activeTab, pro, rankJudge, rankSort, rankMod, ranking, loadingRanking])

  usePageAmbient({
    imageUrl: info?.cover ? coverUrl(info.cover) : undefined,
    mode: typeof info?.mode === 'number' ? info.mode : undefined,
  })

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
  const rawLevel = info?.level ?? pageExtra?.level ?? ranking?.meta?.level
  const chartLevel =
    typeof rawLevel === 'number' && Number.isFinite(rawLevel) && rawLevel > 0
      ? rawLevel
      : undefined
  const chartLength = info?.length ?? pageExtra?.length
  // Automatically prefers native `info.bpm` once upstream adds it to `/community/chart/info`.
  const chartBpm = info?.bpm ?? pageExtra?.bpm
  const chartHot = info?.hot ?? pageExtra?.playcount ?? 0

  const totalVotes = (info?.like ?? 0) + (info?.dislike ?? 0)
  const hasRating = totalVotes >= 10
  const positivePct = hasRating ? Math.round(((info?.like ?? 0) / totalVotes) * 100) : 0
  const score5 = hasRating ? (((info?.like ?? 0) / totalVotes) * 5).toFixed(1) : '--'

  const rows: RespRankingItem[] = useMemo(() => {
    const raw = ranking?.data ?? []
    if (rankJudge < 0) return raw
    return raw.filter((item) => normalizeJudgeLevel(item.judge) === rankJudge)
  }, [ranking?.data, rankJudge])

  const judgeFilterOptions = useMemo<Array<DockFilterOption<RankJudge>>>(
    () => [
      { value: -1, label: ct(lang, 'chart.ranking.judge.all') },
      ...([0, 1, 2, 3, 4] as const).map((lvl) => ({
        value: lvl as RankJudge,
        label: JUDGE_LABELS[lvl],
        icon: <span className={`judge-dot is-j${lvl}`} />,
      })),
    ],
    [lang],
  )

  const proFilterOptions = useMemo<Array<DockFilterOption<0 | 1>>>(
    () => [
      { value: 0, label: ct(lang, 'chart.ranking.default') },
      { value: 1, label: ct(lang, 'chart.ranking.pro') },
    ],
    [lang],
  )

  const sortFilterOptions = useMemo<Array<DockFilterOption<RankSort>>>(
    () => [
      { value: 'score', label: t('chart.ranking.sort.score') },
      { value: 'combo', label: t('chart.ranking.sort.combo') },
      { value: 'acc', label: t('chart.ranking.sort.acc') },
    ],
    [t],
  )

  const modFilterOptions = useMemo<Array<DockFilterOption<RankMod>>>(
    () => [
      { value: 'all', label: t('chart.ranking.mod.all') },
      { value: 'noMod', label: t('chart.ranking.noMod') },
      { value: 'noSpeed', label: t('chart.ranking.noSpeed') },
    ],
    [t],
  )

  const mobileProLabel =
    pro === 1 ? ct(lang, 'chart.ranking.pro') : ct(lang, 'chart.ranking.default')
  const mobileJudgeLabel =
    rankJudge >= 0
      ? JUDGE_LABELS[rankJudge]
      : lang === 'en'
        ? 'Judge'
        : ct(lang, 'chart.ranking.judge.all')
  const mobileSortLabel =
    rankSort === 'combo'
      ? t('chart.ranking.combo')
      : rankSort === 'acc'
        ? t('chart.ranking.acc')
        : t('chart.ranking.score')
  const mobileModLabel =
    rankMod === 'noMod'
      ? t('chart.ranking.noMod')
      : rankMod === 'noSpeed'
        ? lang === 'en'
          ? 'No Speed'
          : lang === 'ja'
            ? '速度なし'
            : t('chart.ranking.noSpeed')
        : lang === 'en'
          ? 'MOD'
          : lang === 'ja'
            ? '全MOD'
            : t('chart.ranking.mod.all')

  const openMobileProMenu = useCallback(() => setMobileRankMenu('pro'), [])
  const closeMobileProMenu = useCallback(
    () => setMobileRankMenu((cur) => (cur === 'pro' ? null : cur)),
    [],
  )
  const openMobileJudgeMenu = useCallback(() => setMobileRankMenu('judge'), [])
  const closeMobileJudgeMenu = useCallback(
    () => setMobileRankMenu((cur) => (cur === 'judge' ? null : cur)),
    [],
  )
  const openMobileSortMenu = useCallback(() => setMobileRankMenu('sort'), [])
  const closeMobileSortMenu = useCallback(
    () => setMobileRankMenu((cur) => (cur === 'sort' ? null : cur)),
    [],
  )
  const openMobileModMenu = useCallback(() => setMobileRankMenu('mod'), [])
  const closeMobileModMenu = useCallback(
    () => setMobileRankMenu((cur) => (cur === 'mod' ? null : cur)),
    [],
  )

  // 上游暂无可信物件数，不再使用榜单判定众数推算；仅在开关开启且后端返回原生字段时展示。
  const nativeNoteCount =
    showNoteCount &&
    typeof info?.noteCount === 'number' &&
    Number.isFinite(info.noteCount) &&
    info.noteCount > 0
      ? Math.round(info.noteCount)
      : undefined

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
    getPlayerNameColor: getChartPlayerNameColor,
    handleRowPointerEnter: onChartRowEnter,
    handleRowPointerLeave: onChartRowLeave,
    handleNamePointerEnter: onChartNameEnter,
    handleNamePointerLeave: onChartNameLeave,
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

  const handleDeleteMyScore = async () => {
    if (!chartId || deletingMyScore) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }
    const ok = await confirm({
      title: vt(lang, 'chart.action.deleteScoreConfirmTitle'),
      message: vt(lang, 'chart.action.deleteScoreConfirmMsg'),
      confirmLabel: vt(lang, 'chart.action.deleteMyScore'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return
    setDeletingMyScore(true)
    try {
      const resp = await operateScore({ chart_id: chartId, type: 'delmy' })
      const errKey = scoreOperationErrorKey(resp?.code)
      if (!errKey) {
        toast(vt(lang, 'chart.action.deleteScoreOk'), 'success')
        loadRanking()
      } else if (resp?.code === -2) {
        toast(vt(lang, 'chart.action.deleteScoreNoItem'), 'error')
      } else if (resp?.code === -3) {
        toast(vt(lang, 'chart.action.deleteScoreCooldown'), 'error')
      } else {
        toast(t(errKey), 'error')
      }
    } catch {
      toast(t(SCORE_OP_FALLBACK_KEY), 'error')
    } finally {
      setDeletingMyScore(false)
    }
  }

  const handlePromoteChart = async () => {
    if (!chartId || promoting) return
    const ok = await confirm({
      title: vt(lang, 'chart.action.promoteConfirmTitle'),
      message: vt(lang, 'chart.action.promoteConfirmMsg', { cid: chartId }),
      confirmLabel: vt(lang, 'chart.action.promote'),
      cancelLabel: ct(lang, 'common.cancel'),
    })
    if (!ok) return
    setPromoting(true)
    try {
      const resp = await promoteChart({ cid: chartId })
      if (resp?.code === 0) {
        toast(vt(lang, 'chart.action.promoteOk'), 'success')
      } else {
        toast(String((resp as { message?: string } | undefined)?.message || t('Operation failed')), 'error')
      }
    } catch {
      toast(t('Operation failed'), 'error')
    } finally {
      setPromoting(false)
    }
  }

  const handleDeleteChart = async () => {
    if (!chartId || deletingChart) return
    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }
    const chartLabel = info?.version ? `${displayTitle} · ${info.version}` : displayTitle
    const ok = await confirm({
      title: vt(lang, 'chart.action.deleteConfirmTitle'),
      message: vt(lang, 'chart.action.deleteConfirmMsg', { cid: chartId, name: chartLabel }),
      confirmLabel: vt(lang, 'chart.action.deleteConfirmBtn'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return
    setDeletingChart(true)
    try {
      const resp = await operateWikiPage('del', { key: `chart_${chartId}` })
      if (resp && typeof resp.code === 'number' && resp.code < 0) {
        toast(String(resp.message || vt(lang, 'chart.action.deleteFailed')), 'error')
        return
      }
      toast(vt(lang, 'chart.action.deleteOk'), 'success')
      navigate(info?.sid ? `/song/${info.sid}` : '/all_chart', { replace: true })
    } catch (err) {
      if (err instanceof BizError && err.code === -1000) {
        openAuth('signin')
        return
      }
      const msg =
        err instanceof Error && err.message ? err.message : vt(lang, 'chart.action.deleteFailed')
      toast(msg, 'error')
    } finally {
      setDeletingChart(false)
    }
  }

  const loadChartDownloads = useCallback(
    async (targetCid: number) => {
      const token = ++dlReqTokenRef.current
      setDlLoading(true)
      setDlError('')
      try {
        const resp: any = await fetchChartDownload(targetCid)
        if (token !== dlReqTokenRef.current) return
        if (resp?.code !== undefined && Number(resp.code) !== 0) {
          setDlItems([])
          setDlError(vt(lang, Number(resp.code) === -1000 ? 'chartDl.needLogin' : 'chartDl.error'))
          return
        }
        const p: any = resp?.data ?? resp
        const list = asArray<ChartDownloadItem>(p?.list ?? p?.items ?? p)
        setDlItems(list)
        dlFetchedForRef.current = targetCid
      } catch {
        if (token !== dlReqTokenRef.current) return
        setDlItems([])
        setDlError(vt(lang, 'chartDl.error'))
      } finally {
        if (token === dlReqTokenRef.current) setDlLoading(false)
      }
    },
    [lang]
  )

  useEffect(() => {
    if (!isLoggedIn) {
      setDlOpen(false)
      setDlItems([])
      setDlError('')
      dlFetchedForRef.current = null
    }
  }, [isLoggedIn])

  useEffect(() => {
    if (!dlOpen || !chartId || !isLoggedIn) return
    if (dlFetchedForRef.current === chartId) return
    void loadChartDownloads(chartId)
  }, [dlOpen, chartId, isLoggedIn, loadChartDownloads])

  // Center download popover under trigger button while respecting viewport margins (matching SiteHeader notifications)
  useLayoutEffect(() => {
    if (!dlOpen) return
    const syncPosition = () => {
      const wrap = dlWrapRef.current
      const drop = dlDropRef.current
      if (!wrap || !drop) return
      const anchor = wrap.getBoundingClientRect()
      const dropWidth = drop.offsetWidth
      const viewportW = document.documentElement.clientWidth
      const margin = 12
      const idealLeft = anchor.left + anchor.width / 2 - dropWidth / 2
      const clampedLeft = Math.max(margin, Math.min(idealLeft, viewportW - margin - dropWidth))
      drop.style.setProperty('--pop-left', `${Math.round(clampedLeft - anchor.left)}px`)
    }
    syncPosition()
    window.addEventListener('resize', syncPosition, { passive: true })
    return () => window.removeEventListener('resize', syncPosition)
  }, [dlOpen, dlLoading, dlItems.length])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 860px), (hover: none) and (pointer: coarse)')
    const sync = () => setIsCompactOrTouch(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (!dlOpen) return
    const onDown = (ev: PointerEvent) => {
      if (dlWrapRef.current && !dlWrapRef.current.contains(ev.target as Node)) {
        setDlOpen(false)
      }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setDlOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [dlOpen])

  const hasMyScore = useMemo(
    () => Boolean(sessionUid && rows.some((r) => r.uid === sessionUid)),
    [rows, sessionUid],
  )

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <BackLink
            fallback={info?.sid ? `/song/${info.sid}` : '/all_chart'}
            fallbackLabel={info?.sid ? t('song.eyebrow') : t('nav.charts')}
          />
          {chartId && isLoggedIn && (
            <div className="detail-crumb-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {chartId && chartPerms.canPromote && (
              <button
                type="button"
                className="btn-white btn-sm"
                disabled={promoting}
                onClick={() => void handlePromoteChart()}
              >
                {vt(lang, 'chart.action.promote')}
              </button>
            )}
            {chartId && isLoggedIn && (
              <div className="popover-anchor-wrap" ref={dlWrapRef}>
                <button
                  type="button"
                  className="btn-white btn-sm"
                  aria-haspopup="dialog"
                  aria-expanded={dlOpen}
                  onClick={() => setDlOpen((v) => !v)}
                >
                  {vt(lang, 'chart.action.download')}
                </button>

                {dlOpen && (
                  <>
                    {isCompactOrTouch && (
                      <div
                        className="clarity-pop-backdrop"
                        aria-hidden="true"
                        onPointerDown={(e) => {
                          e.stopPropagation()
                        }}
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          setDlOpen(false)
                        }}
                      />
                    )}
                    <div
                      ref={dlDropRef}
                      className="clarity-dropdown is-notify is-download-pop"
                      role="dialog"
                      aria-label={vt(lang, 'chartDl.title')}
                    >
                    <div className="notify-pop-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 14 }}>{vt(lang, 'chartDl.title')}</strong>
                        {!dlLoading && !dlError && dlItems.length > 0 && (
                          <span className="pill-tag num">
                            {vt(lang, 'chartDl.count', { count: dlItems.length })}
                          </span>
                        )}
                      </div>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>
                        c{chartId}
                      </span>
                    </div>

                    <div className="notify-pop-list-wrap">
                      <div ref={dlListRef} className="notify-pop-list download-pop-list">
                        {dlLoading ? (
                          <div className="download-pop-state" aria-busy="true">
                            <span className="loading-spinner" aria-hidden="true" />
                            <span>{vt(lang, 'chartDl.loading')}</span>
                          </div>
                        ) : dlError ? (
                          <div className="download-pop-state is-error">
                            <span>{dlError}</span>
                            <button
                              type="button"
                              className="btn-ghost"
                              onClick={() => {
                                dlFetchedForRef.current = null
                                void loadChartDownloads(chartId)
                              }}
                            >
                              {vt(lang, 'chartDl.retry')}
                            </button>
                          </div>
                        ) : dlItems.length === 0 ? (
                          <p className="download-pop-empty">{vt(lang, 'chartDl.empty')}</p>
                        ) : (
                          dlItems.map((it, idx) => {
                            const safeUrl = sanitizeExternalUrl(it.url, { allowProtocolRelative: true })
                            const fileName = it.name || `File #${idx + 1}`
                            const fileExt = getFileExtLabel(fileName)
                            if (!safeUrl) {
                              return (
                                <div key={`${fileName}-${idx}`} className="download-pop-item is-disabled">
                                  <div className="download-pop-main">
                                    <span className="download-pop-name" title={fileName}>
                                      {fileName}
                                    </span>
                                    {fileExt && <span className="download-pop-ext mono">{fileExt}</span>}
                                  </div>
                                </div>
                              )
                            }
                            return (
                              <a
                                key={`${fileName}-${idx}`}
                                className="download-pop-item"
                                href={safeUrl}
                                download={it.name}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <div className="download-pop-main">
                                  <span className="download-pop-name" title={fileName}>
                                    {fileName}
                                  </span>
                                  {fileExt && <span className="download-pop-ext mono">{fileExt}</span>}
                                </div>
                                <span className="download-pop-action" aria-hidden="true">
                                  <svg
                                    width="15"
                                    height="15"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    <path d="M12 3v12" />
                                    <path d="m7 10 5 5 5-5" />
                                    <path d="M5 20h14" />
                                  </svg>
                                </span>
                              </a>
                            )
                          })
                        )}
                      </div>
                      <OverlayScrollbar targetRef={dlListRef} />
                    </div>
                  </div>
                  </>
                )}
              </div>
            )}
            {chartId && chartPerms.canEdit && (
              <Link href={`/chart/${chartId}/edit`} className="btn-white btn-sm">
                {t('chart.edit.open')}
              </Link>
            )}
            {chartId && chartPerms.canMerge && (
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => setMoveDialogOpen(true)}
              >
                {vt(lang, 'chart.action.move')}
              </button>
            )}
            {chartId && chartPerms.canDelete && (
              <button
                type="button"
                className="btn-danger-soft btn-sm"
                disabled={deletingChart}
                onClick={() => void handleDeleteChart()}
              >
                {deletingChart ? vt(lang, 'chart.action.deleting') : vt(lang, 'chart.action.delete')}
              </button>
            )}
              </div>
            )}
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
                    {formatChartModeLabel(info)}
                  </span>
                  {typeBadge && (
                    <span className={typeBadge.className}>
                      {typeBadge.label}
                    </span>
                  )}
                  {info?.freeStyle === 1 && (
                    <span className="pill-tag">{t('charts.badge.freestyle')}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="detail-hero-body is-chart">
              <div className="chart-hero-lead" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

                    <div className="chart-hero-credits" style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', fontSize: 13, color: 'var(--ink-500)' }}>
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

              <div className="chart-hero-panel">
                <div className={`chart-specs-grid${showNoteCount ? ' has-notes' : ''}`}>
                  <div className="chart-spec-cell">
                    <span className="chart-spec-label">{t('chart.edit.field.level')}</span>
                    <strong className="chart-spec-val num">
                      {loadingInfo && chartLevel === undefined ? (
                        <span className="skel-block chart-spec-skel" aria-hidden="true" />
                      ) : chartLevel !== undefined ? (
                        `Lv.${chartLevel}`
                      ) : (
                        '—'
                      )}
                    </strong>
                  </div>

                  <div className="chart-spec-cell">
                    <span className="chart-spec-label">{vt(lang, 'chart.spec.length')}</span>
                    <strong className="chart-spec-val num">
                      {loadingInfo && !chartLength ? (
                        <span className="skel-block chart-spec-skel" aria-hidden="true" />
                      ) : (
                        formatDuration(chartLength)
                      )}
                    </strong>
                  </div>

                  <div className="chart-spec-cell">
                    <span className="chart-spec-label">{vt(lang, 'chart.spec.bpm')}</span>
                    <strong className="chart-spec-val num">
                      {loadingPageExtra && chartBpm === undefined ? (
                        <span className="skel-block chart-spec-skel" aria-hidden="true" />
                      ) : (
                        formatBpm(chartBpm)
                      )}
                    </strong>
                  </div>

                  {showNoteCount && (
                    <div className="chart-spec-cell" title={vt(lang, 'chart.spec.notesHint')}>
                      <span className="chart-spec-label">{vt(lang, 'chart.spec.notes')}</span>
                      <strong className="chart-spec-val num">
                        {loadingInfo && nativeNoteCount === undefined ? (
                          <span className="skel-block chart-spec-skel" aria-hidden="true" />
                        ) : nativeNoteCount !== undefined ? (
                          nativeNoteCount.toLocaleString()
                        ) : (
                          '—'
                        )}
                      </strong>
                    </div>
                  )}
                </div>

                <div className="chart-community-row">
                  <div
                    className="chart-rating-block"
                    title={
                      totalVotes > 0
                        ? `${info?.like ?? 0} ${t('chart.score.like')} · ${info?.dislike ?? 0} ${t('chart.score.dislike')}`
                        : undefined
                    }
                  >
                    <div className="chart-rating-head">
                      <div className="chart-rating-lead">
                        <span className="chart-community-label">{t('chart.score.title')}</span>
                        <strong className="chart-rating-score mono num">
                          {hasRating ? `${score5} / 5` : '--'}
                        </strong>
                      </div>
                      {hasRating && (
                        <span className="meter-rating-badge num">
                          {t('chart.score.percent', { value: positivePct })}
                        </span>
                      )}
                    </div>
                    <span className="meter-track chart-rating-track">
                      <i style={{ inlineSize: hasRating ? `${positivePct}%` : '0%' }} />
                    </span>
                  </div>

                  <div className="chart-hot-block">
                    <span className="chart-community-label">{t('chart.meta.hot')}</span>
                    <strong className="chart-hot-val num">
                      {loadingInfo && !chartHot ? '—' : chartHot.toLocaleString()}
                    </strong>
                  </div>
                </div>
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

            const hasInlineFirst5 =
              typeof slot.data.score === 'number' && Number.isFinite(slot.data.score)
            const matchedHit = hasInlineFirst5
              ? undefined
              : findFirst5Score(slot.data.uid, slot.data.time, slot.level)
            const matched: RespRankingItem | undefined = hasInlineFirst5
              ? {
                  uid: slot.data.uid,
                  username: slot.data.username,
                  score: slot.data.score!,
                  acc: slot.data.acc ?? 0,
                  combo: slot.data.combo ?? 0,
                  fc: slot.data.fc,
                  rank: slot.data.rank,
                  judge: slot.data.judge ?? slot.level,
                  best: slot.data.best,
                  cool: slot.data.cool,
                  good: slot.data.good,
                  miss: slot.data.miss,
                  mod: slot.data.mod,
                  time: slot.data.time,
                }
              : matchedHit?.item
            const popId = `first5-pop-${slot.key}`
            const isExactFirstRun =
              hasInlineFirst5 ||
              Boolean(matched?.time !== undefined && Math.abs(matched.time - slot.data.time) <= 120)
            const matchedMGrade =
              resolveMGrade({
                rank: matched?.rank,
                acc: matched?.acc,
                best: matched?.best,
                cool: matched?.cool,
                good: matched?.good,
                miss: matched?.miss,
                fc: matched?.fc,
              }) ?? 'M5'
            const matchedJudge = normalizeJudgeLevel(matched?.judge) ?? slot.level
            const gradeText = formatGradePill(matchedJudge, matchedMGrade)
            const isTopGrade = matchedMGrade === 'M5'
            const hasCounts = Boolean(
              matched &&
                (Number.isFinite(matched.best) ||
                  Number.isFinite(matched.cool) ||
                  Number.isFinite(matched.good) ||
                  Number.isFinite(matched.miss))
            )
            const hasMatchedMod = matched?.mod !== undefined && matched?.mod !== null
            const judgeName =
              matched?.judge !== undefined && JUDGE_LABELS[matched.judge]
                ? JUDGE_LABELS[matched.judge]
                : slot.label

            const isMobileOpen = openFirst5Key === slot.key

            return (
              <div
                key={slot.key}
                className={`first5-slot${isMobileOpen ? ' is-mobile-open' : ''}`}
              >
                <div className="first5-card-wrap">
                  <Link
                    href={`/player/${slot.data.uid}`}
                    className="first5-card"
                    aria-describedby={popId}
                  >
                    <AvatarImage
                      src={avatarUidUrl(slot.data.uid)}
                      seed={slot.data.uid}
                      ringUid={slot.data.uid}
                      showRing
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

                  <button
                    type="button"
                    className="first5-mobile-btn"
                    aria-expanded={isMobileOpen}
                    aria-controls={popId}
                    aria-label={ct(lang, 'chart.first5.detailLabel')}
                    onClick={() => setOpenFirst5Key((prev) => (prev === slot.key ? null : slot.key))}
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                      <path
                        d="M4.25 6.5 8 10.25 11.75 6.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>

                <div
                  id={popId}
                  className="first5-popover"
                  role={isMobileOpen ? 'region' : 'tooltip'}
                  aria-label={ct(lang, 'chart.first5.detailLabel')}
                >
                  {matched ? (
                    <>
                      <div className="first5-pop-head">
                        <div className="first5-pop-badges">
                          <span className={`judge-dot is-j${matchedJudge}`} />
                          <span className={`pill-tag${isTopGrade ? ' is-ink' : ''}`}>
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
                          <span className="first5-pop-judge">{judgeName}</span>
                          {hasMatchedMod && (
                            <ModIcons
                              value={matched.mod}
                              size={14}
                              showLabels
                              variant="chip"
                              none
                              noneLabel={t('chart.ranking.mod.none')}
                            />
                          )}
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
                          <span className="pill-tag is-ink">{formatGradePill(slot.level, 'M5')}</span>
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
        <SubtabsBar
          activeKey={activeTab}
          extra={
            activeTab === 'wiki' && chartId ? (
              <Link href={`/wiki/?cid=${chartId}`} className="btn-ghost" style={{ paddingBlock: '0 11px' }}>
                {t('chart.wiki.viewFull')} →
              </Link>
            ) : undefined
          }
        >
          {(
            [
              ['ranking', t('chart.tab.ranking')],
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
              onClick={() => {
                setJudgeMenuOpen(false)
                setMobileRankMenu(null)
                setActiveTab(tabId)
              }}
            >
              {label}
            </button>
          ))}
        </SubtabsBar>

        {/* Tab 1: Ranking */}
        {activeTab === 'ranking' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="mobile-folded-filters chart-rank-mobile-bar">
              <DockFilterMenu<0 | 1>
                value={pro}
                options={proFilterOptions}
                ariaLabel={t('chart.tab.ranking')}
                triggerLabel={mobileProLabel}
                open={mobileRankMenu === 'pro'}
                dockVisible
                align="start"
                portal
                className={`is-inline${pro === 1 ? ' is-filtered' : ''}`}
                onOpen={openMobileProMenu}
                onClose={closeMobileProMenu}
                onSelect={(val) => setPro(val)}
              />
              <DockFilterMenu<RankJudge>
                value={rankJudge}
                options={judgeFilterOptions}
                ariaLabel={ct(lang, 'chart.ranking.judge.label')}
                triggerIcon={rankJudge >= 0 ? <span className={`judge-dot is-j${rankJudge}`} /> : undefined}
                triggerLabel={mobileJudgeLabel}
                open={mobileRankMenu === 'judge'}
                dockVisible
                align="start"
                portal
                className={`is-inline${rankJudge >= 0 ? ' is-filtered' : ''}`}
                onOpen={openMobileJudgeMenu}
                onClose={closeMobileJudgeMenu}
                onSelect={(val) => setRankJudge(val)}
              />
              <DockFilterMenu<RankSort>
                value={rankSort}
                options={sortFilterOptions}
                ariaLabel={t('chart.ranking.sort')}
                triggerLabel={mobileSortLabel}
                open={mobileRankMenu === 'sort'}
                dockVisible
                align="end"
                portal
                className={`is-inline${rankSort !== 'score' ? ' is-filtered' : ''}`}
                onOpen={openMobileSortMenu}
                onClose={closeMobileSortMenu}
                onSelect={(val) => setRankSort(val)}
              />
              <DockFilterMenu<RankMod>
                value={rankMod}
                options={modFilterOptions}
                ariaLabel={t('chart.ranking.modFilter')}
                triggerLabel={mobileModLabel}
                open={mobileRankMenu === 'mod'}
                dockVisible
                align="end"
                portal
                className={`is-inline${rankMod !== 'all' ? ' is-filtered' : ''}`}
                onOpen={openMobileModMenu}
                onClose={closeMobileModMenu}
                onSelect={(val) => setRankMod(val)}
              />
            </div>

            {((isLoggedIn && hasMyScore) || canManageRanking) && (
              <div className="mobile-folded-filters chart-rank-mobile-actions">
                {isLoggedIn && hasMyScore && (
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={deletingMyScore}
                    onClick={() => void handleDeleteMyScore()}
                  >
                    {deletingMyScore && <span className="loading-spinner" aria-hidden="true" />}
                    {vt(lang, 'chart.action.deleteMyScore')}
                  </button>
                )}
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
            )}

            <div className="filter-bar chart-rank-filter-bar desktop-expanded-filters">
              <div className="chart-rank-controls-row" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="chart-rank-primary-group" style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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
                  <span
                    className="chart-rank-sep"
                    style={{ inlineSize: 1, blockSize: 16, background: 'var(--hairline-mid)', marginInline: 4 }}
                    aria-hidden="true"
                  />
                  <DockFilterMenu<RankJudge>
                    value={rankJudge}
                    options={judgeFilterOptions}
                    ariaLabel={ct(lang, 'chart.ranking.judge.label')}
                    triggerIcon={rankJudge >= 0 ? <span className={`judge-dot is-j${rankJudge}`} /> : undefined}
                    triggerLabel={
                      rankJudge >= 0 ? JUDGE_LABELS[rankJudge] : ct(lang, 'chart.ranking.judge.all')
                    }
                    open={judgeMenuOpen}
                    dockVisible
                    align="start"
                    portal
                    className={`is-inline${rankJudge >= 0 ? ' is-filtered' : ''}`}
                    onOpen={() => setJudgeMenuOpen(true)}
                    onClose={() => setJudgeMenuOpen(false)}
                    onSelect={(val) => setRankJudge(val)}
                  />
                </div>
                <span
                  className="chart-rank-sep is-group-sep"
                  style={{ inlineSize: 1, blockSize: 16, background: 'var(--hairline-mid)', marginInline: 4 }}
                  aria-hidden="true"
                />
                <div className="chart-rank-sort-group" style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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
              </div>

              <div className="chart-rank-mod-group" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {(
                  [
                    ['all', t('chart.ranking.mod.all')],
                    ['noMod', t('chart.ranking.noMod')],
                    ['noSpeed', t('chart.ranking.noSpeed')],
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

                {isLoggedIn && hasMyScore && (
                  <button
                    type="button"
                    className="btn-danger-soft"
                    disabled={deletingMyScore}
                    onClick={() => void handleDeleteMyScore()}
                  >
                    {deletingMyScore && <span className="loading-spinner" aria-hidden="true" />}
                    {vt(lang, 'chart.action.deleteMyScore')}
                  </button>
                )}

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
                  <div className="rank-head-col is-num" role="columnheader">MOD</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.level')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.score')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.acc')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.combo')}</div>
                  <div className="rank-head-col is-num" role="columnheader">{t('chart.ranking.time')}</div>
                </div>
                <div className="rank-board-body" role="rowgroup">
                  {loadingRanking ? (
                    <RankBoardSkeletonRows rows={8} cols={8} />
                  ) : rows.length === 0 ? (
                    <div className="rank-board-empty">{t('chart.ranking.empty')}</div>
                  ) : (
                    rows.map((item, idx) => {
                      const rankNo = item.ranking ?? idx + 1
                      const isTop3 = rankNo <= 3
                      const mGrade = resolveMGrade({
                        rank: item.rank,
                        acc: item.acc,
                        best: item.best,
                        cool: item.cool,
                        good: item.good,
                        miss: item.miss,
                        fc: item.fc,
                      })
                      const validJudge = normalizeJudgeLevel(item.judge)
                      const gradeText = formatGradePill(validJudge, mGrade)
                      const isTopGrade = mGrade === 'M5'
                      const modKeys = decodeModKeys(item.mod)
                      const hasModField = item.mod !== undefined && item.mod !== null
                      const hasCounts =
                        Number.isFinite(item.best) ||
                        Number.isFinite(item.cool) ||
                        Number.isFinite(item.good) ||
                        Number.isFinite(item.miss)
                      const hasTooltip = hasCounts || hasModField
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
                            item.uid > 0 ? 'is-clickable' : '',
                            isTop3 ? 'is-top3' : '',
                            isMe ? 'is-me' : '',
                            banner.visible ? 'has-banner' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onPointerEnter={(ev) => onChartRowEnter(item.uid, isTop3, ev.pointerType)}
                          onPointerLeave={() => onChartRowLeave(item.uid)}
                          onClick={(ev) => {
                            if (item.uid > 0) handleInteractiveRowClick(ev, `/player/${item.uid}`, navigate)
                          }}
                        >
                          {item.uid > 0 && (
                            <Link
                              href={`/player/${item.uid}`}
                              className="rank-row-hitarea"
                              tabIndex={-1}
                              aria-hidden="true"
                            />
                          )}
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

                          <div className="rank-cell-col" data-col="rank" role="cell">
                            <span
                              className={`rank-circle${rankNo === 1 ? ' is-top' : ''}${isTop3 ? ' is-podium' : ''}`}
                            >
                              {rankNo}
                            </span>
                          </div>
                          <div className="rank-cell-col" data-col="player" role="cell">
                            <div className="table-player-cell">
                              <AvatarImage
                                src={avatarUidUrl(item.uid)}
                                seed={item.uid}
                                ringUid={item.uid}
                                showRing
                                alt={item.username}
                                className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                                width={isTop3 ? 52 : 28}
                                height={isTop3 ? 52 : 28}
                              />
                              {(() => {
                                const nameColor = getChartPlayerNameColor(item.uid)
                                return (
                                  <Link
                                    href={`/player/${item.uid}`}
                                    className={`rank-player-name${isTop3 ? ' is-top3' : ''}${nameColor ? ' is-colored-name' : ''}`}
                                    style={
                                      nameColor
                                        ? ({ '--player-name-color': nameColor } as CSSProperties)
                                        : undefined
                                    }
                                    onPointerEnter={(ev) => onChartNameEnter(item.uid, ev.pointerType)}
                                    onPointerLeave={() => onChartNameLeave(item.uid)}
                                  >
                                    {item.username || t('chart.ranking.unknown')}
                                  </Link>
                                )
                              })()}
                            </div>
                          </div>
                          <div className="rank-cell-col is-num rank-mod-cell" data-col="mod" role="cell">
                            {modKeys.length > 0 && <ModIcons value={item.mod} size={24} />}
                          </div>
                          <div className="rank-cell-col is-num" data-col="grade" role="cell">
                            <ScoreGradeBadge
                              hasTooltip={hasTooltip}
                              ariaLabel={`${gradeText} ${t('chart.ranking.level')}`}
                              pill={
                                <>
                                  {validJudge !== undefined && (
                                    <span className={`judge-dot is-j${validJudge}`} />
                                  )}
                                  <span className={`pill-tag${isTopGrade ? ' is-ink' : ''}`}>
                                    {gradeText}
                                  </span>
                                </>
                              }
                              tooltip={
                                hasTooltip ? (
                                  <>
                                    {hasCounts && (
                                      <div>
                                        B:{item.best ?? 0} · C:{item.cool ?? 0} · G:{item.good ?? 0} · M:{item.miss ?? 0}
                                      </div>
                                    )}
                                    {hasModField && (
                                      <ModIcons
                                        value={item.mod}
                                        size={15}
                                        showLabels
                                        variant="tooltip"
                                        none
                                        noneLabel={t('chart.ranking.mod.none')}
                                      />
                                    )}
                                  </>
                                ) : undefined
                              }
                            />
                          </div>
                          <div className="rank-cell-col is-num table-score-val" data-col="score" role="cell">
                            {Number.isFinite(item.score) ? item.score.toLocaleString() : '—'}
                          </div>
                          <div className="rank-cell-col is-num" data-col="acc" role="cell">
                            {Number.isFinite(item.acc) ? `${item.acc.toFixed(2)}%` : '—'}
                          </div>
                          <div className="rank-cell-col is-num table-combo-cell" data-col="combo" role="cell">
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
                            data-col="time"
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

            {chartId && !loadingRanking && (
              <div className="rank-board-foot">
                <Link href={`/score/${chartId}`} className="rank-board-more-link">
                  <span>{ct(lang, 'chart.ranking.fullBoard')}</span>
                  <span className="rank-board-more-arrow" aria-hidden="true">→</span>
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Donate */}
        {activeTab === 'donate' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <form
              className="surface-sheet field-inline-row"
              onSubmit={handleDonateSubmit}
              style={{ gap: 12, flexWrap: 'wrap' }}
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
              <button type="submit" className="btn-ink" disabled={donating}>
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
                {donates.map((item, idx) => {
                  const donateInner = (
                    <>
                      <div className="table-player-cell">
                        <AvatarImage
                          src={item.uid ? avatarUidUrl(item.uid) : undefined}
                          seed={item.uid}
                          ringUid={item.uid}
                          showRing
                          alt={item.username ?? ''}
                          className="avatar-img avatar-sm"
                          width={28}
                          height={28}
                        />
                        <strong style={{ fontWeight: 600, color: 'var(--ink-900)' }}>
                          {item.username || (item.uid ? `UID ${item.uid}` : '—')}
                        </strong>
                        <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                          {item.time ? new Date(item.time * 1000).toLocaleDateString() : ''}
                        </span>
                      </div>
                      <span className="pill-tag is-ink mono num">
                        {t('chart.donate.gold', { value: item.gold })}
                      </span>
                    </>
                  )
                  return item.uid ? (
                    <Link
                      key={`${item.uid}-${item.time}-${idx}`}
                      href={`/player/${item.uid}`}
                      className="topic-card"
                    >
                      {donateInner}
                    </Link>
                  ) : (
                    <div key={`${item.uid}-${item.time}-${idx}`} className="topic-card">
                      {donateInner}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Wiki */}
        {activeTab === 'wiki' && chartId && (
          <WikiViewer cid={chartId} emptyText={t('chart.wiki.empty')} />
        )}
      </section>

      {/* Persistent Expanded Chart Message Board (always visible below tabs, never hidden on tab switch) */}
      {chartId && (
        <section
          id="chart-comments"
          className="section-block"
          aria-label={vt(lang, 'daily.lounge.title')}
        >
          <div className="section-bar">
            <h2>{vt(lang, 'daily.lounge.title')}</h2>
          </div>
          <CommentThread
            resetKey={chartId}
            fetchComments={fetchChartCommentsCb}
            submitComment={submitChartCommentCb}
            deleteComment={deleteChartCommentCb}
          />
        </section>
      )}

      {chartId && (
        <ChartMoveDialog
          open={moveDialogOpen}
          onClose={() => setMoveDialogOpen(false)}
          chartId={chartId}
          chartLabel={info?.version ? `${displayTitle} · ${info.version}` : displayTitle}
          currentSid={info?.sid}
          currentSongTitle={displayTitle}
          onMoved={() => setChartReloadNonce((n) => n + 1)}
        />
      )}
    </>
  )
}

export default ChartPage
