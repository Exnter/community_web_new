import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, Fragment, type ReactNode } from 'react'
import {
  fetchPlayerAchievements,
  fetchPlayerActivity,
  fetchPlayerAllRank,
  fetchPlayerCharts,
  fetchPlayerInfo,
  fetchPlayerLabels,
  fetchPlayerRecentScores,
  getSession,
  isAbortError,
  togglePlayerFriend,
  type RespPlayerAchieveItem,
  type RespPlayerActivityItem,
  type RespPlayerAllRankItem,
  type RespPlayerChartItem,
  type RespPlayerInfoData,
  type RespPlayerLabelItem,
  type RespPlayerRecentScoreItem,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import {
  achieveCoverUrl,
  avatarUrl,
  chartTypeBadge,
  coverUrl,
  modeLabel,
  playerBannerUrl,
  playerLabelUrl,
  playerRingUrl,
} from '../../utils/formatters'
import { formatChartModeLabel } from '../../utils/chartMode'
import { chartStatsForMode, groupBadgeTone, isRedName, regionMap, resolvePlayerNameColor } from '../../utils/profile'
import { seedPlayerNameColor, seedPlayerRing } from '../../hooks/usePlayerBanners'
import { parsePositiveIntId, sanitizeHref } from '../../utils/security'
import { ct } from '../../utils/clarityText'
import {
  localizeAchievement,
  localizePlayerActivity,
  localizeRelativeTime,
} from '../../utils/serverText'
import { vt } from '../../utils/v3Text'
import { formatGradePill, normalizeJudgeLevel, resolveMGrade } from '../../utils/scoreGrade'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import AvatarImage from '../../components/AvatarImage'
import BackLink from '../../components/BackLink'
import WikiViewer from '../../components/WikiViewer'
import ClarityDialog from '../../components/ClarityDialog'
import ModeIcon from '../../components/ModeIcon'
import BeatmapCardBg, { pickBeatmapBgUrl } from '../../components/BeatmapCardBg'
import ExpandableRegion, { ExpandChevron } from '../../components/ExpandableRegion'
import { DanModes } from '../../components/DanModes'
import { danSummary } from '../../components/danDisplay'
import { useDanSets } from '../../components/useDanSets'
import { useFeatureFlag } from '../../config/features'
import { applyServerDanVisibility, type ProfileModuleId } from '../../utils/profileLayout'
import { useProfileLayout } from '../../hooks/useProfileLayout'
import LoadMoreButton from '../../components/LoadMoreButton'
import { ModIcons, decodeModKeys } from '../../components/ModIcons'
import { BeatmapSkeletonGrid } from '../../components/Skeletons'
import { usePageAmbient } from '../../context/AmbientBackdropContext'

const formatChartLength = (sec?: number): string => {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return ''
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

type CollectionFilter = 'all' | 'milestones' | 'events' | 'puzzle'

type NormalizedAchieve = {
  key: string
  id: number
  name: string
  desc: string
  cover: string
  type: number
  time: number
  count: number
}

const LABEL_STEP = 258 + 12
const LABEL_INTERVAL_MS = 2800

const parsePlayerId = (pathname: string, search: string): number | undefined => {
  const achMatch = pathname.match(/\/accounts\/user\/achieve\/(\d+)/)
  if (achMatch) return parsePositiveIntId(achMatch[1])
  const match = pathname.match(/(?:\/player\/|\/accounts\/user\/)(\d+)/)
  if (match) return parsePositiveIntId(match[1])
  return parsePositiveIntId(new URLSearchParams(search).get('uid'))
}

const isAchieveRoute = (pathname: string) =>
  /\/accounts\/user\/achieve\/\d+/.test(pathname)

const GROUP_NAMES: Record<number, string> = {
  2: 'Admin',
  3: 'Publisher',
  5: 'Editor',
  6: 'Artist',
  7: 'Architect',
  8: 'Assistant',
  9: 'Organizer',
  11: 'Sponsor',
}

const getGroupBadges = (info?: RespPlayerInfoData): string[] => {
  if (!info) return []
  const badges: string[] = []
  if (info.group_list?.length) {
    for (const g of info.group_list) {
      if (g.id !== undefined && g.id <= 1) continue
      const label = g.name?.trim() || (g.id !== undefined ? GROUP_NAMES[g.id] : undefined)
      if (label && !badges.includes(label)) badges.push(label)
    }
    if (badges.length > 0) return badges
  }
  if (info.group?.length) {
    const order = [2, 3, 8, 9, 5, 6, 7, 11]
    for (const id of order) {
      if (info.group.includes(id) && GROUP_NAMES[id]) {
        badges.push(GROUP_NAMES[id])
      }
    }
  }
  return badges
}

const normalizeAchievements = (rawList: RespPlayerAchieveItem[]): NormalizedAchieve[] => {
  const map = new Map<string, NormalizedAchieve>()
  for (const item of rawList) {
    const meta = item.achieve
    const id = Number(item.achieve_id ?? meta?.id ?? item.id ?? 0)
    const name = (meta?.name ?? item.name ?? '').trim() || `#${id}`
    const desc = (meta?.desc ?? item.desc ?? '').trim()
    const cover = achieveCoverUrl(meta?.cover ?? item.cover)
    const type = Number(meta?.type ?? item.type ?? 3)
    const time = Number(item.time ?? 0)
    const key = id > 0 ? `${id}` : `${name}-${type}`
    const existing = map.get(key)
    if (existing) {
      existing.count += 1
      if (time > existing.time) existing.time = time
    } else {
      map.set(key, { key, id, name, desc, cover, type, time, count: 1 })
    }
  }
  return Array.from(map.values())
}

const extractRecentScores = (
  data?: RespPlayerRecentScoreItem[] | { data?: RespPlayerRecentScoreItem[]; list?: RespPlayerRecentScoreItem[] }
): RespPlayerRecentScoreItem[] => {
  if (!data) return []
  if (Array.isArray(data)) return data
  return data.data ?? data.list ?? []
}

const toDateValue = (raw?: number | string): Date | undefined => {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw === 'number') {
    if (raw <= 0) return undefined
    const ms = raw <= 10_000_000_000 ? raw * 1000 : raw
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  const num = Number(raw)
  if (Number.isFinite(num)) {
    if (num <= 0) return undefined
    const ms = num <= 10_000_000_000 ? num * 1000 : num
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? undefined : d
}

const formatAge = (birth?: number | string): number | undefined => {
  const d = toDateValue(birth)
  if (!d) return undefined
  const now = new Date()
  let age = now.getUTCFullYear() - d.getUTCFullYear()
  const monthDiff = now.getUTCMonth() - d.getUTCMonth()
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < d.getUTCDate())) {
    age -= 1
  }
  return age >= 0 && age < 150 ? age : undefined
}

const TREND_COLS = 68
const TREND_MIN_CELLS = 2
const TREND_MAX_CELLS = 9

const buildAutoTrendColumns = (values: number[]): number[] | null => {
  const clean = values.filter((v) => Number.isFinite(v))
  if (clean.length < 2) return null

  const minV = Math.min(...clean)
  const maxV = Math.max(...clean)
  const span = maxV - minV
  const n = clean.length

  if (span < 1e-4) {
    return new Array(TREND_COLS).fill(Math.round((TREND_MIN_CELLS + TREND_MAX_CELLS) / 2))
  }

  const norm = clean.map((v) => (v - minV) / span)

  // Fritsch-Carlson monotone cubic Hermite interpolation in index space (dx = 1)
  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    slopes.push(norm[i + 1] - norm[i])
  }
  const tangents: number[] = new Array(n).fill(0)
  tangents[0] = slopes[0]
  tangents[n - 1] = slopes[n - 2]
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0
    } else {
      tangents[i] = 2 / (1 / slopes[i - 1] + 1 / slopes[i])
    }
  }

  const cols: number[] = []
  for (let c = 0; c < TREND_COLS; c++) {
    const pos = (c / (TREND_COLS - 1)) * (n - 1)
    const i = Math.min(n - 2, Math.floor(pos))
    const s = pos - i
    const s2 = s * s
    const s3 = s2 * s
    const h00 = 2 * s3 - 3 * s2 + 1
    const h10 = s3 - 2 * s2 + s
    const h01 = -2 * s3 + 3 * s2
    const h11 = s3 - s2
    const val = Math.max(
      0,
      Math.min(1, h00 * norm[i] + h10 * tangents[i] + h01 * norm[i + 1] + h11 * tangents[i + 1])
    )
    cols.push(Math.round(TREND_MIN_CELLS + val * (TREND_MAX_CELLS - TREND_MIN_CELLS)))
  }
  return cols
}

export function PlayerPage() {
  const { lang, t } = useI18n()
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid: sessionUid, openAuth } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const playerId = useMemo(
    () => parsePlayerId(location.pathname, location.search),
    [location.pathname, location.search]
  )
  const openedViaAchieveRoute = useMemo(
    () => isAchieveRoute(location.pathname),
    [location.pathname]
  )

  const [info, setInfo] = useState<RespPlayerInfoData | undefined>()
  const [infoLoading, setInfoLoading] = useState(false)
  const [infoError, setInfoError] = useState('')
  const danFeatureEnabled = useFeatureFlag('danCertification')
  const profileModuleLayoutEnabled = useFeatureFlag('profileModuleLayout')
  const profileLayout = useProfileLayout(playerId, profileModuleLayoutEnabled)
  const resolvedProfileModules = useMemo(
    () =>
      applyServerDanVisibility(
        profileLayout.modules,
        info && info.uid === playerId ? info.showDanCertification : undefined,
      ),
    [info, playerId, profileLayout.modules],
  )
  const danModuleVisible = useMemo(
    () => resolvedProfileModules.some((m) => m.id === 'dan' && m.visible),
    [resolvedProfileModules],
  )
  const danRequestUid =
    danFeatureEnabled &&
    danModuleVisible &&
    playerId &&
    info?.uid === playerId &&
    (info.showDanCertification === 1 || info.showDanCertification === null)
      ? playerId
      : undefined
  const {
    sets: danSets,
    state: danState,
    retry: retryDan,
    skipped: danSkipped,
    raw: danRaw,
  } = useDanSets(danRequestUid)
  const [bannerBroken, setBannerBroken] = useState(false)
  const [ringBroken, setRingBroken] = useState(false)
  const [bannerLightboxOpen, setBannerLightboxOpen] = useState(false)
  const [friendType, setFriendType] = useState<number>(0)
  const [friendBusy, setFriendBusy] = useState(false)
  const friendBusyRef = useRef(false)
  const playerIdRef = useRef<number | undefined>(playerId)
  playerIdRef.current = playerId
  const accountEpochRef = useRef(0)

  useEffect(() => {
    accountEpochRef.current += 1
    friendBusyRef.current = false
    setFriendBusy(false)
  }, [isLoggedIn, sessionUid])

  const [ranks, setRanks] = useState<RespPlayerAllRankItem[]>([])
  const [rankLoading, setRankLoading] = useState(false)
  const [rankError, setRankError] = useState('')
  const [selectedMode, setSelectedMode] = useState<number | undefined>(undefined)
  const perfTabsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = perfTabsRef.current
    if (!el) return
    const sync = () => {
      el.classList.toggle('has-scroll-left', el.scrollLeft > 4)
      el.classList.toggle('has-scroll-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    }
    sync()
    el.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null
    ro?.observe(el)
    return () => {
      el.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      ro?.disconnect()
    }
  }, [infoLoading, ranks.length, rankLoading, lang])

  const [recentScores, setRecentScores] = useState<RespPlayerRecentScoreItem[]>([])
  const [recentLoading, setRecentLoading] = useState(false)
  const [recentExpanded, setRecentExpanded] = useState(false)

  const [activities, setActivities] = useState<RespPlayerActivityItem[]>([])
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')
  const [activityExpanded, setActivityExpanded] = useState(false)

  const [charts, setCharts] = useState<RespPlayerChartItem[]>([])
  const [chartLoading, setChartLoading] = useState(false)
  const [chartsLoadingMore, setChartsLoadingMore] = useState(false)
  const [chartsHasMore, setChartsHasMore] = useState(false)
  const [chartsNext, setChartsNext] = useState<number | undefined>(undefined)
  const [chartError, setChartError] = useState('')
  const [chartsLoadMoreError, setChartsLoadMoreError] = useState('')
  const [chartsExpanded, setChartsExpanded] = useState(false)
  const chartsReqTokenRef = useRef(0)
  const chartsLoadingMoreRef = useRef(false)

  const [labels, setLabels] = useState<RespPlayerLabelItem[]>([])
  const [labelOffset, setLabelOffset] = useState(0)
  const [labelAnimate, setLabelAnimate] = useState(true)
  const [labelExpanded, setLabelExpanded] = useState(false)
  const [labelPaused, setLabelPaused] = useState(false)
  const [labelVisibleCount, setLabelVisibleCount] = useState(4)
  const [selectedLabel, setSelectedLabel] = useState<RespPlayerLabelItem | null>(null)
  const [renderedLabel, setRenderedLabel] = useState<RespPlayerLabelItem | null>(null)
  const labelViewportRef = useRef<HTMLDivElement>(null)
  const labelPrevHeightRef = useRef<number | null>(null)
  const prevLabelExpandedRef = useRef(false)

  const [achievements, setAchievements] = useState<NormalizedAchieve[]>([])
  const [achieveLoading, setAchieveLoading] = useState(false)
  const [achieveError, setAchieveError] = useState(false)
  const [collectionFilter, setCollectionFilter] = useState<CollectionFilter>('all')
  const [achieveExpanded, setAchieveExpanded] = useState(() => openedViaAchieveRoute)
  const [selectedAchieve, setSelectedAchieve] = useState<NormalizedAchieve | null>(null)
  const [renderedAchieve, setRenderedAchieve] = useState<NormalizedAchieve | null>(null)

  const [bioState, setBioState] = useState({ loading: true, hasContent: false })
  const [bioExpanded, setBioExpanded] = useState(false)
  const [metaExpanded, setMetaExpanded] = useState(false)
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 860px)').matches
      : false
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 860px)')
    const sync = () => setIsMobileViewport(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const handleBioStatus = useCallback((status: { loading: boolean; hasContent: boolean }) => {
    setBioState((prev) =>
      prev.loading === status.loading && prev.hasContent === status.hasContent ? prev : status
    )
  }, [])

  useEffect(() => {
    setLabelOffset(0)
    setLabelExpanded(false)
    setInfo(undefined)
    setLabels([])
    setAchievements([])
    setAchieveError(false)
    setRecentScores([])
    setActivities([])
    setCharts([])
    setRanks([])
    setSelectedAchieve(null)
    setSelectedLabel(null)
    setBannerBroken(false)
    setRingBroken(false)
    setBannerLightboxOpen(false)
    setFriendType(0)
    friendBusyRef.current = false
    setFriendBusy(false)
    setCollectionFilter('all')
    setSelectedMode(undefined)
    setRecentExpanded(false)
    setActivityExpanded(false)
    chartsReqTokenRef.current += 1
    chartsLoadingMoreRef.current = false
    setChartsLoadingMore(false)
    setChartsHasMore(false)
    setChartsNext(undefined)
    setChartsLoadMoreError('')
    setChartsExpanded(false)
    setBioExpanded(false)
    setMetaExpanded(false)
    setBioState({ loading: true, hasContent: false })
    setAchieveExpanded(openedViaAchieveRoute)

    if (!playerId || Number.isNaN(playerId)) {
      setInfoError(t('player.error.missingId'))
      setInfoLoading(false)
      setRankLoading(false)
      setRecentLoading(false)
      setActivityLoading(false)
      setChartLoading(false)
      setAchieveLoading(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    const { signal } = controller
    setInfoLoading(true)
    setActivityLoading(true)
    setChartLoading(true)
    setRankLoading(true)
    setRecentLoading(true)
    setAchieveLoading(true)
    setInfoError('')
    setActivityError('')
    setChartError('')
    setRankError('')

    fetchPlayerInfo({ uid: playerId }, { priority: 'high', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setInfoError(t('player.error.info'))
          setInfo(undefined)
          setAchieveLoading(false)
          return
        }
        const raw = resp.data ?? (resp as unknown as RespPlayerInfoData)
        setInfo({ ...raw, uid: raw.uid ?? playerId })
        seedPlayerRing(raw.uid ?? playerId, raw.ring)
        const rawFriend = Number(raw.friend_type ?? raw.friendType ?? raw.friend ?? 0)
        setFriendType(Number.isFinite(rawFriend) && rawFriend >= 0 ? rawFriend : 0)

        // Adopt inline `labels` from `/player/info` directly; only call legacy `/player/label` when omitted
        if (Array.isArray(raw.labels)) {
          setLabels(raw.labels)
        } else {
          fetchPlayerLabels({ uid: playerId }, { priority: 'normal', signal })
            .then((labelResp) => {
              if (!cancelled && labelResp.code === 0 && Array.isArray(labelResp.data)) {
                setLabels(labelResp.data)
              }
            })
            .catch(() => {
              // Ignore optional label fetch failure
            })
        }

        // Adopt inline `achievementCount`: skip `/account/achieve/list` entirely when count is 0
        const inlineAchCount =
          typeof raw.achievementCount === 'number' &&
          Number.isFinite(raw.achievementCount) &&
          raw.achievementCount >= 0
            ? raw.achievementCount
            : undefined
        if (inlineAchCount === 0) {
          setAchievements([])
          setAchieveLoading(false)
        } else {
          fetchPlayerAchievements({ uid: playerId }, { priority: 'normal', signal })
            .then((achResp) => {
              if (cancelled) return
              if (achResp.code !== 0) {
                setAchieveError(true)
                setAchievements([])
                return
              }
              const rawList = achResp.data?.list ?? achResp.data?.achievements ?? []
              setAchieveError(false)
              setAchievements(normalizeAchievements(rawList))
            })
            .catch((err) => {
              if (cancelled || isAbortError(err)) return
              setAchieveError(true)
              setAchievements([])
            })
            .finally(() => {
              if (!cancelled) setAchieveLoading(false)
            })
        }
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setInfoError(t('player.error.info'))
        setAchieveLoading(false)
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false)
      })

    fetchPlayerAllRank({ uid: playerId }, { priority: 'high', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setRankError(t('player.error.rank'))
          setRanks([])
        } else {
          const list = resp.data ?? []
          setRanks(list)
          if (list.length > 0) {
            const best = [...list].sort(
              (a, b) => (b.exp ?? b.value ?? 0) - (a.exp ?? a.value ?? 0)
            )[0]
            setSelectedMode(best?.mode)
          }
        }
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setRankError(t('player.error.rank'))
      })
      .finally(() => {
        if (!cancelled) setRankLoading(false)
      })

    fetchPlayerRecentScores({ uid: playerId }, { priority: 'normal', signal })
      .then((resp) => {
        if (!cancelled) {
          setRecentScores(resp.code === 0 ? extractRecentScores(resp.data) : [])
        }
      })
      .catch(() => {
        if (!cancelled) setRecentScores([])
      })
      .finally(() => {
        if (!cancelled) setRecentLoading(false)
      })

    fetchPlayerActivity({ uid: playerId }, { priority: 'normal', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setActivityError(t('player.error.activity'))
          setActivities([])
        } else {
          setActivities(resp.data ?? [])
        }
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setActivityError(t('player.error.activity'))
      })
      .finally(() => {
        if (!cancelled) setActivityLoading(false)
      })

    fetchPlayerCharts({ uid: playerId }, { priority: 'normal', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setChartError(t('player.error.charts'))
          setCharts([])
          setChartsHasMore(false)
          setChartsNext(undefined)
        } else {
          const items = resp.data ?? []
          const more = Boolean(resp.hasMore && resp.next !== undefined && items.length > 0)
          setCharts(items)
          setChartsHasMore(more)
          setChartsNext(more ? resp.next : undefined)
        }
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        console.error(err)
        setChartError(t('player.error.charts'))
        setChartsHasMore(false)
        setChartsNext(undefined)
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [isLoggedIn, openedViaAchieveRoute, playerId, sessionUid, t])

  const handleLoadMoreCharts = useCallback(async () => {
    if (!playerId || chartsLoadingMoreRef.current || !chartsHasMore || chartsNext === undefined) {
      return
    }
    const token = chartsReqTokenRef.current
    chartsLoadingMoreRef.current = true
    setChartsLoadingMore(true)
    setChartsLoadMoreError('')

    let cursor: number | undefined = chartsNext
    let more: boolean = chartsHasMore
    const pagesPerClick = 2

    try {
      for (let step = 0; step < pagesPerClick; step += 1) {
        if (!more || cursor === undefined) break
        const resp = await fetchPlayerCharts({ uid: playerId, from: cursor }, { priority: 'normal' })
        if (token !== chartsReqTokenRef.current) return
        if (resp.code !== 0 || !resp.data) {
          setChartsLoadMoreError(t('player.error.charts'))
          return
        }
        const batch = resp.data
        setCharts((prev) => {
          if (batch.length === 0) return prev
          const seen = new Set(prev.map((item) => item.cid))
          const fresh = batch.filter((item) => !seen.has(item.cid))
          return fresh.length > 0 ? [...prev, ...fresh] : prev
        })
        const nextCursor = resp.next
        more = Boolean(
          resp.hasMore && nextCursor !== undefined && nextCursor !== cursor && batch.length > 0
        )
        cursor = more ? nextCursor : undefined
        setChartsHasMore(more)
        setChartsNext(cursor)
      }
    } catch (err) {
      if (token !== chartsReqTokenRef.current) return
      console.error(err)
      setChartsLoadMoreError(t('player.error.charts'))
    } finally {
      if (token === chartsReqTokenRef.current) {
        chartsLoadingMoreRef.current = false
        setChartsLoadingMore(false)
      }
    }
  }, [chartsHasMore, chartsNext, playerId, t])

  // Auto-scroll straight to Achievements when opened via /accounts/user/achieve/:uid
  useEffect(() => {
    if (!openedViaAchieveRoute || achieveLoading) return
    const timer = window.setTimeout(() => {
      document
        .getElementById('sec-collection')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [achieveLoading, openedViaAchieveRoute])

  // Measure visible badge slots dynamically (disable JS loop on narrow touch viewports in favor of native swipe)
  const [isNarrowBadges, setIsNarrowBadges] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  )
  useEffect(() => {
    const el = labelViewportRef.current
    if (!el) return
    const measure = () => {
      setIsNarrowBadges(window.innerWidth <= 768)
      const innerWidth = Math.max(0, el.clientWidth - 16)
      const count = Math.max(1, Math.floor((innerWidth + 12) / LABEL_STEP))
      setLabelVisibleCount(count)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [labels.length])

  const canScrollLabels = !isNarrowBadges && labels.length > labelVisibleCount
  const canToggleLabels = canScrollLabels || (isNarrowBadges && labels.length > 2)

  useEffect(() => {
    if (!canScrollLabels || labelExpanded || labelPaused) return
    const timer = window.setInterval(() => {
      setLabelAnimate(true)
      setLabelOffset((prev) => (prev >= labels.length ? 1 : prev + 1))
    }, LABEL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [canScrollLabels, labelExpanded, labelPaused, labels.length])

  useEffect(() => {
    if (labelExpanded || !canScrollLabels || labelOffset < labels.length) return
    let raf1 = 0
    let raf2 = 0
    const resetTimer = window.setTimeout(() => {
      setLabelAnimate(false)
      setLabelOffset(0)
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setLabelAnimate(true)
        })
      })
    }, 560)
    return () => {
      window.clearTimeout(resetTimer)
      if (raf1) window.cancelAnimationFrame(raf1)
      if (raf2) window.cancelAnimationFrame(raf2)
    }
  }, [canScrollLabels, labelExpanded, labelOffset, labels.length])

  const sortedRanks = useMemo(
    () =>
      [...ranks].sort((a, b) => (b.exp ?? b.value ?? 0) - (a.exp ?? a.value ?? 0)),
    [ranks]
  )

  const activeRank = useMemo(() => {
    if (sortedRanks.length === 0) return undefined
    return sortedRanks.find((r) => r.mode === selectedMode) ?? sortedRanks[0]
  }, [selectedMode, sortedRanks])

  const canEditProfile = Boolean(isLoggedIn && playerId && sessionUid === playerId)
  const showBioSection = bioState.loading || bioState.hasContent || canEditProfile
  const showChartsSection = chartLoading || charts.length > 0

  const formatDuration = (seconds?: number, compact = false) => {
    if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
      return t('player.time.zero')
    }
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    const parts: string[] = []
    if (days > 0) parts.push(t('player.time.days', { value: days }))
    if (hours > 0) parts.push(t('player.time.hours', { value: hours }))
    if (!compact && (mins > 0 || (days === 0 && hours === 0))) {
      parts.push(t('player.time.minutes', { value: mins }))
    }
    if (parts.length === 0) parts.push(t('player.time.minutes', { value: mins }))
    return parts.join(' ')
  }

  const formatGender = (gender?: number) => {
    if (gender === 1) return t('player.gender.male')
    if (gender === 2) return t('player.gender.female')
    if (gender === 3) return t('player.gender.other')
    return t('player.gender.unknown')
  }

  const formatRegion = (area?: number) => {
    const meta = regionMap[area ?? 0] ?? regionMap[0]
    const translated = t(meta.labelKey)
    return translated === meta.labelKey ? meta.fallback : translated
  }

  const achieveTypeLabel = (type: number) => {
    if (type === 100) return ct(lang, 'player.achieve.typeEvent')
    if (type === 1) return ct(lang, 'player.achieve.typeHonor')
    return ct(lang, 'player.achieve.typeMilestone')
  }

  const openAchieveModal = (item: NormalizedAchieve) => {
    setRenderedAchieve(item)
    setSelectedAchieve(item)
  }

  const openLabelModal = (item: RespPlayerLabelItem) => {
    setRenderedLabel(item)
    setSelectedLabel(item)
  }

  const displayName = info?.name || info?.username || t('player.placeholder.name')
  // 旧 V3 个人主页的「红名」特性（active/active_type 非 0）
  const redName = isRedName((info ?? {}) as unknown as Record<string, unknown>)

  useEffect(() => {
    if (!info || !playerId || info.uid !== playerId) return
    seedPlayerNameColor(playerId, resolvePlayerNameColor(info as unknown as Record<string, unknown>))
  }, [info, playerId])
  const groupBadges = useMemo(() => getGroupBadges(info), [info])
  const bannerSrc = useMemo(
    () => playerBannerUrl(info?.banner ?? info?.banner_url ?? info?.bannerUrl),
    [info?.banner, info?.bannerUrl, info?.banner_url]
  )
  const hasBanner = Boolean(bannerSrc && !bannerBroken)
  const ringSrc = useMemo(() => playerRingUrl(info?.ring), [info?.ring])
  const hasRing = Boolean(ringSrc && !ringBroken)

  const handleToggleFriend = useCallback(async () => {
    if (!playerId || playerId <= 1 || friendBusyRef.current) return
    if (!isLoggedIn) {
      openAuth('signin')
      return
    }
    if (sessionUid && sessionUid === playerId) return
    const targetUid = playerId
    const expectedSessionUid = getSession()?.uid
    const epoch = accountEpochRef.current

    if (friendType > 0) {
      friendBusyRef.current = true
      let ok = false
      try {
        ok = await confirm({
          title: ct(lang, 'player.friend.removeConfirmTitle'),
          message: ct(lang, 'player.friend.removeConfirmBody').replace('{{name}}', displayName),
          confirmLabel: ct(lang, 'player.friend.removeAction'),
          cancelLabel: ct(lang, 'common.cancel'),
          danger: true,
        })
      } finally {
        if (!ok && epoch === accountEpochRef.current && playerIdRef.current === targetUid) {
          friendBusyRef.current = false
        }
      }
      if (!ok || epoch !== accountEpochRef.current || playerIdRef.current !== targetUid) {
        if (epoch === accountEpochRef.current && playerIdRef.current === targetUid) {
          friendBusyRef.current = false
        }
        return
      }
    } else {
      friendBusyRef.current = true
    }

    const currentSession = getSession()
    if (!currentSession || currentSession.uid <= 1 || currentSession.uid !== expectedSessionUid) {
      friendBusyRef.current = false
      toast(t('Operation failed'), 'error')
      return
    }

    setFriendBusy(true)
    try {
      const resp = await togglePlayerFriend(targetUid)
      if (epoch !== accountEpochRef.current || playerIdRef.current !== targetUid) return
      const code = resp && typeof resp === 'object' ? resp.code : -1
      if (code !== 0 && code !== 1 && code !== 2) {
        toast(t('Operation failed'), 'error')
        return
      }
      setFriendType(code)
      toast(
        ct(lang, code > 0 ? 'player.friend.added' : 'player.friend.removed'),
        'success',
      )
    } catch {
      if (epoch === accountEpochRef.current && playerIdRef.current === targetUid) {
        toast(t('Operation failed'), 'error')
      }
    } finally {
      if (epoch === accountEpochRef.current && playerIdRef.current === targetUid) {
        friendBusyRef.current = false
        setFriendBusy(false)
      }
    }
  }, [confirm, displayName, friendType, isLoggedIn, lang, openAuth, playerId, sessionUid, t, toast])

  usePageAmbient({
    imageUrl: hasBanner ? bannerSrc : undefined,
    mode: selectedMode,
  })

  const inlineAchieveCount =
    info?.uid === playerId && typeof info?.achievementCount === 'number' && Number.isFinite(info.achievementCount)
      ? info.achievementCount
      : 0
  const displayAchieveTotal =
    !achieveLoading && !achieveError ? achievements.length : achievements.length || inlineAchieveCount

  const milestoneAchieves = useMemo(
    () => achievements.filter((a) => a.type !== 100),
    [achievements]
  )
  const eventAchieves = useMemo(
    () => achievements.filter((a) => a.type === 100),
    [achievements]
  )
  const filteredAchieves = useMemo(() => {
    if (collectionFilter === 'milestones') return milestoneAchieves
    if (collectionFilter === 'events') return eventAchieves
    return achievements
  }, [achievements, collectionFilter, eventAchieves, milestoneAchieves])

  const displayLabels = useMemo(() => {
    if (labelExpanded || !canScrollLabels) return labels
    const cloneCount = Math.min(labels.length, labelVisibleCount + 1)
    return [...labels, ...labels.slice(0, cloneCount)]
  }, [canScrollLabels, labelExpanded, labelVisibleCount, labels])

  const lastPlayValue = info?.lastPlay ?? info?.last_play
  const playTimeValue = info?.playTime ?? info?.play_time
  const playedTimeValue = info?.playedTime ?? info?.played_time
  const goldIncomeValue = info?.goldD ?? info?.gold_d
  const areaValue = info?.area ?? info?.country
  // 「上架 / 未上架」联动当前选中的 mode（见 utils/profile.chartStatsForMode）
  const { stable: stableChartsValue, unstable: unstableChartsValue } = chartStatsForMode(
    info as unknown as Record<string, unknown> | undefined,
    activeRank?.mode,
  )
  // 创作谱面区块跨全部模式展示，标题总数优先采用玩家档案的全模式汇总（全部加载完毕后以真实条目数为准）
  const { stable: allStableCharts, unstable: allUnstableCharts } = chartStatsForMode(
    info as unknown as Record<string, unknown> | undefined,
    undefined,
  )
  const reportedTotalCharts = allStableCharts + allUnstableCharts
  const exactTotalCharts = !chartsHasMore
    ? charts.length
    : reportedTotalCharts > charts.length
      ? reportedTotalCharts
      : null
  const chartSlotValue = info?.chartSlot ?? info?.slot ?? info?.count_0

  const joinedDate = toDateValue(info?.regtime)
  const lastPlayDate = toDateValue(lastPlayValue)
  // 服务端只给本人下发 birth，其他会话用整数 age；兼容旧后端/本人态回落到 birth
  const ageVal =
    typeof info?.age === 'number' && Number.isInteger(info.age) && info.age >= 0 && info.age < 150
      ? info.age
      : formatAge(info?.birth)
  const chartKeyword = info?.username || displayName

  // Smoothly animate badge viewport block-size when expanding carousel <-> multi-row grid
  useLayoutEffect(() => {
    const prevExpanded = prevLabelExpandedRef.current
    prevLabelExpandedRef.current = labelExpanded
    const el = labelViewportRef.current
    const startH = labelPrevHeightRef.current
    labelPrevHeightRef.current = null
    if (!el || prevExpanded === labelExpanded || startH === null) return
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }
    el.style.transition = 'none'
    el.style.blockSize = ''
    const targetH = el.getBoundingClientRect().height
    if (Math.abs(targetH - startH) <= 2) {
      el.style.transition = ''
      return
    }
    el.style.blockSize = `${startH}px`
    void el.offsetHeight
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
      el.style.transition = ''
      el.style.blockSize = ''
    }
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target === el && ev.propertyName === 'block-size') finish()
    }
    el.addEventListener('transitionend', onEnd)
    el.style.transition = 'block-size 380ms var(--ease-apple-sheet)'
    el.style.blockSize = `${targetH}px`
    const timer = window.setTimeout(finish, 410)
    return () => {
      el.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
    }
  }, [labelExpanded])

  const numFmt = useMemo(() => new Intl.NumberFormat(lang), [lang])

  // Auto-scaled chronological accuracy trend rendered as spaced square-tile columns
  const perfTrendColumns = useMemo(() => {
    const modeMatches =
      activeRank?.mode !== undefined
        ? recentScores.filter(
            (s) => s.mode === activeRank.mode && typeof s.acc === 'number' && Number.isFinite(s.acc)
          )
        : []
    const scoreSource =
      modeMatches.length >= 2
        ? modeMatches
        : recentScores.filter((s) => typeof s.acc === 'number' && Number.isFinite(s.acc))

    if (scoreSource.length >= 2) {
      // API returns newest-first; reverse to chronological left-to-right
      const chronological = [...scoreSource].reverse().map((s) => s.acc as number)
      return buildAutoTrendColumns(chronological)
    }

    const modeAccs = sortedRanks
      .map((r) => r.acc)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    if (modeAccs.length >= 2) {
      return buildAutoTrendColumns(modeAccs.reverse())
    }
    return null
  }, [activeRank?.mode, recentScores, sortedRanks])

  return (
    <>
      {/* ===================================================================
          1. UNIFIED SINGLE-PIECE CLARITY PROFILE HEADER CARD
             (Optional Top Banner + Identity + Mode Tabs + Open Metrics)
         =================================================================== */}
      <section className="player-head-wrap">
        <div className="detail-crumb-row">
          <BackLink fallback="/page/all/player" fallbackLabel={t('nav.players')} />
          <div className="detail-crumb-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {playerId && (
              <span className="mono detail-crumb-uid">
                UID {playerId}
              </span>
            )}
            {canEditProfile && playerId && (
              <>
                <Link href="/accounts/friend" className="btn-white btn-sm">
                  {ct(lang, 'player.friend.myList')}
                </Link>
                <Link href="/accounts/config/profile" className="btn-white btn-sm">
                  {t('player.edit.open')}
                </Link>
              </>
            )}
            {playerId && playerId > 1 && (!isLoggedIn || (sessionUid && sessionUid !== playerId)) && (
              <>
                <button
                  type="button"
                  className={`friend-action-btn btn-white btn-sm${friendType === 2 ? ' is-mutual' : ''}`}
                  disabled={friendBusy}
                  title={
                    friendType > 0
                      ? ct(lang, 'player.friend.removeAction')
                      : ct(lang, 'player.friend.add')
                  }
                  onClick={() => void handleToggleFriend()}
                >
                  {friendType === 2 ? (
                    <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" aria-hidden="true">
                      <path
                        d="M3.2 6h9.6M10.4 3.6 12.8 6l-2.4 2.4M12.8 10H3.2M5.6 7.6 3.2 10l2.4 2.4"
                        stroke="currentColor"
                        strokeWidth="1.45"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : friendType === 1 ? (
                    <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" aria-hidden="true">
                      <path
                        d="m3.5 8.4 3 3 6-6.2"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" aria-hidden="true">
                      <path
                        d="M8 3.2v9.6M3.2 8h9.6"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                  <span>
                    {friendType === 2
                      ? ct(lang, 'player.friend.mutual')
                      : friendType === 1
                        ? ct(lang, 'player.friend.following')
                        : ct(lang, 'player.friend.add')}
                  </span>
                </button>
                {isLoggedIn && sessionUid && sessionUid !== playerId && (
                  <Link href={`/talk/user/${playerId}/${sessionUid}`} className="btn-white btn-sm">
                    {ct(lang, 'player.action.message')}
                  </Link>
                )}
              </>
            )}
          </div>
        </div>

        {infoError ? (
          <div className="clarity-notice is-error">{infoError}</div>
        ) : (
          <div
            className={`surface-sheet player-master-card${hasBanner ? ' has-banner' : ''}${infoLoading ? ' is-loading' : ''}`}
          >
            {/* Optional Seamless Edge-to-Edge Top Banner */}
            {hasBanner && bannerSrc && (
              <button
                type="button"
                className="player-master-banner"
                onClick={() => setBannerLightboxOpen(true)}
                aria-label={ct(lang, 'player.banner.preview')}
              >
                <img
                  src={bannerSrc}
                  alt={`${displayName} banner`}
                  referrerPolicy="no-referrer"
                  onError={() => setBannerBroken(true)}
                />
                <span className="player-master-banner-fade" aria-hidden="true" />
              </button>
            )}

            <div className="player-master-body">
              {/* Top Band: Identity + Non-Duplicated Lifetime Counters */}
              <header className={`player-master-identity${hasBanner ? ' has-banner' : ''}`}>
                <div className="player-identity">
                  <div className={`player-avatar-wrap${hasBanner ? ' has-banner' : ''}`}>
                    <AvatarImage
                      src={avatarUrl(info?.avatar, playerId ?? info?.uid)}
                      seed={playerId ?? info?.uid}
                      alt={displayName}
                      className="avatar-img avatar-xl"
                      width={76}
                      height={76}
                    />
                    {hasRing && ringSrc && (
                      <img
                        src={ringSrc}
                        alt=""
                        aria-hidden="true"
                        className="player-avatar-ring"
                        referrerPolicy="no-referrer"
                        onError={() => setRingBroken(true)}
                      />
                    )}
                  </div>
                  <div style={{ minInlineSize: 0 }}>
                    {infoLoading ? (
                      <div className="skel-block" style={{ inlineSize: 200, blockSize: 32 }} />
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h1 className={`player-display-name${redName ? ' is-red-name' : ''}`}>{displayName}</h1>
                          {groupBadges.map((badge) => (
                            <span key={badge} className={`pill-tag role-badge role-${groupBadgeTone(badge)}`}>
                              {badge}
                            </span>
                          ))}
                        </div>
                        <div className="player-subline">
                          <span className="player-subline-item">{formatRegion(areaValue)}</span>
                          {joinedDate && (
                            <>
                              <span className="player-subline-sep" aria-hidden="true">·</span>
                              <span className="player-subline-item num">
                                {t('player.profile.joinedLabel')} {joinedDate.toLocaleDateString(lang)}
                              </span>
                            </>
                          )}
                          <span className="player-subline-sep" aria-hidden="true">·</span>
                          <span className="player-subline-item num">
                            {lastPlayDate
                              ? `${t('player.profile.lastPlayLabel')} ${lastPlayDate.toLocaleDateString(lang)}`
                              : `${t('player.profile.lastPlayLabel')} ${t('player.profile.lastPlay.never')}`}
                          </span>
                        </div>
                        {info?.sign && <p className="player-sign-line">{info.sign}</p>}
                      </>
                    )}
                  </div>
                </div>

                {!infoLoading && info && (
                  <div className="player-headline-metrics">
                    <div className="player-headline-item">
                      <span>{t('player.profile.playTimeLabel')}</span>
                      <strong className="num">{formatDuration(playTimeValue, true)}</strong>
                    </div>
                    <div className="player-headline-item">
                      <span>{ct(lang, 'player.hero.achievements')}</span>
                      <strong className="num">{displayAchieveTotal}</strong>
                    </div>
                  </div>
                )}
              </header>

              {/* Collapsible Detailed Profile Metadata Drawer (Default Collapsed) */}
              {!infoLoading && info && (
                <>
                  <div
                    id="player-meta-drawer"
                    className={`player-meta-drawer${metaExpanded ? ' is-open' : ''}`}
                    aria-hidden={!metaExpanded}
                  >
                    <div className="player-meta-drawer-inner">
                      <dl className="player-master-meta-grid">
                        {!isMobileViewport && (
                          <>
                            <div className="player-master-meta-item">
                              <dt>{ct(lang, 'player.meta.region')}</dt>
                              <dd>{formatRegion(areaValue)}</dd>
                            </div>
                            <div className="player-master-meta-item">
                              <dt>{t('player.profile.joinedLabel')}</dt>
                              <dd className="num">
                                {joinedDate ? joinedDate.toLocaleDateString(lang) : t('player.profile.unknown')}
                              </dd>
                            </div>
                            <div className="player-master-meta-item">
                              <dt>{t('player.profile.lastPlayLabel')}</dt>
                              <dd className="num">
                                {lastPlayDate
                                  ? lastPlayDate.toLocaleDateString(lang)
                                  : t('player.profile.lastPlay.never')}
                              </dd>
                            </div>
                          </>
                        )}
                        <div className="player-master-meta-item">
                          <dt>{t('player.profile.goldLabel')}</dt>
                          <dd className="num">
                            {numFmt.format(info.gold ?? 0)}
                            {Boolean(goldIncomeValue) && (
                              <em className="player-kv-extra">+{numFmt.format(goldIncomeValue ?? 0)}</em>
                            )}
                          </dd>
                        </div>
                        <div className="player-master-meta-item">
                          <dt>{t('player.profile.genderLabel')}</dt>
                          <dd>{formatGender(info.gender)}</dd>
                        </div>
                        {ageVal !== undefined && (
                          <div className="player-master-meta-item">
                            <dt>{t('player.profile.ageLabel')}</dt>
                            <dd className="num">{ageVal}</dd>
                          </div>
                        )}
                        {Boolean(playedTimeValue) && (
                          <div className="player-master-meta-item">
                            <dt>{t('player.profile.chartsPlayedLabel')}</dt>
                            <dd className="num">{formatDuration(playedTimeValue)}</dd>
                          </div>
                        )}
                        {chartSlotValue !== undefined && chartSlotValue !== null && (
                          <div className="player-master-meta-item">
                            <dt>{t('player.profile.chartSlotLabel')}</dt>
                            <dd className="num">{chartSlotValue}</dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  </div>

                  {/* Broken Horizontal Divider with Centered Rounded Triangle Toggle */}
                  <button
                    type="button"
                    className={`player-meta-divider${metaExpanded ? ' is-open' : ''}`}
                    aria-expanded={metaExpanded}
                    aria-controls="player-meta-drawer"
                    aria-label={ct(lang, 'player.meta.title')}
                    onClick={() => setMetaExpanded((prev) => !prev)}
                  >
                    <span className="player-divider-line" aria-hidden="true" />
                    <span className="player-divider-caret" aria-hidden="true">
                      <svg width="13" height="8" viewBox="0 0 13 8" fill="none">
                        <path
                          d="M1.6 1.6 L6.5 6.1 L11.4 1.6 Z"
                          fill="currentColor"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    <span className="player-divider-line" aria-hidden="true" />
                  </button>
                </>
              )}

              {/* Integrated Bottom Band: Mode Switcher + 5 Open Metrics + Faint Square-Bar Backdrop */}
              {!infoLoading && info && (
                <div className="player-master-perf">
                  {perfTrendColumns && (
                    <div className="player-perf-grid-bg" aria-hidden="true">
                      {perfTrendColumns.map((count, colIdx) => (
                        <div key={colIdx} className="player-perf-grid-col">
                          {Array.from({ length: count }, (_, cellIdx) => (
                            <span key={cellIdx} className="player-perf-grid-cell" />
                          ))}
                        </div>
                      ))}
                    </div>
                  )}

                  {rankError && <div className="clarity-notice is-error">{rankError}</div>}

                  {rankLoading ? (
                    <div className="player-perf-tabs-row">
                      <div className="skel-block" style={{ inlineSize: 260, blockSize: 24 }} />
                    </div>
                  ) : (
                    sortedRanks.length > 0 && (
                      <div className="player-perf-tabs-row">
                        <div
                          ref={perfTabsRef}
                          className="player-perf-tabs"
                          role="tablist"
                          aria-label={ct(lang, 'player.aria.modes')}
                        >
                          {sortedRanks.map((r) => {
                            const isActive = activeRank?.mode === r.mode
                            return (
                              <button
                                key={r.mode}
                                type="button"
                                role="tab"
                                className={`player-perf-tab${isActive ? ' is-active' : ''}`}
                                aria-selected={isActive}
                                onClick={() => setSelectedMode(r.mode)}
                              >
                                <ModeIcon mode={r.mode} size={14} />
                                <span>{modeLabel(r.mode)}</span>
                                {r.rank && r.rank > 0 && (
                                  <em className="num">#{numFmt.format(r.rank)}</em>
                                )}
                              </button>
                            )
                          })}
                        </div>
                        {activeRank?.level !== undefined && (
                          <span className="player-perf-level mono num">Lv.{activeRank.level}</span>
                        )}
                      </div>
                    )
                  )}

                  <div className="player-perf-metrics">
                    <div className="player-perf-cell">
                      <span className="player-perf-label">{ct(lang, 'player.hero.expRank')}</span>
                      <strong className="player-perf-val num">
                        {activeRank?.rank && activeRank.rank > 0
                          ? `#${numFmt.format(activeRank.rank)}`
                          : ct(lang, 'player.hero.unranked')}
                      </strong>
                      <span className="player-perf-sub num">
                        {activeRank?.exp !== undefined ? `${numFmt.format(activeRank.exp)} EXP` : '—'}
                      </span>
                    </div>

                    <div className="player-perf-cell">
                      <span className="player-perf-label">{ct(lang, 'player.hero.mmRank')}</span>
                      <strong className="player-perf-val num">
                        {activeRank?.gradeRank && activeRank.gradeRank > 0
                          ? `#${numFmt.format(activeRank.gradeRank)}`
                          : '—'}
                      </strong>
                      <span className="player-perf-sub num">
                        {activeRank?.grade && activeRank.grade > 0
                          ? `${numFmt.format(activeRank.grade)} MM`
                          : '—'}
                      </span>
                    </div>

                    <div className="player-perf-cell">
                      <span className="player-perf-label">{t('player.stat.acc')}</span>
                      <strong className="player-perf-val num">
                        {activeRank?.acc !== undefined ? `${activeRank.acc.toFixed(2)}%` : '—'}
                      </strong>
                      <span className="player-perf-sub num">
                        {activeRank?.combo !== undefined
                          ? `${t('player.stat.combo')} ${numFmt.format(activeRank.combo)}`
                          : '—'}
                      </span>
                    </div>

                    <div className="player-perf-cell">
                      <span className="player-perf-label">{t('player.stat.playcount')}</span>
                      <strong className="player-perf-val num">
                        {activeRank?.pc !== undefined ? numFmt.format(activeRank.pc) : '—'}
                      </strong>
                    </div>

                    <div className="player-perf-cell">
                      <span className="player-perf-label">{ct(lang, 'player.hero.chartsSummary')}</span>
                      <strong className="player-perf-val num">
                        {stableChartsValue} / {unstableChartsValue}
                      </strong>
                      <span className="player-perf-sub num">
                        {playedTimeValue
                          ? formatDuration(playedTimeValue, true)
                          : chartSlotValue !== undefined && chartSlotValue !== null
                            ? `${t('player.profile.chartSlotLabel')} ${chartSlotValue}`
                            : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ===================================================================
          3. REORDERABLE CLARITY EDITORIAL STREAM
             Modules obey user's saved profileLayout order & visibility
             (default: Bio -> Dan -> Recent Scores -> Activity -> Badges -> Achievements -> Charts)
         =================================================================== */}
      {!infoError && (() => {
        const renderModuleSection = (moduleId: ProfileModuleId): ReactNode => {
          if (moduleId === 'bio') {
            if (!playerId || !showBioSection) return null
            return (
              <section className="section-block" data-profile-module="bio">
                <div className="section-bar">
                  <h2>{ct(lang, 'player.nav.bio')}</h2>
                  {bioState.hasContent && !isMobileViewport && (
                    <button
                      type="button"
                      className="btn-ghost expand-toggle-btn"
                      aria-expanded={bioExpanded}
                      onClick={() => setBioExpanded((prev) => !prev)}
                    >
                      {bioExpanded
                        ? ct(lang, 'player.bio.collapse')
                        : ct(lang, 'player.bio.expand')}
                      <ExpandChevron expanded={bioExpanded} />
                    </button>
                  )}
                </div>
                <WikiViewer
                  touid={playerId}
                  passLang
                  emptyText={t('player.wiki.empty')}
                  maxHeight={bioExpanded || isMobileViewport ? undefined : 360}
                  hideIfEmpty={!canEditProfile}
                  className="player-bio-body"
                  onStatusChange={handleBioStatus}
                />
              </section>
            )
          }

          if (moduleId === 'dan') {
            if (!danFeatureEnabled) return null
            const hasDanContent =
              danState === 'loading' ||
              danState === 'error' ||
              danSets.length > 0 ||
              danSkipped.length > 0 ||
              (import.meta.env.DEV && Boolean(danRaw))
            if (!hasDanContent) return null
            return (
              <div className="player-module-group" data-profile-module="dan">
                {danState === 'loading' && (
                  <section className="section-block dan-section" aria-busy="true">
                    <div className="section-bar">
                      <h2>{t('dan.title')}</h2>
                    </div>
                    <div className="surface-sheet dan-sheet">
                      <div className="dan-skeleton-head">
                        <div className="dan-skeleton-lead">
                          <div className="skel-block" style={{ inlineSize: 148, blockSize: 64, borderRadius: 10 }} />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className="skel-block" style={{ inlineSize: 108, blockSize: 24, borderRadius: 6 }} />
                            <div className="skel-block" style={{ inlineSize: 196, blockSize: 13, borderRadius: 5 }} />
                          </div>
                        </div>
                        <div className="skel-block" style={{ inlineSize: 164, blockSize: 14, borderRadius: 6 }} />
                      </div>
                      <div className="dan-skeleton-rows">
                        <div className="skel-block" style={{ inlineSize: '100%', blockSize: 38, borderRadius: 10 }} />
                        <div className="skel-block" style={{ inlineSize: '100%', blockSize: 38, borderRadius: 10 }} />
                      </div>
                    </div>
                  </section>
                )}
                {danState === 'error' && (
                  <section className="section-block dan-section">
                    <div className="section-bar">
                      <h2>{t('dan.title')}</h2>
                    </div>
                    <div className="surface-sheet dan-sheet" role="status">
                      <div className="dan-empty-state">
                        <p className="dan-empty-copy">{t('dan.error53')}</p>
                        <button type="button" className="btn-white btn-sm" onClick={retryDan}>
                          {t('dan.retry53')}
                        </button>
                      </div>
                    </div>
                  </section>
                )}
                {danSets.length > 0 && (
                  <DanModes
                    key={playerId}
                    sets={danSets}
                    mode={activeRank?.mode ?? selectedMode ?? danSets[0].mode}
                    rating={
                      info?.showDanRating !== 0 &&
                      (info?.showDanRating === 1 || info?.showDanRating === null)
                    }
                  />
                )}
                {danSkipped.length > 0 && (
                  <p className="dan-skipped-note num" role="status">
                    {t('dan.partial53')} ({danSkipped.length})
                  </p>
                )}
                {import.meta.env.DEV && Boolean(danRaw) && (
                  <details className="dan-debug-box">
                    <summary>
                      API /player/dan · {danSets.length} sets · skipped CID:{' '}
                      {danSkipped.join(', ') || '—'}
                    </summary>
                    <pre>{JSON.stringify(danSummary(danSets), null, 2)}</pre>
                    <a
                      className="dan-debug-download"
                      download="dan-summary.json"
                      href={`data:application/json;charset=utf-8,${encodeURIComponent(
                        JSON.stringify(danSummary(danSets), null, 2),
                      )}`}
                    >
                      ↓ dan-summary.json
                    </a>
                    <details className="dan-debug-nested">
                      <summary>Raw JSON · /player/dan</summary>
                      <pre>{JSON.stringify(danRaw, null, 2)}</pre>
                    </details>
                  </details>
                )}
              </div>
            )
          }

          if (moduleId === 'recent') {
            return (
              <section className="section-block" data-profile-module="recent">
              <div className="section-bar">
                <h2>
                  {ct(lang, 'player.recent.title')}
                  {recentScores.length > 0 && (
                    <span className="section-count-num num">({recentScores.length})</span>
                  )}
                </h2>
                {recentScores.length > 5 && (
                  <button
                    type="button"
                    className="btn-ghost expand-toggle-btn"
                    aria-expanded={recentExpanded}
                    onClick={() => setRecentExpanded((prev) => !prev)}
                  >
                    {recentExpanded
                      ? ct(lang, 'player.section.showLess')
                      : `${ct(lang, 'player.section.showMore')} (+${recentScores.length - 5})`}
                    <ExpandChevron expanded={recentExpanded} />
                  </button>
                )}
              </div>

              {recentLoading ? (
                <div className="score-feed-sheet">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="score-feed-row" style={{ pointerEvents: 'none' }}>
                      <div className="skel-block" style={{ inlineSize: 48, blockSize: 48, borderRadius: 8 }} />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <div className="skel-block" style={{ inlineSize: '52%', blockSize: 13 }} />
                        <div className="skel-block" style={{ inlineSize: '32%', blockSize: 11 }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : recentScores.length === 0 ? (
                <p className="player-empty-line">{ct(lang, 'player.recent.empty')}</p>
              ) : (() => {
                const renderScoreRow = (item: RespPlayerRecentScoreItem, idx: number) => {
                  const cid = item.chart_id ?? item.chart?.id
                  const song = item.chart?.song
                  const title = song?.title || (cid ? `Chart #${cid}` : 'Chart')
                  const version = item.chart?.display_version || item.chart?.version || ''
                  const cover = coverUrl(song?.cover_url || song?.cover)
                  const dateObj = toDateValue(item.time)
                  const timeText =
                    localizeRelativeTime(lang, item.time_from_now) ||
                    (dateObj ? dateObj.toLocaleDateString(lang) : '')
                  const judgeLevel =
                    normalizeJudgeLevel(item.judge) ?? normalizeJudgeLevel(item.judge_str)
                  const mGrade = resolveMGrade({
                    rank: item.rank,
                    acc: item.acc,
                    best: item.best,
                    cool: item.cool,
                    good: item.good,
                    miss: item.miss,
                    fc: item.fc,
                  })
                  const gradeText = formatGradePill(judgeLevel, mGrade)
                  const hasGradeDisplay = gradeText !== '-'
                  const isTopGrade = mGrade === 'M5'
                  const modSource =
                    item.mod !== undefined && item.mod > 0 ? item.mod : item.mod_str
                  const modKeys = decodeModKeys(modSource)
                  const hasModDisplay = modKeys.length > 0

                  return (
                    <div
                      key={`${cid ?? 0}-${item.time ?? idx}-${idx}`}
                      className={`score-feed-row${cid ? ' is-clickable' : ''}`}
                      onClick={(ev) => {
                        if (cid) handleInteractiveRowClick(ev, `/chart/${cid}`, navigate)
                      }}
                    >
                      {cid && (
                        <Link
                          href={`/chart/${cid}`}
                          className="score-feed-hitarea"
                          tabIndex={-1}
                          aria-hidden="true"
                        />
                      )}
                      <img
                        src={cover}
                        alt={title}
                        className="score-feed-thumb"
                        width={48}
                        height={48}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                      <div className="score-feed-info">
                        <div className="score-feed-title-line">
                          {cid ? (
                            <Link href={`/chart/${cid}`} className="score-row-title">
                              {title}
                            </Link>
                          ) : (
                            <span className="score-row-title">{title}</span>
                          )}
                          {item.mode !== undefined && (
                            <span className="score-feed-mode">
                              <ModeIcon mode={item.mode} size={12} />
                              {formatChartModeLabel({ mode: item.mode, version })}
                            </span>
                          )}
                        </div>
                        <div className="score-row-sub">
                          {version && <span>{version}</span>}
                          {version && timeText && <span aria-hidden="true">·</span>}
                          {timeText && <span className="num">{timeText}</span>}
                        </div>
                      </div>

                      {hasModDisplay && (
                        <div className="score-feed-mods">
                          <ModIcons value={modSource} size={22} />
                        </div>
                      )}

                      {hasGradeDisplay && (
                        <div className="score-feed-grade">
                          {judgeLevel !== undefined && (
                            <span className={`judge-dot is-j${judgeLevel}`} aria-hidden="true" />
                          )}
                          <span className={`pill-tag${isTopGrade ? ' is-ink' : ''}`}>
                            {gradeText}
                          </span>
                        </div>
                      )}

                      <div className="score-feed-nums num">
                        <strong className="score-feed-score">
                          {item.score !== undefined ? numFmt.format(item.score) : '—'}
                        </strong>
                        <span className="score-feed-acc">
                          {item.acc !== undefined ? `${item.acc.toFixed(2)}%` : '—'}
                          {item.combo !== undefined ? ` · ${numFmt.format(item.combo)}x` : ''}
                          {item.fc && <span className="score-feed-fc">FC</span>}
                        </span>
                      </div>
                    </div>
                  )
                }
                const headScores = recentScores.slice(0, 5)
                const tailScores = recentScores.slice(5)
                return (
                  <div className={`score-feed-sheet${tailScores.length > 0 ? ' has-expand' : ''}`}>
                    <div className="score-feed-group">
                      {headScores.map((item, idx) => renderScoreRow(item, idx))}
                    </div>
                    {tailScores.length > 0 && (
                      <ExpandableRegion expanded={recentExpanded} bodyClassName="score-feed-group is-tail">
                        {tailScores.map((item, idx) => renderScoreRow(item, idx + 5))}
                      </ExpandableRegion>
                    )}
                  </div>
                )
              })()}
            </section>
            )
          }

          if (moduleId === 'activity') {
            return (
            <section className="section-block" data-profile-module="activity">
              <div className="section-bar">
                <h2>
                  {ct(lang, 'player.nav.activity')}
                  {activities.length > 0 && (
                    <span className="section-count-num num">({activities.length})</span>
                  )}
                </h2>
                {activities.length > 6 && (
                  <button
                    type="button"
                    className="btn-ghost expand-toggle-btn"
                    aria-expanded={activityExpanded}
                    onClick={() => setActivityExpanded((prev) => !prev)}
                  >
                    {activityExpanded
                      ? ct(lang, 'player.section.showLess')
                      : `${ct(lang, 'player.section.showMore')} (+${activities.length - 6})`}
                    <ExpandChevron expanded={activityExpanded} />
                  </button>
                )}
              </div>

              {activityError && <div className="clarity-notice is-error">{activityError}</div>}
              {activityLoading ? (
                <div className="player-activity-feed">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="player-activity-row" style={{ pointerEvents: 'none' }}>
                      <div className="skel-block" style={{ inlineSize: '64%', blockSize: 12 }} />
                      <div className="skel-block" style={{ inlineSize: 96, blockSize: 11, marginInlineStart: 'auto' }} />
                    </div>
                  ))}
                </div>
              ) : activities.length === 0 ? (
                <p className="player-empty-line">{t('player.activity.empty')}</p>
              ) : (() => {
                const renderActivityRow = (item: RespPlayerActivityItem, idx: number) => {
                  const titleText =
                    localizePlayerActivity(lang, item.msg || item.text) ||
                    t('player.activity.unknown')
                  const descText = localizePlayerActivity(lang, item.desc)
                  const timeDate = item.time ? new Date(item.time * 1000) : undefined
                  const timeText = timeDate
                    ? `${timeDate.toLocaleDateString(lang)} ${timeDate.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}`
                    : ''
                  const safeLink = sanitizeHref(item.link, { allowExternal: true, allowHash: false })
                  return (
                    <li
                      key={`${item.time ?? 0}-${idx}`}
                      className={`player-activity-row${safeLink ? ' is-clickable' : ''}`}
                    >
                      {safeLink && (
                        <Link
                          href={safeLink.href}
                          className="player-activity-hitarea"
                          tabIndex={-1}
                          aria-hidden="true"
                        />
                      )}
                      <span className="player-activity-dot" aria-hidden="true" />
                      <div className="player-activity-main">
                        {safeLink ? (
                          <Link href={safeLink.href} className="player-activity-title is-link">
                            {titleText}
                          </Link>
                        ) : (
                          <span className="player-activity-title">{titleText}</span>
                        )}
                        {descText && descText !== titleText && (
                          <span className="player-activity-desc">{descText}</span>
                        )}
                      </div>
                      {timeText && <span className="player-activity-time num">{timeText}</span>}
                    </li>
                  )
                }
                const headActs = activities.slice(0, 6)
                const tailActs = activities.slice(6)
                return (
                  <div className={`player-activity-feed${tailActs.length > 0 ? ' has-expand' : ''}`}>
                    <ol className="player-activity-list">
                      {headActs.map((item, idx) => renderActivityRow(item, idx))}
                    </ol>
                    {tailActs.length > 0 && (
                      <ExpandableRegion
                        expanded={activityExpanded}
                        as="ol"
                        bodyClassName="player-activity-list is-tail"
                      >
                        {tailActs.map((item, idx) => renderActivityRow(item, idx + 6))}
                      </ExpandableRegion>
                    )}
                  </div>
                )
              })()}
            </section>
            )
          }

          if (moduleId === 'badges') {
            if (labels.length === 0) return null
            return (
              <section className="section-block" data-profile-module="badges">
                <div className="section-bar">
                  <h2>
                    {ct(lang, 'player.badges.title')}
                    <span className="section-count-num num">({labels.length})</span>
                  </h2>
                  {canToggleLabels && (
                    <button
                      type="button"
                      className="btn-ghost expand-toggle-btn"
                      aria-expanded={labelExpanded}
                      onClick={() => {
                        labelPrevHeightRef.current =
                          labelViewportRef.current?.getBoundingClientRect().height ?? null
                        setLabelAnimate(false)
                        setLabelOffset(0)
                        if (labelExpanded) {
                          setLabelExpanded(false)
                          window.requestAnimationFrame(() => {
                            window.requestAnimationFrame(() => setLabelAnimate(true))
                          })
                        } else {
                          setLabelExpanded(true)
                        }
                      }}
                    >
                      {labelExpanded
                        ? ct(lang, 'player.badges.collapse')
                        : ct(lang, 'player.badges.expand')}
                      <ExpandChevron expanded={labelExpanded} />
                    </button>
                  )}
                </div>
                <div
                  ref={labelViewportRef}
                  className={`label-viewport${labelExpanded ? ' is-expanded' : ''}`}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'touch') return
                    setLabelPaused(true)
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'touch') return
                    setLabelPaused(false)
                  }}
                >
                  <div
                    className={`label-track${labelAnimate ? ' is-animated' : ''}${labelExpanded ? ' is-expanded' : ''}`}
                    style={{
                      transform:
                        labelExpanded || !canScrollLabels
                          ? undefined
                          : `translateX(-${labelOffset * LABEL_STEP}px)`,
                    }}
                  >
                    {displayLabels.map((item, idx) => (
                      <button
                        key={`${item.item}-${idx}`}
                        type="button"
                        className="label-card"
                        onClick={() => openLabelModal(item)}
                      >
                        <img
                          src={playerLabelUrl(item.item)}
                          alt={`Badge ${item.item}`}
                          width={258}
                          height={120}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                        {item.count > 1 && (
                          <span className="label-count-pill">×{item.count}</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )
          }

          if (moduleId === 'achievements') {
            return (
            <section id="sec-collection" className="section-block" data-profile-module="achievements">
              <div className="section-bar">
                <h2>
                  {ct(lang, 'player.achieve.title')}
                  {displayAchieveTotal > 0 && (
                    <span className="section-count-num num">({displayAchieveTotal})</span>
                  )}
                </h2>
                <div className="player-section-actions">
                  {collectionFilter !== 'puzzle' && filteredAchieves.length > 6 && (
                    <>
                      <button
                        type="button"
                        className="btn-ghost expand-toggle-btn"
                        aria-expanded={achieveExpanded}
                        onClick={() => setAchieveExpanded((prev) => !prev)}
                      >
                        {achieveExpanded
                          ? ct(lang, 'player.section.showLess')
                          : `${ct(lang, 'player.section.showMore')} (+${filteredAchieves.length - 6})`}
                        <ExpandChevron expanded={achieveExpanded} />
                      </button>
                      <span className="player-section-sep" aria-hidden="true" />
                    </>
                  )}
                  <div
                    className="player-inline-filters"
                    role="group"
                    aria-label={ct(lang, 'player.aria.collection')}
                  >
                    {(
                      [
                        ['all', `${ct(lang, 'player.achieve.all')} (${displayAchieveTotal})`],
                        ['milestones', `${ct(lang, 'player.achieve.milestones')} (${milestoneAchieves.length})`],
                        ['events', `${ct(lang, 'player.achieve.events')} (${eventAchieves.length})`],
                        ['puzzle', ct(lang, 'player.achieve.puzzle')],
                      ] as Array<[CollectionFilter, string]>
                    ).map(([filterId, label]) => (
                      <button
                        key={filterId}
                        type="button"
                        className={`player-inline-filter${collectionFilter === filterId ? ' is-active' : ''}`}
                        aria-pressed={collectionFilter === filterId}
                        onClick={() => setCollectionFilter(filterId)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {collectionFilter === 'puzzle' ? (
                <div className="surface-sheet player-puzzle-box">
                  <strong>{ct(lang, 'player.puzzle.title')}</strong>
                  <p>{ct(lang, 'player.puzzle.notice')}</p>
                  <Link href="/wiki/2247" className="btn-white btn-sm">
                    {ct(lang, 'player.puzzle.wikiLink')}
                  </Link>
                </div>
              ) : achieveLoading ? (
                <div className="player-ach-grid">
                  {[1, 2, 3, 4].map((k) => (
                    <div key={k} className="player-ach-tile" style={{ pointerEvents: 'none' }}>
                      <div className="skel-block" style={{ inlineSize: 72, blockSize: 72, borderRadius: 12 }} />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <div className="skel-block" style={{ inlineSize: '65%', blockSize: 13 }} />
                        <div className="skel-block" style={{ inlineSize: '42%', blockSize: 11 }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : achieveError ? (
                <div className="clarity-notice is-error">{t('player.error.info')}</div>
              ) : filteredAchieves.length === 0 ? (
                <p className="player-empty-line">{ct(lang, 'player.achieve.empty')}</p>
              ) : (() => {
                const renderAchieveTile = (item: NormalizedAchieve) => {
                  const unlockedDate = toDateValue(item.time)
                  const localizedAch = localizeAchievement(lang, item)
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className="player-ach-tile"
                      onClick={() => openAchieveModal(item)}
                    >
                      <div className="player-ach-thumb">
                        <img
                          src={item.cover}
                          alt={localizedAch.name}
                          width={72}
                          height={72}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                        {item.count > 1 && (
                          <span className="ach-mini-count num">×{item.count}</span>
                        )}
                      </div>
                      <div className="ach-card-body">
                        <div className="ach-card-title">{localizedAch.name}</div>
                        <div className="ach-card-desc">
                          {localizedAch.desc || ct(lang, 'player.achieve.noDesc')}
                        </div>
                        <div className="player-ach-foot">
                          <span>{achieveTypeLabel(item.type)}</span>
                          {unlockedDate && (
                            <span className="num">{unlockedDate.toLocaleDateString(lang)}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                }
                const headAchieves = filteredAchieves.slice(0, 6)
                const tailAchieves = filteredAchieves.slice(6)
                return (
                  <div className="expand-stack">
                    <div className="player-ach-grid">
                      {headAchieves.map(renderAchieveTile)}
                    </div>
                    {tailAchieves.length > 0 && (
                      <ExpandableRegion
                        expanded={achieveExpanded}
                        bleed
                        bodyClassName="player-ach-grid is-expand-tail"
                      >
                        {tailAchieves.map(renderAchieveTile)}
                      </ExpandableRegion>
                    )}
                  </div>
                )
              })()}
            </section>
            )
          }

          if (moduleId === 'charts') {
            if (!showChartsSection) return null
            return (
              <section className="section-block" data-profile-module="charts">
                <div className="section-bar">
                  <h2>
                    {ct(lang, 'player.nav.charts')}
                    {(charts.length > 0 || reportedTotalCharts > 0) && (
                      <span className="section-count-num num">
                        (
                        {exactTotalCharts !== null
                          ? numFmt.format(exactTotalCharts)
                          : `${numFmt.format(charts.length)}+`}
                        )
                      </span>
                    )}
                  </h2>
                  <div className="player-section-actions">
                    {(charts.length > 4 || chartsHasMore) && (
                      <button
                        type="button"
                        className="btn-ghost expand-toggle-btn"
                        aria-expanded={chartsExpanded}
                        onClick={() => setChartsExpanded((prev) => !prev)}
                      >
                        {chartsExpanded
                          ? ct(lang, 'player.section.showLess')
                          : exactTotalCharts !== null
                            ? `${ct(lang, 'player.section.showMore')} (+${numFmt.format(Math.max(0, exactTotalCharts - 4))})`
                            : `${ct(lang, 'player.section.showMore')} (+${numFmt.format(Math.max(0, charts.length - 4))}+)`}
                        <ExpandChevron expanded={chartsExpanded} />
                      </button>
                    )}
                    {(charts.length > 4 || chartsHasMore) &&
                      (chartsHasMore || charts.length >= 15) && (
                        <span className="player-section-sep" aria-hidden="true" />
                      )}
                    {(chartsHasMore || charts.length >= 15) && (
                      <Link
                        href={
                          chartKeyword
                            ? `/all_chart?word=${encodeURIComponent(chartKeyword)}`
                            : '/all_chart'
                        }
                        className="btn-ghost"
                      >
                        {t('player.charts.viewAll')} →
                      </Link>
                    )}
                  </div>
                </div>

                {chartError && <div className="clarity-notice is-error">{chartError}</div>}
                {chartLoading ? (
                  <BeatmapSkeletonGrid count={4} />
                ) : (() => {
                  const hotTitlePrefix = vt(lang, 'common.hot')
                  const renderChartCard = (c: RespPlayerChartItem) => {
                    const badge = chartTypeBadge(c.type)
                    const versionText = (c.display_version || c.version || '').trim()
                    const levelText =
                      typeof c.level === 'number' &&
                      Number.isFinite(c.level) &&
                      c.level > 0 &&
                      !/\blv\.?\s*\d+/i.test(versionText)
                        ? `Lv.${c.level}`
                        : ''
                    const lengthText = formatChartLength(c.length)
                    const hotValue =
                      typeof c.hot === 'number' && Number.isFinite(c.hot) && c.hot >= 0
                        ? c.hot
                        : null
                    return (
                      <Link
                        key={c.cid}
                        href={`/chart/${c.cid}`}
                        className="bm-card bm-authored-card stagger-item"
                      >
                        <BeatmapCardBg
                          bg={pickBeatmapBgUrl(c as Record<string, unknown>)}
                          cover={coverUrl(c.cover)}
                        />
                        <div className="bm-thumb">
                          <img
                            src={coverUrl(c.cover)}
                            alt={c.title ?? ''}
                            width={92}
                            height={92}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="bm-body">
                          <div className="bm-title-row">
                            <div className="bm-title">
                              {c.title || t('player.charts.untitled')}
                            </div>
                            {badge && (
                              <span className={badge.className}>
                                {badge.label}
                              </span>
                            )}
                          </div>
                          <div className="bm-sub">
                            {c.artist || t('player.charts.unknown')}
                          </div>
                          <div className="bm-meta bm-authored-meta">
                            <span className="pill-tag">
                              <ModeIcon mode={c.mode} size={12} />
                              {formatChartModeLabel({ mode: c.mode, version: versionText })}
                            </span>
                            {versionText && (
                              <span className="bm-chart-ver" title={versionText}>
                                {versionText}
                              </span>
                            )}
                            {levelText && (
                              <span className="bm-meta-num bm-chart-lv mono num">
                                {levelText}
                              </span>
                            )}
                            {lengthText && (
                              <span className="bm-meta-num bm-chart-len mono num">
                                {levelText ? `· ${lengthText}` : lengthText}
                              </span>
                            )}
                            {hotValue !== null && (
                              <span
                                className="bm-meta-hot num"
                                title={`${hotTitlePrefix}: ${hotValue.toLocaleString()}`}
                                aria-label={`${hotTitlePrefix} ${hotValue.toLocaleString()}`}
                              >
                                <svg
                                  className="bm-hot-icon"
                                  width="12"
                                  height="12"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />
                                </svg>
                                {hotValue.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>
                    )
                  }
                  const headCharts = charts.slice(0, 4)
                  const tailCharts = charts.slice(4)
                  const chartsLoadMeta =
                    exactTotalCharts !== null
                      ? `${numFmt.format(charts.length)} / ${numFmt.format(exactTotalCharts)}`
                      : `${numFmt.format(charts.length)}+`
                  return (
                    <div className="expand-stack">
                      <div className="beatmap-grid stagger-list">
                        {headCharts.map(renderChartCard)}
                      </div>
                      {(tailCharts.length > 0 || chartsHasMore) && (
                        <ExpandableRegion
                          expanded={chartsExpanded}
                          bleed
                          bodyClassName="player-charts-expand-tail"
                        >
                          {tailCharts.length > 0 && (
                            <div className="beatmap-grid is-expand-tail">
                              {tailCharts.map(renderChartCard)}
                            </div>
                          )}
                          {chartsLoadMoreError && (
                            <div
                              className="clarity-notice is-error"
                              style={{ marginBlockStart: 14 }}
                            >
                              {chartsLoadMoreError}
                            </div>
                          )}
                          {chartsHasMore && (
                            <LoadMoreButton
                              label={t('charts.loadMore')}
                              loadingLabel={t('charts.loading')}
                              loading={chartsLoadingMore}
                              meta={chartsLoadMeta}
                              onClick={() => void handleLoadMoreCharts()}
                            />
                          )}
                        </ExpandableRegion>
                      )}
                    </div>
                  )
                })()}
              </section>
            )
          }

          return null
        }

        return (
          <div className="player-detail-stream">
            {resolvedProfileModules
              .filter((mod) => mod.visible)
              .map((mod) => (
                <Fragment key={mod.id}>{renderModuleSection(mod.id)}</Fragment>
              ))}
          </div>
        )
      })()}

      {/* Profile Banner Lightbox */}
      <ClarityDialog
        open={Boolean(bannerLightboxOpen && hasBanner && bannerSrc)}
        wide
        onClose={() => setBannerLightboxOpen(false)}
      >
        {bannerSrc && (
          <>
            <div className="dlg-head">
              <h2>{displayName}</h2>
              <button
                type="button"
                className="circle-pill dlg-close-btn"
                onClick={() => setBannerLightboxOpen(false)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <img
                src={bannerSrc}
                alt={`${displayName} banner`}
                style={{ display: 'block', inlineSize: '100%', blockSize: 'auto', flex: 'none', borderRadius: 16 }}
                referrerPolicy="no-referrer"
              />
            </div>
          </>
        )}
      </ClarityDialog>

      {/* Achievement Detail Dialog */}
      <ClarityDialog
        open={Boolean(selectedAchieve)}
        className="ach-detail-dialog"
        onClose={() => setSelectedAchieve(null)}
        onExited={() => setRenderedAchieve(null)}
      >
        {renderedAchieve && (
          <>
            <div className="dlg-head">
              <h2>{localizeAchievement(lang, renderedAchieve).name}</h2>
              <button
                type="button"
                className="circle-pill dlg-close-btn"
                onClick={() => setSelectedAchieve(null)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <div className="ach-modal-cover">
                <img
                  src={renderedAchieve.cover}
                  alt={localizeAchievement(lang, renderedAchieve).name}
                  referrerPolicy="no-referrer"
                />
              </div>
              <p style={{ color: 'var(--ink-700)', fontSize: 14, lineHeight: 1.65 }}>
                {localizeAchievement(lang, renderedAchieve).desc || ct(lang, 'player.achieve.noDesc')}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill-tag is-ink">{achieveTypeLabel(renderedAchieve.type)}</span>
                {renderedAchieve.count > 1 && (
                  <span className="pill-tag num">×{renderedAchieve.count}</span>
                )}
                {toDateValue(renderedAchieve.time) && (
                  <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-400)', marginInlineStart: 'auto' }}>
                    {ct(lang, 'player.achieve.unlockedAt')} {toDateValue(renderedAchieve.time)?.toLocaleDateString(lang)}
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </ClarityDialog>

      {/* Badge / Collector Plate Lightbox */}
      <ClarityDialog
        open={Boolean(selectedLabel)}
        onClose={() => setSelectedLabel(null)}
        onExited={() => setRenderedLabel(null)}
      >
        {renderedLabel && (
          <>
            <div className="dlg-head">
              <h2>{ct(lang, 'player.badges.title')} #{renderedLabel.item}</h2>
              <button
                type="button"
                className="circle-pill dlg-close-btn"
                onClick={() => setSelectedLabel(null)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <img
                src={playerLabelUrl(renderedLabel.item)}
                alt={`Badge ${renderedLabel.item}`}
                style={{ display: 'block', inlineSize: '100%', blockSize: 'auto', flex: 'none', borderRadius: 16 }}
                referrerPolicy="no-referrer"
              />
              {renderedLabel.count > 1 && (
                <p style={{ color: 'var(--ink-500)', fontSize: 13 }}>×{renderedLabel.count}</p>
              )}
            </div>
          </>
        )}
      </ClarityDialog>
    </>
  )
}

export default PlayerPage
