import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import {
  fetchChartInfo,
  isAbortError,
  type RespChartInfo,
  type RespSongChartsItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link } from '../context/RouterContext'
import { useFeatureFlag } from '../config/features'
import {
  avatarUidUrl,
  avatarUrl,
  chartTypeBadge,
} from '../utils/formatters'
import { formatChartModeLabel } from '../utils/chartMode'
import { ct } from '../utils/clarityText'
import { vt } from '../utils/v3Text'
import AvatarImage from './AvatarImage'
import ModeIcon from './ModeIcon'

type CachedChartInfo = {
  info: RespChartInfo
  fetchedAt: number
}

const CACHE_TTL_MS = 180_000
const CACHE_MAX_ENTRIES = 120
const OPEN_DELAY_COLD_MS = 220
const OPEN_DELAY_WARM_MS = 120
const CLOSE_DELAY_MS = 110

const chartInfoCache = new Map<number, CachedChartInfo>()

const readCache = (cid: number): RespChartInfo | undefined => {
  const entry = chartInfoCache.get(cid)
  if (!entry) return undefined
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    chartInfoCache.delete(cid)
    return undefined
  }
  return entry.info
}

const writeCache = (cid: number, info: RespChartInfo) => {
  if (chartInfoCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = chartInfoCache.keys().next().value
    if (oldestKey !== undefined) chartInfoCache.delete(oldestKey)
  }
  chartInfoCache.set(cid, { info, fetchedAt: Date.now() })
}

const formatDuration = (sec?: number): string => {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '—'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const formatBpm = (bpm?: number): string => {
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return '—'
  return Number.isInteger(bpm) ? String(bpm) : Number(bpm.toFixed(2)).toString()
}

type SongChartHoverCardProps = {
  chart: RespSongChartsItem
  songBpm?: number
  isOpen: boolean
  onRequestOpen: (cid: number) => void
  onRequestClose: (cid: number) => void
  formatDate: (ts?: number) => string
}

export function SongChartHoverCard({
  chart,
  songBpm,
  isOpen,
  onRequestOpen,
  onRequestClose,
  formatDate,
}: SongChartHoverCardProps) {
  const { lang, t } = useI18n()
  const showNoteCount = useFeatureFlag('noteCount')
  const slotRef = useRef<HTMLDivElement>(null)
  const mobilePanelId = useId()
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [placement, setPlacement] = useState<'below' | 'above'>('below')
  const [mobileExpanded, setMobileExpanded] = useState(false)
  const [detail, setDetail] = useState<RespChartInfo | undefined>(() => readCache(chart.cid))
  const [loading, setLoading] = useState(false)
  const [fetchSettled, setFetchSettled] = useState(() => Boolean(readCache(chart.cid)))

  const wantsDetail = isOpen || mobileExpanded

  const clearTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  useEffect(() => {
    const cached = readCache(chart.cid)
    setDetail(cached)
    setLoading(false)
    setFetchSettled(Boolean(cached))
    setMobileExpanded(false)
  }, [chart.cid])

  useEffect(() => {
    return () => {
      clearTimers()
      abortRef.current?.abort()
    }
  }, [])

  useLayoutEffect(() => {
    if (!isOpen) return
    const el = slotRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    setPlacement(spaceBelow < 180 && spaceAbove > spaceBelow ? 'above' : 'below')
  }, [isOpen])

  useEffect(() => {
    if (!wantsDetail) return
    const cached = readCache(chart.cid)
    if (cached) {
      setDetail(cached)
      setLoading(false)
      setFetchSettled(true)
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    fetchChartInfo({ cid: chart.cid, meta: 1 }, { priority: 'low', signal: controller.signal })
      .then((resp) => {
        if (controller.signal.aborted) return
        if (resp.code === 0) {
          writeCache(chart.cid, resp)
          setDetail(resp)
        }
      })
      .catch((err) => {
        if (isAbortError(err)) return
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
          setFetchSettled(true)
        }
      })
    return () => {
      controller.abort()
    }
  }, [wantsDetail, chart.cid])

  const canHoverDevice = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !canHoverDevice()) return
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (isOpen) return
    const delay = readCache(chart.cid) ? OPEN_DELAY_WARM_MS : OPEN_DELAY_COLD_MS
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current)
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      onRequestOpen(chart.cid)
    }, delay)
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (!isOpen) return
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onRequestClose(chart.cid)
    }, CLOSE_DELAY_MS)
  }

  const badge = chartTypeBadge(chart.type)
  const creatorAvatar = chart.avatar
    ? avatarUrl(chart.avatar, chart.uid || chart.creator)
    : chart.uid
      ? avatarUidUrl(chart.uid)
      : undefined
  const levelVal =
    typeof chart.level === 'number' && Number.isFinite(chart.level) && chart.level > 0
      ? chart.level
      : undefined
  const hotValue =
    typeof chart.hot === 'number' && Number.isFinite(chart.hot) && chart.hot >= 0
      ? chart.hot
      : null

  const resolvedLength = detail?.length ?? chart.length
  const resolvedBpm = detail?.bpm ?? songBpm
  const nativeNoteCount =
    typeof detail?.noteCount === 'number' &&
    Number.isFinite(detail.noteCount) &&
    detail.noteCount > 0
      ? Math.round(detail.noteCount)
      : undefined
  const displayNotesCell = nativeNoteCount !== undefined || showNoteCount

  const likeCount = detail?.like ?? 0
  const dislikeCount = detail?.dislike ?? 0
  const totalVotes = likeCount + dislikeCount
  const ratingText =
    totalVotes >= 10
      ? `${((likeCount / totalVotes) * 5).toFixed(1)} / 5`
      : totalVotes > 0
        ? `${likeCount} ${t('chart.score.like')}`
        : '--'

  const resolvedTags = useMemo(() => {
    if (!detail?.tags?.length || !detail?.tagOptions?.length) return []
    const byId = new Map(detail.tagOptions.map((opt) => [opt.id, opt.name]))
    return detail.tags
      .map((id) => byId.get(id))
      .filter((name): name is string => Boolean(name))
      .slice(0, 5)
  }, [detail?.tags, detail?.tagOptions])

  const isDetailLoading = loading || (wantsDetail && !detail && !fetchSettled)

  const renderDetailContent = () => (
    <>
      <div className={`song-pop-specs${displayNotesCell ? ' has-4' : ''}`}>
        <div className="song-pop-spec">
          <span className="song-pop-label">{vt(lang, 'chart.spec.length')}</span>
          <strong className="song-pop-val mono num">{formatDuration(resolvedLength)}</strong>
        </div>
        <div className="song-pop-spec">
          <span className="song-pop-label">{vt(lang, 'chart.spec.bpm')}</span>
          <strong className="song-pop-val mono num">
            {isDetailLoading && resolvedBpm === undefined ? (
              <span className="skel-block song-pop-skel" aria-hidden="true" />
            ) : (
              formatBpm(resolvedBpm)
            )}
          </strong>
        </div>
        {displayNotesCell && (
          <div className="song-pop-spec">
            <span className="song-pop-label">{vt(lang, 'chart.spec.notes')}</span>
            <strong className="song-pop-val mono num">
              {isDetailLoading && nativeNoteCount === undefined ? (
                <span className="skel-block song-pop-skel" aria-hidden="true" />
              ) : nativeNoteCount !== undefined ? (
                nativeNoteCount.toLocaleString()
              ) : (
                '—'
              )}
            </strong>
          </div>
        )}
        <div
          className="song-pop-spec"
          title={
            totalVotes > 0
              ? `${likeCount} ${t('chart.score.like')} · ${dislikeCount} ${t('chart.score.dislike')}`
              : undefined
          }
        >
          <span className="song-pop-label">{t('chart.score.title')}</span>
          <strong className="song-pop-val mono num">
            {isDetailLoading && !detail ? (
              <span className="skel-block song-pop-skel" aria-hidden="true" />
            ) : (
              ratingText
            )}
          </strong>
        </div>
      </div>

      <div className="song-pop-foot">
        <span className="song-pop-reviewer">
          {detail?.publisher ? (
            <>
              <span>{t('chart.meta.publisher')}</span>
              <strong>{detail.publisher}</strong>
            </>
          ) : isDetailLoading && !detail ? (
            <span className="skel-block song-pop-skel-wide" aria-hidden="true" />
          ) : null}
        </span>
        <span className="song-pop-id mono">c{chart.cid}</span>
      </div>

      {resolvedTags.length > 0 && (
        <div className="song-pop-tags">
          {resolvedTags.map((tag) => (
            <span key={tag} className="pill-tag">
              {tag}
            </span>
          ))}
        </div>
      )}
    </>
  )

  return (
    <div
      ref={slotRef}
      className={`song-chart-slot stagger-item${isOpen ? ' is-pop-open' : ''}${mobileExpanded ? ' is-mobile-open' : ''}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <Link href={`/chart/${chart.cid}`} className="song-chart-card">
        <div className="song-chart-head">
          <div className="song-chart-head-main">
            <span className="pill-tag">
              <ModeIcon mode={chart.mode} size={12} />
              {formatChartModeLabel({
                mode: chart.mode,
                version: chart.version,
                tags: detail?.tags,
                tagOptions: detail?.tagOptions,
              })}
            </span>
            <strong
              className="song-chart-title"
              title={chart.version || t('song.charts.untitled')}
            >
              {chart.version || t('song.charts.untitled')}
            </strong>
            {levelVal !== undefined && (
              <span className="song-chart-lv num">Lv.{levelVal}</span>
            )}
          </div>
          {badge && (
            <span className={badge.className}>
              {badge.label}
            </span>
          )}
        </div>
        <div className="song-chart-foot">
          <span className="song-creator-inline">
            <AvatarImage
              src={creatorAvatar}
              seed={chart.uid || chart.creator}
              alt={chart.creator || ''}
              className="avatar-img avatar-xs"
              width={24}
              height={24}
              loading="lazy"
            />
            <span className="song-creator-name">
              {chart.creator
                ? t('song.charts.creator', { name: chart.creator })
                : t('song.charts.creatorUnknown')}
            </span>
          </span>
          <span className="song-chart-foot-meta">
            {hotValue !== null && (
              <>
                <span
                  className="song-chart-hot num"
                  title={`${t('song.charts.table.hot')}: ${hotValue.toLocaleString()}`}
                  aria-label={`${t('song.charts.table.hot')} ${hotValue.toLocaleString()}`}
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
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="num">{formatDate(chart.time)}</span>
          </span>
        </div>
      </Link>

      <button
        type="button"
        className="song-chart-mobile-btn"
        aria-expanded={mobileExpanded}
        aria-controls={mobilePanelId}
        aria-label={
          mobileExpanded
            ? ct(lang, 'player.section.showLess')
            : ct(lang, 'history.table.details')
        }
        data-stop-row-click="true"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setMobileExpanded((v) => !v)
        }}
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

      <div
        id={mobilePanelId}
        className={`song-chart-mobile-panel${mobileExpanded ? ' is-open' : ''}`}
        role="region"
        aria-label={chart.version || `c${chart.cid}`}
        hidden={!mobileExpanded}
      >
        {mobileExpanded && renderDetailContent()}
      </div>

      {isOpen && (
        <div
          className={`song-chart-popover${placement === 'above' ? ' is-above' : ''}`}
          role="region"
          aria-label={chart.version || `c${chart.cid}`}
        >
          {renderDetailContent()}
        </div>
      )}
    </div>
  )
}

export default SongChartHoverCard
