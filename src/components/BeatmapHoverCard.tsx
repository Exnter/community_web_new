import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import {
  fetchSongCharts,
  isAbortError,
  type RespSongChartsItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link } from '../context/RouterContext'
import { chartTypeBadge, modeLabel } from '../utils/formatters'
import { ct } from '../utils/clarityText'
import ModeIcon from './ModeIcon'
import OverlayScrollbar from './OverlayScrollbar'

export type BeatmapCardItem = {
  sid: number
  title: string
  artist: string
  cover: string
  modeLabels: string[]
  length?: number
  bpm?: number
  lastedit?: number
}

type CachedSongCharts = {
  items: RespSongChartsItem[]
  hasMore: boolean
  fetchedAt: number
}

const CACHE_TTL_MS = 180_000
const CACHE_MAX_ENTRIES = 120
const OPEN_DELAY_COLD_MS = 260
const OPEN_DELAY_WARM_MS = 140
const CLOSE_DELAY_MS = 120

const songChartsCache = new Map<number, CachedSongCharts>()

const readCache = (sid: number): CachedSongCharts | undefined => {
  const entry = songChartsCache.get(sid)
  if (!entry) return undefined
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    songChartsCache.delete(sid)
    return undefined
  }
  return entry
}

const writeCache = (sid: number, items: RespSongChartsItem[], hasMore: boolean) => {
  if (songChartsCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = songChartsCache.keys().next().value
    if (oldestKey !== undefined) songChartsCache.delete(oldestKey)
  }
  songChartsCache.set(sid, { items, hasMore, fetchedAt: Date.now() })
}

type BeatmapHoverCardProps = {
  item: BeatmapCardItem
  activeMode?: number
  isOpen: boolean
  onRequestOpen: (sid: number) => void
  onRequestClose: (sid: number) => void
  formatDuration?: (sec?: number) => string
  formatUpdated?: (ts?: number) => string
}

export function BeatmapHoverCard({
  item,
  activeMode = -1,
  isOpen,
  onRequestOpen,
  onRequestClose,
  formatDuration,
  formatUpdated,
}: BeatmapHoverCardProps) {
  const { lang } = useI18n()
  const slotRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const morphTimerRef = useRef<number | null>(null)
  const lastSkelHeightRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const canPopover = Number.isInteger(item.sid) && item.sid > 0
  const cachedInit = canPopover ? readCache(item.sid) : undefined
  const [charts, setCharts] = useState<RespSongChartsItem[]>(() => cachedInit?.items ?? [])
  const [hasMore, setHasMore] = useState(() => cachedInit?.hasMore ?? false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [flipAbove, setFlipAbove] = useState(false)
  const [isScrollable, setIsScrollable] = useState(false)
  const [revealedFromLoad, setRevealedFromLoad] = useState(false)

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
    return () => {
      clearTimers()
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current)
        morphTimerRef.current = null
      }
      abortRef.current?.abort()
    }
  }, [])

  // Fetch song charts on demand when popover opens (rate-limit safe, low priority, cached)
  useEffect(() => {
    if (!isOpen || !canPopover) {
      abortRef.current?.abort()
      abortRef.current = null
      return
    }

    const cached = readCache(item.sid)
    if (cached) {
      setCharts(cached.items)
      setHasMore(cached.hasMore)
      setLoading(false)
      setError(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(false)

    fetchSongCharts({ sid: item.sid }, { priority: 'low', signal: controller.signal })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0 || !Array.isArray(resp.data)) {
          setError(true)
          setCharts([])
          setHasMore(false)
          return
        }
        writeCache(item.sid, resp.data, Boolean(resp.hasMore))
        setCharts(resp.data)
        setHasMore(Boolean(resp.hasMore))
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return
        setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [isOpen, item.sid, canPopover])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onRequestClose(item.sid)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, item.sid, onRequestClose])

  const computePlacement = () => {
    const el = slotRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    setFlipAbove(spaceBelow < 310 && spaceAbove > spaceBelow)
  }

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPopover || e.pointerType === 'touch') return
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (isOpen) return
    const delay = readCache(item.sid) ? OPEN_DELAY_WARM_MS : OPEN_DELAY_COLD_MS
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current)
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      computePlacement()
      onRequestOpen(item.sid)
    }, delay)
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPopover || e.pointerType === 'touch') return
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (!isOpen) return
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onRequestClose(item.sid)
    }, CLOSE_DELAY_MS)
  }

  const sortedCharts = useMemo(() => {
    if (charts.length === 0) return []
    return [...charts].sort((a, b) => {
      if (activeMode >= 0) {
        const aMatch = a.mode === activeMode ? 0 : 1
        const bMatch = b.mode === activeMode ? 0 : 1
        if (aMatch !== bMatch) return aMatch - bMatch
      }
      const aType = a.type ?? -1
      const bType = b.type ?? -1
      if (aType !== bType) return bType - aType // Stable (2) -> Beta (1) -> Alpha (0)
      const aMode = a.mode ?? 99
      const bMode = b.mode ?? 99
      if (aMode !== bMode) return aMode - bMode
      return (a.level ?? 0) - (b.level ?? 0)
    })
  }, [charts, activeMode])

  const isColdPending =
    isOpen && canPopover && !error && charts.length === 0 && !readCache(item.sid)
  const isFetching = loading || isColdPending

  useLayoutEffect(() => {
    const clearMorph = () => {
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current)
        morphTimerRef.current = null
      }
      const bodyEl = bodyRef.current
      if (bodyEl) {
        bodyEl.classList.remove('is-morphing')
        bodyEl.style.blockSize = ''
        bodyEl.style.transition = ''
      }
    }

    if (!isOpen) {
      clearMorph()
      lastSkelHeightRef.current = null
      setIsScrollable(false)
      setRevealedFromLoad(false)
      return
    }

    if (isFetching) {
      clearMorph()
      setIsScrollable(false)
      setRevealedFromLoad(false)
      const contentEl = contentRef.current
      if (contentEl) {
        const h = Math.ceil(contentEl.scrollHeight)
        if (h > 0) lastSkelHeightRef.current = h
      }
      return
    }

    const listEl = listRef.current
    const nextScrollable =
      !error && sortedCharts.length > 0 && Boolean(listEl && listEl.scrollHeight > listEl.clientHeight + 1)
    if (nextScrollable !== isScrollable) {
      setIsScrollable(nextScrollable)
      return
    }

    const fromH = lastSkelHeightRef.current
    if (fromH === null) return
    lastSkelHeightRef.current = null
    setRevealedFromLoad(true)

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const bodyEl = bodyRef.current
    const contentEl = contentRef.current
    if (reduceMotion || !bodyEl || !contentEl) return

    const toH = Math.ceil(contentEl.scrollHeight)
    if (toH <= 0 || Math.abs(toH - fromH) <= 1) return

    clearMorph()
    bodyEl.style.transition = 'none'
    bodyEl.style.blockSize = `${fromH}px`
    bodyEl.classList.add('is-morphing')
    void bodyEl.offsetHeight
    bodyEl.style.transition = ''
    bodyEl.style.blockSize = `${toH}px`

    const finish = () => {
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current)
        morphTimerRef.current = null
      }
      bodyEl.classList.remove('is-morphing')
      bodyEl.style.blockSize = ''
      bodyEl.removeEventListener('transitionend', onEnd)
    }
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target === bodyEl && (ev.propertyName === 'block-size' || ev.propertyName === 'height')) {
        finish()
      }
    }
    bodyEl.addEventListener('transitionend', onEnd)
    morphTimerRef.current = window.setTimeout(finish, 340)

    return () => {
      bodyEl.removeEventListener('transitionend', onEnd)
    }
  }, [isOpen, isFetching, error, sortedCharts, isScrollable])

  const showFooter = !isFetching && !error && sortedCharts.length > 0 && (hasMore || isScrollable)
  const countText = ct(lang, 'charts.hover.footerCount').replace(
    '{{count}}',
    hasMore ? `${sortedCharts.length}+` : String(sortedCharts.length),
  )

  return (
    <div
      ref={slotRef}
      className={`bm-card-slot stagger-item${isOpen ? ' is-pop-open' : ''}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <Link href={`/song/${item.sid}`} className="bm-card">
        <div className="bm-thumb">
          <img
            src={item.cover}
            alt={item.title}
            width={92}
            height={92}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="bm-body">
          <div className="bm-title">{item.title}</div>
          <div className="bm-sub">{item.artist}</div>
          <div className="bm-meta">
            {item.modeLabels.slice(0, 3).map((m) => (
              <span key={m} className="pill-tag">
                <ModeIcon mode={m} size={12} />
                {m}
              </span>
            ))}
            {formatDuration && (
              <span className="bm-meta-num mono num">
                {formatDuration(item.length)} · {item.bpm ? `${item.bpm} BPM` : '—'}
              </span>
            )}
            {formatUpdated && (
              <span className="bm-meta-num num" style={{ marginInlineStart: 'auto' }}>
                {formatUpdated(item.lastedit)}
              </span>
            )}
          </div>
        </div>
      </Link>

      {isOpen && canPopover && (
        <div
          className={`bm-charts-popover${flipAbove ? ' is-above' : ''}`}
          role="region"
          aria-label={ct(lang, 'charts.hover.title')}
        >
          <div ref={bodyRef} className="bm-pop-body">
            <div
              ref={contentRef}
              className={`bm-pop-content${revealedFromLoad ? ' is-revealed' : ''}`}
            >
              {isFetching ? (
                <div className="bm-pop-skel" aria-busy="true" aria-label={ct(lang, 'charts.hover.loading')}>
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div key={idx} className="bm-pop-skel-row">
                      <span className="skel-block" style={{ inlineSize: 52, blockSize: 18 }} />
                      <span className="skel-block" style={{ inlineSize: '46%', blockSize: 13 }} />
                      <span className="skel-block" style={{ inlineSize: 36, blockSize: 13, marginInlineStart: 'auto' }} />
                      <span className="skel-block" style={{ inlineSize: 48, blockSize: 18 }} />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <p className="bm-pop-empty">{ct(lang, 'charts.hover.error')}</p>
              ) : sortedCharts.length === 0 ? (
                <p className="bm-pop-empty">{ct(lang, 'charts.hover.empty')}</p>
              ) : (
                <div className="bm-pop-list-wrap">
                  <div ref={listRef} className="bm-pop-list">
                    {sortedCharts.map((chart) => {
                      const badge = chartTypeBadge(chart.type)
                      const statusCls =
                        chart.type === 2
                          ? 'is-stable'
                          : chart.type === 1
                            ? 'is-beta'
                            : 'is-alpha'
                      const isModeDim = activeMode >= 0 && chart.mode !== activeMode
                      return (
                        <Link
                          key={chart.cid}
                          href={`/chart/${chart.cid}`}
                          className={`bm-pop-row${isModeDim ? ' is-dim' : ''}`}
                        >
                          <span className="bm-pop-mode">
                            <ModeIcon mode={chart.mode} size={13} />
                            <span>{modeLabel(chart.mode)}</span>
                          </span>
                          <span className="bm-pop-ver" title={chart.version || `c${chart.cid}`}>
                            {chart.version || `c${chart.cid}`}
                          </span>
                          <span className="bm-pop-lv mono num">
                            {chart.level !== undefined && chart.level > 0 ? `Lv.${chart.level}` : '—'}
                          </span>
                          {badge && (
                            <span className={`bm-pop-status ${statusCls}`}>
                              {badge.label}
                            </span>
                          )}
                        </Link>
                      )
                    })}
                  </div>
                  <OverlayScrollbar targetRef={listRef} />
                </div>
              )}

              {showFooter && (
                <div className="bm-pop-foot">
                  <span className="bm-pop-count num">{countText}</span>
                  <Link href={`/song/${item.sid}`} className="bm-pop-more">
                    {ct(lang, 'charts.hover.viewAll')} →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default BeatmapHoverCard
