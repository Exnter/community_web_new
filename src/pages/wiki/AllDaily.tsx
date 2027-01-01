import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n, type Locale } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchDailyList, fetchQuestList } from '../../network/pageWeb'
import {
  fetchRankingList,
  isAbortError,
  type RespRankingItem,
} from '../../network/api'
import { avatarUidUrl, avatarUrl, coverUrl, modeLabel } from '../../utils/formatters'
import { formatChartModeLabel } from '../../utils/chartMode'
import { num } from '../../utils/data'
import { listOf } from '../../utils/response'
import { localizeQuest } from '../../utils/serverText'
import { vt } from '../../utils/v3Text'
import { ct } from '../../utils/clarityText'
import { useFeatureFlag } from '../../config/features'
import { formatGradePill, normalizeJudgeLevel, resolveMGrade } from '../../utils/scoreGrade'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import { usePlayerBanners, seedPlayerBanners } from '../../hooks/usePlayerBanners'
import AvatarImage from '../../components/AvatarImage'
import { SubtabsBar } from '../../components/SubtabsBar'
import ModeIcon from '../../components/ModeIcon'
import BeatmapCardBg, { pickBeatmapBgUrl } from '../../components/BeatmapCardBg'
import { ModIcons, decodeModKeys } from '../../components/ModIcons'
import { ScoreGradeBadge } from '../../components/ScoreGradeBadge'
import OverlayScrollbar from '../../components/OverlayScrollbar'
import { BeatmapSkeletonGrid, RankBoardSkeletonRows } from '../../components/Skeletons'
import { usePageAmbient } from '../../context/AmbientBackdropContext'

type HubTab = 'daily' | 'quest'
type BoardTab = 'today' | 'chart'

type DailyItem = {
  id: number | string
  title?: string
  version?: string
  cover?: string
  mode?: number
}

type QuestItem = {
  id: number | string
  ptid?: number
  name?: string
  type?: number
  period?: number
  require?: string
  award?: string
  status?: number
  percent?: number
}

type NormalizedScoreRow = {
  key: string
  uid?: number
  username: string
  avatar?: string
  seed: string | number
  ranking: number
  rank?: number
  judge?: number
  score: number
  acc: number
  combo: number
  fc?: boolean
  best?: number
  cool?: number
  good?: number
  miss?: number
  mod?: number
  time?: number
}

type BoardMessage = {
  id: string
  author: string
  seed: string
  uid?: number
  mode?: number
  text: string
  createdAt?: number
  chartId?: number
  chartLabel?: string
  likes: number
  isOwn?: boolean
}

type SavedBoardPost = {
  id: string
  author: string
  seed: string
  uid?: number
  text: string
  createdAt: number
  chartId?: number
  chartLabel?: string
  likes: number
}

const FALLBACK_DAILY: DailyItem[] = []
const FALLBACK_QUEST: QuestItem[] = []
const MAX_MSG_LEN = 150
const RANK_CACHE_TTL_MS = 120_000
const liveRankCache = new Map<number, { items: RespRankingItem[]; fetchedAt: number }>()

const getTodayKey = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const formatTodayDisplay = (lang: Locale) => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const weekdayMap: Record<Locale, string[]> = {
    'zh-hans': ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
    'zh-hant': ['週日', '週一', '週二', '週三', '週四', '週五', '週六'],
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    ja: ['日', '月', '火', '水', '木', '金', '土'],
  }
  const weekdays = weekdayMap[lang] ?? weekdayMap.en
  return {
    date: `${y} / ${m} / ${d}`,
    weekday: weekdays[now.getDay()],
  }
}

const getRemainingToMidnight = () => {
  const now = new Date()
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
  )
  const diffSec = Math.max(0, Math.floor((nextMidnight.getTime() - now.getTime()) / 1000))
  const h = String(Math.floor(diffSec / 3600)).padStart(2, '0')
  const m = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0')
  const s = String(diffSec % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

const readSavedPosts = (dayKey: string): SavedBoardPost[] => {
  try {
    const raw = sessionStorage.getItem(`malody-daily-lounge-${dayKey}`)
    if (!raw || raw.length > 65_536) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: SavedBoardPost[] = []
    for (const item of parsed.slice(-40)) {
      if (!item || typeof item !== 'object') continue
      const r = item as Record<string, unknown>
      if (typeof r.id !== 'string' || typeof r.author !== 'string' || typeof r.text !== 'string') {
        continue
      }
      const text = r.text.trim().slice(0, MAX_MSG_LEN)
      if (!text) continue
      const uid = typeof r.uid === 'number' && Number.isSafeInteger(r.uid) && r.uid > 0 ? r.uid : undefined
      const chartId =
        typeof r.chartId === 'number' && Number.isSafeInteger(r.chartId) && r.chartId > 0
          ? r.chartId
          : undefined
      const createdAt =
        typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt > 0
          ? r.createdAt
          : Date.now()
      const likes =
        typeof r.likes === 'number' && Number.isInteger(r.likes) && r.likes >= 0 ? r.likes : 0
      out.push({
        id: r.id.slice(0, 64),
        author: r.author.slice(0, 64),
        seed: typeof r.seed === 'string' ? r.seed.slice(0, 64) : 'daily',
        uid,
        text,
        createdAt,
        chartId,
        chartLabel: typeof r.chartLabel === 'string' ? r.chartLabel.slice(0, 120) : undefined,
        likes,
      })
    }
    return out
  } catch {
    return []
  }
}

const writeSavedPosts = (dayKey: string, posts: SavedBoardPost[]) => {
  try {
    sessionStorage.setItem(`malody-daily-lounge-${dayKey}`, JSON.stringify(posts.slice(-40)))
  } catch {
    // ignore storage errors
  }
}

export default function AllDaily() {
  const { lang, t } = useI18n()
  const { navigate } = useRouter()
  const { pathname } = useLocation()
  const { isLoggedIn, uid: sessionUid, userName } = useAuth()
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const activeTab: HubTab = pathname.startsWith('/page/all/quest') ? 'quest' : 'daily'

  const dayKey = useMemo(() => getTodayKey(), [])
  const todayDisplay = useMemo(() => formatTodayDisplay(lang), [lang])

  const [countdown, setCountdown] = useState<string>(() => getRemainingToMidnight())
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    document.title = `${vt(lang, activeTab === 'quest' ? 'quest.title' : 'daily.title')} · Malody V`
  }, [activeTab, lang])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown(getRemainingToMidnight())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  // Daily charts data
  const { data: dailyData, loading: dailyLoading } = useLoad<DailyItem[]>(
    async () => listOf<DailyItem>(await fetchDailyList(), ['items', 'list']),
    [],
    FALLBACK_DAILY,
  )
  const items = useMemo(() => dailyData ?? [], [dailyData])

  // Quest data (lazy loaded when quest tab is first visited)
  const [questLoaded, setQuestLoaded] = useState(activeTab === 'quest')
  useEffect(() => {
    if (activeTab === 'quest') setQuestLoaded(true)
  }, [activeTab])

  const { data: questData, loading: questLoading } = useLoad<QuestItem[]>(
    async () => {
      if (!questLoaded) return FALLBACK_QUEST
      return listOf<QuestItem>(await fetchQuestList(), ['items', 'list'])
    },
    [questLoaded],
    FALLBACK_QUEST,
  )
  const showDailyOverallRank = useFeatureFlag('dailyOverallRank')
  const showDailyLounge = useFeatureFlag('dailyLounge')

  const questItems = useMemo(() => questData ?? [], [questData])

  // Mode filter synced with ?mode= query param
  const urlMode = useMemo(() => {
    const raw = searchParams.get('mode')
    if (raw === null || raw === '') return -1
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : -1
  }, [searchParams])

  const availableModes = useMemo(() => {
    const set = new Set<number>()
    items.forEach((it) => set.add(num(it.mode, 0)))
    return Array.from(set).sort((a, b) => a - b)
  }, [items])

  const activeMode = availableModes.includes(urlMode) ? urlMode : -1

  const filteredItems = useMemo(
    () =>
      activeMode < 0
        ? items
        : items.filter((it) => num(it.mode, 0) === activeMode),
    [items, activeMode],
  )

  const setModeFilter = (modeVal: number) => {
    const next = new URLSearchParams(searchParams)
    if (modeVal < 0) next.delete('mode')
    else next.set('mode', String(modeVal))
    setSearchParams(next, { replace: true })
  }

  // Leaderboard state & animated segmented pill glider ("今日总榜" / "单曲实况")
  const [boardTab, setBoardTab] = useState<BoardTab>(() =>
    showDailyOverallRank ? 'today' : 'chart',
  )
  const effectiveBoardTab: BoardTab = showDailyOverallRank ? boardTab : 'chart'
  const [selectedChartId, setSelectedChartId] = useState<number>(0)
  const [liveScores, setLiveScores] = useState<RespRankingItem[]>([])
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveError, setLiveError] = useState(false)
  const [liveReloadNonce, setLiveReloadNonce] = useState(0)
  const segTabsRef = useRef<HTMLDivElement>(null)
  const segGliderRef = useRef<HTMLSpanElement>(null)
  const prevBoardTabRef = useRef<BoardTab | null>(null)
  const chartPillsRef = useRef<HTMLDivElement>(null)
  const [chartPillsScrollCue, setChartPillsScrollCue] = useState({ left: false, right: false })

  const syncSegGlider = useCallback((animate: boolean) => {
    const wrapEl = segTabsRef.current
    const gliderEl = segGliderRef.current
    if (!wrapEl || !gliderEl) return
    const activeEl = wrapEl.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!activeEl) return
    const wrapRect = wrapEl.getBoundingClientRect()
    const btnRect = activeEl.getBoundingClientRect()
    if (!btnRect.width) return
    wrapEl.classList.toggle('seg-glider-anim', animate)
    gliderEl.style.transform = `translateX(${(btnRect.left - wrapRect.left).toFixed(2)}px)`
    gliderEl.style.inlineSize = `${btnRect.width.toFixed(2)}px`
    wrapEl.classList.add('has-seg-glider')
  }, [])

  useLayoutEffect(() => {
    if (activeTab !== 'daily' || !showDailyOverallRank) {
      prevBoardTabRef.current = null
      return
    }
    const shouldAnimate =
      prevBoardTabRef.current !== null && prevBoardTabRef.current !== effectiveBoardTab
    prevBoardTabRef.current = effectiveBoardTab
    syncSegGlider(shouldAnimate)
  }, [activeTab, showDailyOverallRank, effectiveBoardTab, lang, syncSegGlider])

  useEffect(() => {
    if (!showDailyOverallRank) return
    const onResize = () => syncSegGlider(false)
    window.addEventListener('resize', onResize)
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => syncSegGlider(false))
    }
    return () => window.removeEventListener('resize', onResize)
  }, [showDailyOverallRank, syncSegGlider])

  useEffect(() => {
    const el = chartPillsRef.current
    if (!el || activeTab !== 'daily' || effectiveBoardTab !== 'chart' || items.length === 0) {
      setChartPillsScrollCue((prev) =>
        prev.left || prev.right ? { left: false, right: false } : prev,
      )
      return
    }
    const sync = () => {
      const maxScroll = el.scrollWidth - el.clientWidth
      const nextLeft = el.scrollLeft > 4
      const nextRight = maxScroll - el.scrollLeft > 4
      setChartPillsScrollCue((prev) =>
        prev.left === nextLeft && prev.right === nextRight
          ? prev
          : { left: nextLeft, right: nextRight },
      )
    }
    sync()
    const raf = window.requestAnimationFrame(sync)
    el.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync, { passive: true })
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(sync)
      ro.observe(el)
    }
    return () => {
      window.cancelAnimationFrame(raf)
      el.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      ro?.disconnect()
    }
  }, [activeTab, effectiveBoardTab, items, lang])

  // Message board state (controlled by `useFeatureFlag('dailyLounge')` — visible on dev branch, hidden in PR)
  const [userPosts, setUserPosts] = useState<SavedBoardPost[]>(() =>
    showDailyLounge ? readSavedPosts(dayKey) : [],
  )
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set())
  const [draft, setDraft] = useState('')
  const [isMultiline, setIsMultiline] = useState(false)
  const [composerAtTop, setComposerAtTop] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [attachedChartId, setAttachedChartId] = useState<number | null>(null)
  const boardSectionRef = useRef<HTMLElement>(null)
  const boardSheetRef = useRef<HTMLDivElement>(null)
  const composerDockRef = useRef<HTMLFormElement>(null)
  const msgStreamRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const attachWrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!showDailyLounge || activeTab !== 'daily' || !isLoggedIn) {
      setComposerAtTop(false)
      setAttachOpen(false)
      return
    }
    const syncAtTop = () => {
      const sheetEl = boardSheetRef.current
      const dockEl = composerDockRef.current
      if (!sheetEl || !dockEl) return
      const atTop = dockEl.getBoundingClientRect().top <= sheetEl.getBoundingClientRect().top + 1
      setComposerAtTop(atTop)
    }
    syncAtTop()
    window.addEventListener('scroll', syncAtTop, { passive: true })
    window.addEventListener('resize', syncAtTop, { passive: true })
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncAtTop)
      if (boardSectionRef.current?.parentElement) ro.observe(boardSectionRef.current.parentElement)
      if (boardSheetRef.current) ro.observe(boardSheetRef.current)
      if (composerDockRef.current) ro.observe(composerDockRef.current)
    }
    return () => {
      window.removeEventListener('scroll', syncAtTop)
      window.removeEventListener('resize', syncAtTop)
      ro?.disconnect()
    }
  }, [showDailyLounge, activeTab, isLoggedIn, userPosts.length, isMultiline])

  useLayoutEffect(() => {
    if (!showDailyLounge) return
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0px'
    const nextH = Math.min(144, Math.max(24, el.scrollHeight))
    el.style.height = `${nextH}px`
    setIsMultiline(nextH > 28 || draft.includes('\n'))
  }, [showDailyLounge, draft, attachedChartId, activeTab, isLoggedIn])

  useEffect(() => {
    if (!showDailyLounge || !attachOpen) return
    const onDown = (e: globalThis.MouseEvent) => {
      if (attachWrapRef.current && !attachWrapRef.current.contains(e.target as Node)) {
        setAttachOpen(false)
      }
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setAttachOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [attachOpen])

  useEffect(() => {
    if (filteredItems.length === 0) return
    const exists = filteredItems.some((it) => num(it.id, 0) === selectedChartId)
    if (!exists) {
      setSelectedChartId(num(filteredItems[0].id, 0))
    }
  }, [filteredItems, selectedChartId])

  useEffect(() => {
    if (activeTab !== 'daily' || effectiveBoardTab !== 'chart' || selectedChartId <= 0) return

    const cached = liveRankCache.get(selectedChartId)
    if (cached && Date.now() - cached.fetchedAt < RANK_CACHE_TTL_MS && liveReloadNonce === 0) {
      setLiveScores(cached.items)
      setLiveLoading(false)
      setLiveError(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setLiveLoading(true)
    setLiveError(false)

    fetchRankingList(
      { cid: selectedChartId, pro: 0, order: 0 },
      { priority: 'high', signal: controller.signal },
    )
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLiveError(true)
          setLiveScores([])
          return
        }
        const list = Array.isArray(resp.data) ? resp.data.slice(0, 15) : []
        seedPlayerBanners(list)
        liveRankCache.set(selectedChartId, { items: list, fetchedAt: Date.now() })
        setLiveScores(list)
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        setLiveError(true)
        setLiveScores([])
      })
      .finally(() => {
        if (!cancelled) setLiveLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [activeTab, effectiveBoardTab, selectedChartId, liveReloadNonce])

  const dailyOverallScores = useMemo<NormalizedScoreRow[]>(() => [], [])

  const normalizedScores = useMemo<NormalizedScoreRow[]>(() => {
    if (effectiveBoardTab === 'today') return dailyOverallScores
    return liveScores.map((row, idx) => ({
      key: `${row.uid}-${row.ranking ?? idx + 1}-${idx}`,
      uid: row.uid,
      username: row.username || t('chart.ranking.unknown'),
      avatar: row.avatar,
      seed: row.uid,
      ranking: row.ranking ?? idx + 1,
      rank: row.rank,
      judge: row.judge,
      score: row.score,
      acc: row.acc,
      combo: row.combo,
      fc: row.fc,
      best: row.best,
      cool: row.cool,
      good: row.good,
      miss: row.miss,
      mod: row.mod,
      time: row.time,
    }))
  }, [effectiveBoardTab, dailyOverallScores, liveScores, t])

  const liveTop3Uids = useMemo(
    () =>
      normalizedScores
        .filter((row, idx) => (row.ranking ?? idx + 1) <= 3 && (row.uid ?? 0) > 0)
        .slice(0, 3)
        .map((row) => row.uid!),
    [normalizedScores],
  )

  const {
    getRowBannerState,
    getPlayerNameColor,
    handleRowPointerEnter,
    handleRowPointerLeave,
    handleNamePointerEnter,
    handleNamePointerLeave,
    markBannerLoaded,
    markBannerFailed,
  } = usePlayerBanners(liveTop3Uids, 220)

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

  const selectedChart = useMemo(
    () => items.find((it) => num(it.id, 0) === selectedChartId),
    [items, selectedChartId],
  )

  usePageAmbient({
    imageUrl:
      activeTab === 'daily' && effectiveBoardTab === 'chart' && selectedChart?.cover
        ? coverUrl(selectedChart.cover)
        : undefined,
    mode:
      activeTab === 'daily' && effectiveBoardTab === 'chart' && typeof selectedChart?.mode === 'number'
        ? selectedChart.mode
        : undefined,
    tone: 'daily',
  })

  const copyChartId = async (id: number | string, e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(`c${id}`)
      setCopiedId(String(id))
      toast(vt(lang, 'daily.copied', { id }), 'success')
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === String(id) ? null : prev))
      }, 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const handleSelectChartForBoard = useCallback((cid: number, scrollToBoard = false) => {
    if (cid <= 0) return
    setSelectedChartId(cid)
    setBoardTab('chart')
    if (scrollToBoard && boardSectionRef.current) {
      boardSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [])

  const boardMessages = useMemo<BoardMessage[]>(
    () =>
      userPosts.map((p) => ({
        id: p.id,
        author: p.author,
        seed: p.seed,
        uid: p.uid,
        text: p.text,
        createdAt: p.createdAt,
        chartId: p.chartId,
        chartLabel: p.chartLabel,
        likes: p.likes,
        isOwn: true,
      })),
    [userPosts],
  )

  const formatMsgTime = (msg: BoardMessage) => {
    if (!msg.createdAt) return vt(lang, 'daily.lounge.justNow')
    const diffMin = Math.floor((Date.now() - msg.createdAt) / 60_000)
    if (diffMin <= 0) return vt(lang, 'daily.lounge.justNow')
    if (diffMin < 60) return vt(lang, 'daily.lounge.minAgo', { n: diffMin })
    return vt(lang, 'daily.lounge.hourAgo', { n: Math.floor(diffMin / 60) })
  }

  const toggleLike = (id: string) => {
    setLikedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const submitDraftMessage = () => {
    if (!isLoggedIn) return
    const content = draft.trim()
    if (!content) return
    const attached = attachedChartId
      ? items.find((it) => num(it.id, 0) === attachedChartId)
      : undefined
    const nextPost: SavedBoardPost = {
      id: `local-${Date.now()}`,
      author: isLoggedIn && userName ? userName : vt(lang, 'daily.lounge.guest'),
      seed: isLoggedIn && sessionUid ? String(sessionUid) : 'daily-guest',
      uid: isLoggedIn && sessionUid ? sessionUid : undefined,
      text: content.slice(0, MAX_MSG_LEN),
      createdAt: Date.now(),
      chartId: attached ? num(attached.id, 0) : undefined,
      chartLabel: attached ? attached.title || `c${attached.id}` : undefined,
      likes: 0,
    }
    const nextList = [...userPosts, nextPost]
    setUserPosts(nextList)
    writeSavedPosts(dayKey, nextList)
    setDraft('')
    setAttachedChartId(null)
    setAttachOpen(false)
    window.requestAnimationFrame(() => {
      const stream = msgStreamRef.current
      if (!stream) return
      if (stream.scrollHeight > stream.clientHeight + 2) {
        stream.scrollTo({
          top: stream.scrollHeight,
          behavior: 'smooth',
        })
      } else {
        const target = (stream.lastElementChild as HTMLElement | null) ?? composerDockRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    })
  }

  const handleSendMessage = (e: FormEvent) => {
    e.preventDefault()
    submitDraftMessage()
  }

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submitDraftMessage()
    }
  }

  const handleDeleteLocalPost = (id: string) => {
    const nextList = userPosts.filter((p) => p.id !== id)
    setUserPosts(nextList)
    writeSavedPosts(dayKey, nextList)
  }

  const attachedChart = useMemo(
    () => (attachedChartId ? items.find((it) => num(it.id, 0) === attachedChartId) : undefined),
    [attachedChartId, items],
  )

  return (
    <PageShell>
      {/* Shared Unified Page Header — Exact Global Spacing & Animated Subtab Switch */}
      <section className="page-head">
        <div className="page-head-row">
          <div key={activeTab} className="daily-head-swap">
            <h1>{vt(lang, activeTab === 'quest' ? 'quest.title' : 'daily.title')}</h1>
            <p className="page-head-sub">
              {activeTab === 'quest' ? (
                vt(lang, 'quest.sub')
              ) : (
                <>
                  <span className="daily-sub-date">
                    <span className="mono num">{todayDisplay.date}</span>
                    <span className="daily-sub-weekday"> · {todayDisplay.weekday}</span>
                  </span>
                  {vt(lang, 'daily.sub')}
                </>
              )}
            </p>
          </div>

          <div
            className={`daily-clock-cluster${activeTab === 'quest' ? ' is-hidden' : ''}`}
            aria-hidden={activeTab === 'quest'}
            aria-live="off"
          >
            <span className="daily-clock-label">{vt(lang, 'daily.resetIn')}</span>
            <strong className="daily-clock-value mono num">{countdown}</strong>
          </div>
        </div>

        <SubtabsBar activeKey={activeTab}>
          <Link
            href="/page/all/daily"
            role="tab"
            className="subtab"
            aria-selected={activeTab === 'daily'}
          >
            {vt(lang, 'nav.daily')}
          </Link>
          <Link
            href="/page/all/quest"
            role="tab"
            className="subtab"
            aria-selected={activeTab === 'quest'}
          >
            {vt(lang, 'nav.quest')}
          </Link>
        </SubtabsBar>
      </section>

      {/* Animated Tab Stage — Matches Global .portal-main Section Spacing (36px) */}
      <div key={activeTab} className="daily-tab-stage">
        {activeTab === 'daily' ? (
          <>
            {/* 1. Today's Daily Chart Pool — Global .bm-card Style */}
            <section className="section-block" aria-label={vt(lang, 'daily.poolTitle')}>
              <div className="section-bar daily-pool-bar">
                <h2>{vt(lang, 'daily.poolTitle')}</h2>

                {availableModes.length > 1 && (
                  <div className="daily-mode-filters" role="group" aria-label={vt(lang, 'daily.flyout.modes')}>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={activeMode < 0}
                      onClick={() => setModeFilter(-1)}
                    >
                      {vt(lang, 'daily.allModes')}
                    </button>
                    {availableModes.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="chip"
                        aria-pressed={activeMode === m}
                        onClick={() => setModeFilter(m)}
                      >
                        <ModeIcon mode={m} size={13} />
                        {modeLabel(m)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {dailyLoading ? (
                <BeatmapSkeletonGrid count={6} />
              ) : filteredItems.length === 0 ? (
                <div className="empty-state">
                  <p>{vt(lang, 'daily.empty')}</p>
                </div>
              ) : (
                <div className="beatmap-grid stagger-list">
                  {filteredItems.map((it) => {
                    const cid = num(it.id, 0)
                    const modeId = num(it.mode, 0)
                    const isSelected = effectiveBoardTab === 'chart' && selectedChartId === cid
                    const isCopied = copiedId === String(it.id)
                    return (
                      <article
                        key={it.id}
                        className={`bm-card has-trailing stagger-item daily-bm-card${isSelected ? ' is-daily-selected' : ''}`}
                        onClick={() => handleSelectChartForBoard(cid, false)}
                      >
                        <BeatmapCardBg
                          bg={pickBeatmapBgUrl(it as Record<string, unknown>)}
                          cover={coverUrl(it.cover)}
                        />
                        <Link
                          href={`/chart/${it.id}`}
                          className="bm-thumb"
                          onClick={(e) => e.stopPropagation()}
                          aria-label={it.title || `Chart #${it.id}`}
                        >
                          <img
                            src={coverUrl(it.cover)}
                            alt={it.title ?? `Chart #${it.id}`}
                            width={92}
                            height={92}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        </Link>

                        <div className="bm-body">
                          <div className="bm-title">{it.title || `Chart #${it.id}`}</div>
                          <div className="bm-sub">{it.version || `c${it.id}`}</div>
                          <div className="bm-meta">
                            <span className="pill-tag daily-meta-pill">
                              <ModeIcon mode={modeId} size={12} />
                              {formatChartModeLabel({ mode: modeId, version: it.version })}
                            </span>
                            <button
                              type="button"
                              className={`daily-cid-chip daily-meta-pill mono${isCopied ? ' is-copied' : ''}`}
                              onClick={(e) => void copyChartId(it.id, e)}
                              title={vt(lang, 'daily.copyId', { id: it.id })}
                            >
                              {isCopied ? '✓' : `c${it.id}`}
                            </button>
                          </div>
                        </div>

                        <Link
                          href={`/chart/${it.id}`}
                          className="daily-card-open"
                          onClick={(e) => e.stopPropagation()}
                          title={vt(lang, 'daily.openChart')}
                          aria-label={vt(lang, 'daily.openChart')}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                            <path d="M7 17L17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </Link>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {/* 2. Full-Width Normalized Daily Score Leaderboard (Same 7 Columns as ChartPage) */}
            <section
              ref={boardSectionRef}
              className="section-block"
              aria-label={vt(lang, 'daily.board.title')}
            >
              <div className="section-bar daily-pool-bar">
                <div className="daily-panel-title-wrap">
                  <h2>{vt(lang, 'daily.board.title')}</h2>
                  {effectiveBoardTab === 'chart' && selectedChartId > 0 && (
                    <span className="pill-tag is-live-pill">
                      <span className="daily-live-dot" aria-hidden="true" />
                      {vt(lang, 'daily.board.liveBadge')}
                    </span>
                  )}
                </div>

                {showDailyOverallRank ? (
                  <div className="daily-seg-tabs" role="tablist" ref={segTabsRef}>
                    <span className="daily-seg-glider" ref={segGliderRef} aria-hidden="true" />
                    <button
                      type="button"
                      role="tab"
                      className={`daily-seg-btn${effectiveBoardTab === 'today' ? ' is-active' : ''}`}
                      aria-selected={effectiveBoardTab === 'today'}
                      onClick={() => setBoardTab('today')}
                    >
                      {vt(lang, 'daily.board.tabToday')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={`daily-seg-btn${effectiveBoardTab === 'chart' ? ' is-active' : ''}`}
                      aria-selected={effectiveBoardTab === 'chart'}
                      onClick={() => setBoardTab('chart')}
                    >
                      {vt(lang, 'daily.board.tabChart')}
                    </button>
                  </div>
                ) : (
                  selectedChart && (
                    <Link href={`/chart/${selectedChart.id}`} className="btn-ghost">
                      {vt(lang, 'daily.openChart')} →
                    </Link>
                  )
                )}
              </div>

              {effectiveBoardTab === 'chart' && items.length > 0 && (
                <div className="daily-chart-picker">
                  <div
                    ref={chartPillsRef}
                    className={`daily-chart-pills${chartPillsScrollCue.left ? ' has-scroll-left' : ''}${chartPillsScrollCue.right ? ' has-scroll-right' : ''}`}
                  >
                    {items.map((it) => {
                      const cid = num(it.id, 0)
                      const active = cid === selectedChartId
                      return (
                        <button
                          key={it.id}
                          type="button"
                          className={`chip${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => setSelectedChartId(cid)}
                        >
                          <ModeIcon mode={num(it.mode, 0)} size={13} />
                          <span className="daily-chip-label">{it.title || `c${it.id}`}</span>
                        </button>
                      )
                    })}
                  </div>
                  {showDailyOverallRank && selectedChart && (
                    <Link href={`/chart/${selectedChart.id}`} className="btn-ghost">
                      {vt(lang, 'daily.openChart')} →
                    </Link>
                  )}
                </div>
              )}

              {effectiveBoardTab === 'chart' && liveError ? (
                <div className="empty-state">
                  <p>{vt(lang, 'daily.board.error')}</p>
                  <button
                    type="button"
                    className="btn-white btn-sm"
                    onClick={() => setLiveReloadNonce((n) => n + 1)}
                  >
                    {vt(lang, 'daily.board.retry')}
                  </button>
                </div>
              ) : (
                <div className="table-scroll">
                  <div
                    className="rank-board rank-board-chart"
                    data-lang={lang}
                    role="table"
                    aria-label={vt(lang, 'daily.board.title')}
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

                    <div
                      key={`${effectiveBoardTab}-${effectiveBoardTab === 'chart' ? selectedChartId : 'today'}`}
                      className="rank-board-body daily-rank-body-anim"
                      role="rowgroup"
                    >
                      {effectiveBoardTab === 'chart' && (liveLoading || (dailyLoading && selectedChartId <= 0)) ? (
                        <RankBoardSkeletonRows rows={8} cols={8} />
                      ) : normalizedScores.length === 0 ? (
                        <div className="rank-board-empty">{vt(lang, 'daily.board.empty')}</div>
                      ) : (
                        normalizedScores.map((item, idx) => {
                          const rankNo = item.ranking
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
                          const isMe = Boolean(sessionUid && item.uid && item.uid === sessionUid)
                          const banner = item.uid
                            ? getRowBannerState(item.uid, isTop3)
                            : { url: undefined, visible: false }

                          return (
                            <div
                              key={item.key}
                              role="row"
                              data-rank={rankNo}
                              data-uid={item.uid}
                              style={{ animationDelay: `${Math.min(idx, 9) * 24}ms` }}
                              className={[
                                'rank-row',
                                'daily-rank-anim-row',
                                item.uid ? 'is-clickable' : '',
                                isTop3 ? 'is-top3' : '',
                                isMe ? 'is-me' : '',
                                banner.visible ? 'has-banner' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              onPointerEnter={(ev) => {
                                if (item.uid) handleRowPointerEnter(item.uid, isTop3, ev.pointerType)
                              }}
                              onPointerLeave={() => {
                                if (item.uid) handleRowPointerLeave(item.uid)
                              }}
                              onClick={(ev) => {
                                if (item.uid) handleInteractiveRowClick(ev, `/player/${item.uid}`, navigate)
                              }}
                            >
                              {item.uid && (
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
                                    onLoad={() => markBannerLoaded(banner.url!)}
                                    onError={() => markBannerFailed(banner.url!)}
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
                                    src={
                                      item.uid
                                        ? item.avatar
                                          ? avatarUrl(item.avatar, item.uid)
                                          : avatarUidUrl(item.uid)
                                        : undefined
                                    }
                                    seed={item.seed}
                                    ringUid={item.uid}
                                    showRing
                                    alt={item.username}
                                    className={`avatar-img ${isTop3 ? 'avatar-lg' : 'avatar-sm'}`}
                                    width={isTop3 ? 52 : 28}
                                    height={isTop3 ? 52 : 28}
                                  />
                                  {item.uid ? (() => {
                                    const nameColor = getPlayerNameColor(item.uid)
                                    return (
                                      <Link
                                        href={`/player/${item.uid}`}
                                        className={`rank-player-name${isTop3 ? ' is-top3' : ''}${nameColor ? ' is-colored-name' : ''}`}
                                        style={
                                          nameColor
                                            ? ({ '--player-name-color': nameColor } as CSSProperties)
                                            : undefined
                                        }
                                        onPointerEnter={(ev) =>
                                          handleNamePointerEnter(item.uid!, ev.pointerType)
                                        }
                                        onPointerLeave={() => handleNamePointerLeave(item.uid!)}
                                      >
                                        {item.username}
                                      </Link>
                                    )
                                  })() : (
                                    <span className={isTop3 ? 'rank-player-name is-top3' : 'rank-player-name'}>
                                      {item.username}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="rank-cell-col is-num rank-mod-cell" data-col="mod" role="cell">
                                {modKeys.length > 0 && <ModIcons value={item.mod} size={24} />}
                              </div>

                              <div className="rank-cell-col is-num" data-col="grade" role="cell">
                                <ScoreGradeBadge
                                  hasTooltip={hasTooltip}
                                  ariaLabel={gradeText !== '-' ? gradeText : undefined}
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
              )}

              {effectiveBoardTab === 'chart' && selectedChartId > 0 && !liveLoading && !liveError && (
                <div className="rank-board-foot">
                  <Link href={`/score/${selectedChartId}`} className="rank-board-more-link">
                    <span>{ct(lang, 'chart.ranking.fullBoard')}</span>
                    <span className="rank-board-more-arrow" aria-hidden="true">→</span>
                  </Link>
                </div>
              )}
            </section>

            {/*
              3. Full-Width Message Board (每日课题留言板)
              [DISABLED — 产品决定不做，样式已迁移至每张谱面详情页的展开留言板]
              `FEATURES.dailyLounge` 固定为 false，后端不实现 `/web/daily/lounge`。
            */}
            {showDailyLounge && (
            <section className="section-block" aria-label={vt(lang, 'daily.lounge.title')}>
              <div className="section-bar">
                <h2>{vt(lang, 'daily.lounge.title')}</h2>
                <span className="daily-board-reset">{vt(lang, 'daily.lounge.resetHint')}</span>
              </div>

              <div ref={boardSheetRef} className="surface-sheet daily-board-sheet">
                <div className="daily-msg-stream-wrap">
                  <div ref={msgStreamRef} className="daily-msg-stream">
                    {boardMessages.length === 0 ? (
                      <div className="daily-msg-empty">
                        <p>{vt(lang, 'daily.lounge.empty')}</p>
                      </div>
                    ) : boardMessages.map((msg) => {
                      const isLiked = likedIds.has(msg.id)
                      const likeCount = msg.likes + (isLiked ? 1 : 0)
                      const hasChartRef = Boolean(msg.chartId && msg.chartLabel)
                      const likeButton = (
                        <button
                          type="button"
                          className={`daily-like-btn num${isLiked ? ' is-liked' : ''}`}
                          onClick={() => toggleLike(msg.id)}
                          aria-pressed={isLiked}
                        >
                          <svg
                            className="daily-like-icon"
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill={isLiked ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 20.4l-1.45-1.32C5.4 14.36 2 11.27 2 7.5 2 4.42 4.42 2 7.5 2c1.74 0 3.41.81 4.5 2.09C13.09 2.81 14.76 2 16.5 2 19.58 2 22 4.42 22 7.5c0 3.77-3.4 6.86-8.55 11.58L12 20.4z" />
                          </svg>
                          {likeCount > 0 && <span>{likeCount}</span>}
                        </button>
                      )

                      return (
                        <div key={msg.id} className="daily-msg-row">
                          <AvatarImage
                            src={msg.uid ? avatarUidUrl(msg.uid) : undefined}
                            seed={msg.seed}
                            ringUid={msg.uid}
                            showRing
                            alt={msg.author}
                            className="avatar-img avatar-sm"
                            width={32}
                            height={32}
                          />
                          <div className="daily-msg-body">
                            <div className="daily-msg-head">
                              <strong className="daily-msg-author" style={{ overflowWrap: 'anywhere' }}>{msg.author}</strong>
                              {msg.mode !== undefined && (
                                <span className="daily-msg-mode">
                                  <ModeIcon mode={msg.mode} size={11} />
                                  {modeLabel(msg.mode)}
                                </span>
                              )}
                              <span className="daily-msg-time">{formatMsgTime(msg)}</span>
                              {msg.isOwn && (
                                <button
                                  type="button"
                                  className="daily-msg-del"
                                  onClick={() => handleDeleteLocalPost(msg.id)}
                                  aria-label={vt(lang, 'daily.lounge.delete')}
                                >
                                  {vt(lang, 'daily.lounge.delete')}
                                </button>
                              )}
                            </div>

                            {hasChartRef ? (
                              <>
                                <p className="daily-msg-text">{msg.text}</p>
                                <div className="daily-msg-foot">
                                  <button
                                    type="button"
                                    className="daily-msg-chart-ref"
                                    onClick={() => handleSelectChartForBoard(msg.chartId!, true)}
                                  >
                                    <span className="mono" style={{ flex: 'none' }}>c{msg.chartId}</span>
                                    <span style={{ minInlineSize: 0 }}>{msg.chartLabel}</span>
                                  </button>
                                  {likeButton}
                                </div>
                              </>
                            ) : (
                              <div className="daily-msg-compact">
                                <p className="daily-msg-text">{msg.text}</p>
                                {likeButton}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <OverlayScrollbar targetRef={msgStreamRef} />
                </div>

                {isLoggedIn && (
                  <form
                    ref={composerDockRef}
                    className={`daily-composer-dock${composerAtTop ? ' is-at-top' : ''}`}
                    onSubmit={handleSendMessage}
                  >
                    <div className="daily-composer-row">
                      {sessionUid && (
                        <AvatarImage
                          src={avatarUidUrl(sessionUid)}
                          seed={sessionUid}
                          ringUid={sessionUid}
                          showRing
                          ringWrapClassName="daily-composer-avatar-wrap"
                          alt={userName ?? ''}
                          className="avatar-img avatar-md daily-composer-avatar"
                          width={38}
                          height={38}
                        />
                      )}

                      <div className={`daily-input-shell${isMultiline ? ' is-multiline' : ''}`}>
                        <textarea
                          ref={textareaRef}
                          rows={1}
                          className="daily-composer-textarea"
                          value={draft}
                          maxLength={MAX_MSG_LEN}
                          placeholder={vt(lang, 'daily.lounge.placeholder')}
                          onChange={(e) => setDraft(e.target.value.slice(0, MAX_MSG_LEN))}
                          onKeyDown={handleComposerKeyDown}
                        />

                        <div className="daily-input-right" ref={attachWrapRef}>
                          {draft.length >= 100 && (
                            <span
                              className={`daily-char-count mono num${draft.length >= 145 ? ' is-near-limit' : ''}`}
                            >
                              {draft.length}/{MAX_MSG_LEN}
                            </span>
                          )}

                          {items.length > 0 && (
                            attachedChart ? (
                              <span className="daily-inline-attached">
                                <span className="mono">c{attachedChart.id}</span>
                                <span className="daily-inline-attached-name">
                                  {attachedChart.title || `#${attachedChart.id}`}
                                </span>
                                <button
                                  type="button"
                                  className="daily-attached-clear"
                                  onClick={() => setAttachedChartId(null)}
                                  aria-label={vt(lang, 'daily.lounge.noChart')}
                                >
                                  ×
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                className={`daily-inline-attach-btn${attachOpen ? ' is-open' : ''}`}
                                onClick={() => setAttachOpen((v) => !v)}
                                aria-expanded={attachOpen}
                                title={vt(lang, 'daily.lounge.attachChart')}
                              >
                                <span className="mono">#</span>
                                <span>{vt(lang, 'daily.lounge.attachChart')}</span>
                              </button>
                            )
                          )}

                          {attachOpen && !attachedChart && items.length > 0 && (
                            <div className="daily-attach-popover" role="listbox" aria-label={vt(lang, 'daily.lounge.attachChart')}>
                              {items.map((it) => {
                                const cid = num(it.id, 0)
                                return (
                                  <button
                                    key={it.id}
                                    type="button"
                                    role="option"
                                    className="daily-attach-opt"
                                    onClick={() => {
                                      setAttachedChartId(cid)
                                      setAttachOpen(false)
                                    }}
                                  >
                                    <ModeIcon mode={num(it.mode, 0)} size={12} />
                                    <span>{it.title || `c${it.id}`}</span>
                                    <span className="mono daily-attach-cid">c{it.id}</span>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="submit"
                        className="btn-ink daily-send-btn"
                        disabled={!draft.trim()}
                      >
                        {vt(lang, 'daily.lounge.send')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </section>
            )}
          </>
        ) : (
          /* Quest Tab (任务挑战) */
          <section className="section-block" aria-label={vt(lang, 'quest.title')}>
            {questLoading ? (
              <div className="v3-store-grid" aria-busy="true">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="v3-store-card">
                    <div className="skel-block" style={{ inlineSize: '50%', blockSize: 18 }} />
                    <div className="skel-block" style={{ inlineSize: '85%', blockSize: 14 }} />
                    <div className="skel-block" style={{ inlineSize: '100%', blockSize: 8 }} />
                  </div>
                ))}
              </div>
            ) : questItems.length === 0 ? (
              <div className="empty-state">
                <p>{vt(lang, 'quest.empty')}</p>
              </div>
            ) : (
              <div className="v3-store-grid stagger-list">
                {questItems.map((it) => {
                  const pct = Math.max(0, Math.min(100, Number(it.percent ?? 0)))
                  const completed = it.status === 2 || pct >= 100
                  const localized = localizeQuest(lang, it)
                  return (
                    <article className="v3-store-card daily-quest-card stagger-item" key={it.id}>
                      <div className="v3-store-card-top">
                        <h2 className="v3-store-name">{localized.name || `Quest #${it.id}`}</h2>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {localized.award && (
                            <span className="pill-tag num">{localized.award}</span>
                          )}
                          {it.type === 0 && localized.periodLabel ? (
                            <span className="pill-tag num">{localized.periodLabel}</span>
                          ) : completed ? (
                            <span className="pill-tag is-ink">{t('Complete!')}</span>
                          ) : null}
                        </div>
                      </div>
                      <div className="daily-quest-meta">
                        <p className="v3-store-desc">{localized.require || '—'}</p>
                        <span className={`daily-quest-pct mono num${completed ? ' is-done' : ''}`}>
                          {completed ? t('Complete!') : `${pct}%`}
                        </span>
                      </div>
                      <div className="daily-quest-track">
                        <div
                          className="daily-quest-fill"
                          style={{ inlineSize: `${completed ? 100 : pct}%` }}
                        />
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </PageShell>
  )
}
