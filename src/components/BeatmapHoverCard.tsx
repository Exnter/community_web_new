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
import { useAmbientColorSupport } from '../utils/ambientSupport'
import {
  compareChartsByModeCategory,
  extractKeyCount,
  formatChartModeLabel,
} from '../utils/chartMode'
import { ct } from '../utils/clarityText'
import { vt } from '../utils/v3Text'
import ModeIcon from './ModeIcon'
import OverlayScrollbar from './OverlayScrollbar'
import BeatmapCardBg from './BeatmapCardBg'
import ClarityDialog from './ClarityDialog'

export type BeatmapCardItem = {
  sid: number
  title: string
  artist: string
  cover: string
  bg?: string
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
  activeKeyCounts?: number[]
  isOpen: boolean
  onRequestOpen: (sid: number) => void
  onRequestClose: (sid: number) => void
  formatDuration?: (sec?: number) => string
  formatUpdated?: (ts?: number) => string
}

export function BeatmapHoverCard({
  item,
  activeMode = -1,
  activeKeyCounts = [],
  isOpen,
  onRequestOpen,
  onRequestClose,
  formatDuration,
  formatUpdated,
}: BeatmapHoverCardProps) {
  const { lang } = useI18n()
  const ambientColorSupported = useAmbientColorSupport()
  const slotRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const morphTimerRef = useRef<number | null>(null)
  const lastSkelHeightRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null)
  const tintAnimRef = useRef<{
    rafId: number | null
    lastTs: number
    gx: number
    gy: number
    rx: number
    ry: number
    rot: number
    cx: number
    cy: number
    clear: number
    tgx: number
    tgy: number
    trx: number
    try_: number
    trot: number
    tcx: number
    tcy: number
    tclear: number
  }>({
    rafId: null,
    lastTs: 0,
    gx: 0.47,
    gy: 0.3,
    rx: 0.56,
    ry: 0.38,
    rot: -4,
    cx: 0.56,
    cy: 1.18,
    clear: 0,
    tgx: 0.47,
    tgy: 0.3,
    trx: 0.56,
    try_: 0.38,
    trot: -4,
    tcx: 0.56,
    tcy: 1.18,
    tclear: 0,
  })

  const canPopover = Number.isInteger(item.sid) && item.sid > 0
  const cachedInit = canPopover ? readCache(item.sid) : undefined
  const [charts, setCharts] = useState<RespSongChartsItem[]>(() => cachedInit?.items ?? [])
  const [hasMore, setHasMore] = useState(() => cachedInit?.hasMore ?? false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [flipAbove, setFlipAbove] = useState(false)
  const [isScrollable, setIsScrollable] = useState(false)
  const [revealedFromLoad, setRevealedFromLoad] = useState(false)
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const [dialogMounted, setDialogMounted] = useState(false)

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
      if (tintAnimRef.current.rafId !== null) {
        window.cancelAnimationFrame(tintAnimRef.current.rafId)
        tintAnimRef.current.rafId = null
      }
      abortRef.current?.abort()
    }
  }, [])

  // Fetch song charts on demand when desktop popover or mobile preview sheet opens
  const wantsCharts = isOpen || mobileSheetOpen
  useEffect(() => {
    if (!wantsCharts || !canPopover) {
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
  }, [wantsCharts, item.sid, canPopover])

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

  const canHoverDevice = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPopover || e.pointerType === 'touch' || !canHoverDevice()) return
    lastPointerRef.current = { x: e.clientX, y: e.clientY }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (isOpen) {
      updateTintTargetsFromClient(e.clientX, e.clientY)
      return
    }
    const delay = readCache(item.sid) ? OPEN_DELAY_WARM_MS : OPEN_DELAY_COLD_MS
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current)
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      computePlacement()
      onRequestOpen(item.sid)
    }, delay)
  }

  const handleSlotPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPopover || e.pointerType === 'touch' || !canHoverDevice()) return
    lastPointerRef.current = { x: e.clientX, y: e.clientY }
    if (isOpen) {
      updateTintTargetsFromClient(e.clientX, e.clientY)
    }
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPopover || e.pointerType === 'touch') return
    lastPointerRef.current = null
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (!isOpen) return
    relaxTintTargets()
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onRequestClose(item.sid)
    }, CLOSE_DELAY_MS)
  }

  const sortedCharts = useMemo(() => {
    if (charts.length === 0) return []
    const activeKeySet = activeMode === 0 && activeKeyCounts.length > 0 ? new Set(activeKeyCounts) : null
    return [...charts].sort((a, b) => {
      if (activeMode >= 0) {
        const aMatch = a.mode === activeMode ? 0 : 1
        const bMatch = b.mode === activeMode ? 0 : 1
        if (aMatch !== bMatch) return aMatch - bMatch
      }
      if (activeKeySet) {
        const ak = extractKeyCount(a)
        const bk = extractKeyCount(b)
        const aKeyMatch = ak !== undefined && activeKeySet.has(ak) ? 0 : 1
        const bKeyMatch = bk !== undefined && activeKeySet.has(bk) ? 0 : 1
        if (aKeyMatch !== bKeyMatch) return aKeyMatch - bKeyMatch
      }
      return compareChartsByModeCategory(a, b)
    })
  }, [charts, activeMode, activeKeyCounts])

  const isColdPending =
    wantsCharts && canPopover && !error && charts.length === 0 && !readCache(item.sid)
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

  const applyTintVars = (el: HTMLDivElement, st: typeof tintAnimRef.current) => {
    el.style.setProperty('--pop-gx', `${(st.gx * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-gy', `${(st.gy * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-rx', `${(st.rx * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-ry', `${(st.ry * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-rot', `${st.rot.toFixed(2)}deg`)
    el.style.setProperty('--pop-cx', `${(st.cx * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-cy', `${(st.cy * 100).toFixed(2)}%`)
    el.style.setProperty('--pop-ca0', (1 - st.clear * 0.94).toFixed(3))
    el.style.setProperty('--pop-ca1', (1 - st.clear * 0.72).toFixed(3))
    el.style.setProperty('--pop-ca2', (1 - st.clear * 0.3).toFixed(3))
  }

  // Compute radial dome rest coordinates inside the centered 130%-width rotating square
  const getDomeGeometry = (el: HTMLDivElement | null, above: boolean) => {
    const rect = el?.getBoundingClientRect()
    const halfH =
      rect && rect.width > 0 && rect.height > 0
        ? Math.min(0.32, rect.height / (2 * rect.width * 1.3))
        : 0.17
    const restGy = above ? 0.5 + halfH + 0.03 : 0.5 - halfH - 0.03
    const restRy = Math.max(0.18, halfH * 2.25)
    return {
      halfH,
      restGx: 0.47,
      restGy,
      restRx: 0.56,
      restRy,
      restRot: above ? 4 : -4,
      restCx: 0.56,
      restCy: above ? -0.18 : 1.18,
    }
  }

  // Keep radial tint physics synced with popover orientation/size and idle when closed
  useEffect(() => {
    const st = tintAnimRef.current
    const g = getDomeGeometry(popoverRef.current, flipAbove)
    if (!isOpen) {
      if (st.rafId !== null) {
        window.cancelAnimationFrame(st.rafId)
        st.rafId = null
      }
      st.gx = st.tgx = g.restGx
      st.gy = st.tgy = g.restGy
      st.rx = st.trx = g.restRx
      st.ry = st.try_ = g.restRy
      st.rot = st.trot = g.restRot
      st.cx = st.tcx = g.restCx
      st.cy = st.tcy = g.restCy
      st.clear = st.tclear = 0
      return
    }
    if (st.tclear === 0) {
      st.gx = st.tgx = g.restGx
      st.gy = st.tgy = g.restGy
      st.rx = st.trx = g.restRx
      st.ry = st.try_ = g.restRy
      st.rot = st.trot = g.restRot
      st.cy = st.tcy = g.restCy
      if (popoverRef.current) applyTintVars(popoverRef.current, st)
    } else {
      st.try_ = g.restRy
    }
    if (lastPointerRef.current) {
      updateTintTargetsFromClient(lastPointerRef.current.x, lastPointerRef.current.y)
    }
  }, [isOpen, flipAbove, isFetching, sortedCharts.length])

  const startTintLoop = () => {
    const st = tintAnimRef.current
    if (st.rafId !== null) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      st.gx = st.tgx
      st.gy = st.tgy
      st.rx = st.trx
      st.ry = st.try_
      st.rot = st.trot
      st.cx = st.tcx
      st.cy = st.tcy
      st.clear = st.tclear
      if (popoverRef.current) applyTintVars(popoverRef.current, st)
      return
    }
    st.lastTs = performance.now()
    const step = (now: number) => {
      const el = popoverRef.current
      if (!el) {
        st.rafId = null
        return
      }
      const dt = Math.min(Math.max((now - st.lastTs) / 1000, 0.001), 0.05)
      st.lastTs = now
      // Heavy damping for gradient direction/rotation; medium viscous lag for magnetic white pocket
      const aDir = 1 - Math.exp(-dt * 1.25)
      const aDome = 1 - Math.exp(-dt * 1.6)
      const aPocket = 1 - Math.exp(-dt * 3.5)
      const aClear = 1 - Math.exp(-dt * 4.2)

      st.rot += (st.trot - st.rot) * aDir
      st.gx += (st.tgx - st.gx) * aDome
      st.gy += (st.tgy - st.gy) * aDome
      st.rx += (st.trx - st.rx) * aDome
      st.ry += (st.try_ - st.ry) * aDome
      st.cx += (st.tcx - st.cx) * aPocket
      st.cy += (st.tcy - st.cy) * aPocket
      st.clear += (st.tclear - st.clear) * aClear

      applyTintVars(el, st)

      const settled =
        Math.abs(st.trot - st.rot) < 0.04 &&
        Math.abs(st.tgx - st.gx) < 0.001 &&
        Math.abs(st.tgy - st.gy) < 0.001 &&
        Math.abs(st.trx - st.rx) < 0.001 &&
        Math.abs(st.try_ - st.ry) < 0.001 &&
        Math.abs(st.tcx - st.cx) < 0.001 &&
        Math.abs(st.tcy - st.cy) < 0.001 &&
        Math.abs(st.tclear - st.clear) < 0.001
      if (settled) {
        st.rot = st.trot
        st.gx = st.tgx
        st.gy = st.tgy
        st.rx = st.trx
        st.ry = st.try_
        st.cx = st.tcx
        st.cy = st.tcy
        st.clear = st.tclear
        applyTintVars(el, st)
        st.rafId = null
        return
      }
      st.rafId = window.requestAnimationFrame(step)
    }
    st.rafId = window.requestAnimationFrame(step)
  }

  const updateTintTargetsFromClient = (clientX: number, clientY: number) => {
    const el = popoverRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const mx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const my = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
    // Continuous proximity attenuation so sensing spans the parent card + gap + popover seamlessly
    const outsideY = Math.max(0, rect.top - clientY, clientY - rect.bottom)
    const influence = Math.max(0.42, 1 - outsideY / 210)
    const st = tintAnimRef.current
    const g = getDomeGeometry(el, flipAbove)
    const dirWeight = 0.58 + 0.42 * influence
    const sign = flipAbove ? -1 : 1
    const depthBoost = flipAbove ? 0.78 + (1 - my) * 0.42 : 0.78 + my * 0.42

    // Heavily-damped directional swing: tilts gradient axis & gently orbits the radial dome
    st.trot = g.restRot + sign * (0.5 - mx) * 52 * dirWeight * depthBoost
    st.tgx = g.restGx - (mx - 0.5) * 0.16 * dirWeight
    st.tgy = flipAbove
      ? g.restGy + my * g.halfH * 0.36 * influence
      : g.restGy - (1 - my) * g.halfH * 0.36 * influence
    st.trx = g.restRx + Math.abs(mx - 0.5) * 0.1 * influence
    st.try_ = g.restRy

    // Magnetic pale/white clearing pocket pulled toward pointer with viscous lag
    st.tcx = g.restCx + (mx - g.restCx) * (0.86 * (0.48 + 0.52 * influence))
    st.tcy = g.restCy + (my - g.restCy) * (0.88 * influence)
    st.tclear = Math.pow(influence, 1.55)
    startTintLoop()
  }

  const relaxTintTargets = () => {
    const st = tintAnimRef.current
    const g = getDomeGeometry(popoverRef.current, flipAbove)
    st.trot = g.restRot
    st.tgx = g.restGx
    st.tgy = g.restGy
    st.trx = g.restRx
    st.try_ = g.restRy
    st.tcx = g.restCx
    st.tcy = g.restCy
    st.tclear = 0
    startTintLoop()
  }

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
      onPointerMove={handleSlotPointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <Link href={`/song/${item.sid}`} className="bm-card">
        <BeatmapCardBg bg={item.bg} cover={item.cover} />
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
            {item.modeLabels.length > 3 ? (
              <span
                className="pill-tag is-mode-strip"
                title={item.modeLabels.join(' · ')}
                aria-label={item.modeLabels.join(', ')}
              >
                {item.modeLabels.map((m) => (
                  <span
                    key={m}
                    className={`bm-mode-glyph${
                      activeMode >= 0 && m === modeLabel(activeMode) ? ' is-active' : ''
                    }`}
                    title={m}
                  >
                    <ModeIcon mode={m} size={13} />
                  </span>
                ))}
              </span>
            ) : (
              item.modeLabels.map((m) => (
                <span key={m} className="pill-tag">
                  <ModeIcon mode={m} size={12} />
                  {m}
                </span>
              ))
            )}
            {formatDuration && (
              <span className="bm-meta-num mono num">
                {formatDuration(item.length)} · {item.bpm ? `${item.bpm} BPM` : '—'}
              </span>
            )}
            {formatUpdated && (
              <span className="bm-meta-num bm-meta-date num">
                {formatUpdated(item.lastedit)}
              </span>
            )}
          </div>
        </div>
      </Link>

      {canPopover && (
        <button
          type="button"
          className="bm-mobile-peek-btn"
          aria-label={ct(lang, 'charts.hover.title')}
          aria-haspopup="dialog"
          aria-expanded={mobileSheetOpen}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setDialogMounted(true)
            setMobileSheetOpen(true)
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16" />
            <path d="M4 12h12" />
            <path d="M4 17h9" />
          </svg>
        </button>
      )}

      {isOpen && canPopover && (
        <div
          ref={popoverRef}
          className={`bm-charts-popover${flipAbove ? ' is-above' : ''}`}
          role="region"
          aria-label={ct(lang, 'charts.hover.title')}
        >
          {ambientColorSupported && item.cover && (
            <span className="bm-pop-tint" aria-hidden="true">
              <span className="bm-pop-tint-field">
                <img
                  src={item.cover}
                  alt=""
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
              </span>
            </span>
          )}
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
                      const chartKey = extractKeyCount(chart)
                      const isModeDim =
                        (activeMode >= 0 && chart.mode !== activeMode) ||
                        (activeMode === 0 &&
                          activeKeyCounts.length > 0 &&
                          (chartKey === undefined || !activeKeyCounts.includes(chartKey)))
                      const hotValue =
                        typeof chart.hot === 'number' && Number.isFinite(chart.hot) && chart.hot >= 0
                          ? chart.hot
                          : null
                      const hotTitle = vt(lang, 'common.hot')
                      return (
                        <Link
                          key={chart.cid}
                          href={`/chart/${chart.cid}`}
                          className={`bm-pop-row${isModeDim ? ' is-dim' : ''}`}
                        >
                          <span className="bm-pop-mode">
                            <ModeIcon mode={chart.mode} size={13} />
                            <span>{formatChartModeLabel(chart)}</span>
                          </span>
                          <span className="bm-pop-ver" title={chart.version || `c${chart.cid}`}>
                            {chart.version || `c${chart.cid}`}
                          </span>
                          <span
                            className="bm-pop-hot num"
                            title={hotValue !== null ? `${hotTitle}: ${hotValue.toLocaleString()}` : undefined}
                          >
                            {hotValue !== null && (
                              <>
                                <svg
                                  className="bm-hot-icon"
                                  width="11"
                                  height="11"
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
                              </>
                            )}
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

      {canPopover && (dialogMounted || mobileSheetOpen) && (
        <ClarityDialog
          open={mobileSheetOpen}
          onClose={() => setMobileSheetOpen(false)}
          onExited={() => setDialogMounted(false)}
          className="bm-mobile-sheet"
          ariaLabel={item.title}
        >
          <div className="dlg-head">
            <div className="bm-mobile-sheet-head">
              <img
                src={item.cover}
                alt={item.title}
                width={42}
                height={42}
                referrerPolicy="no-referrer"
              />
              <div style={{ minInlineSize: 0 }}>
                <strong className="bm-mobile-sheet-title">{item.title}</strong>
                <span className="bm-mobile-sheet-sub">{item.artist}</span>
              </div>
            </div>
            <button
              type="button"
              className="circle-pill dlg-close-btn"
              onClick={() => setMobileSheetOpen(false)}
              aria-label={ct(lang, 'common.close')}
            >
              ✕
            </button>
          </div>
          <div className="dlg-body">
            {isFetching ? (
              <div className="bm-pop-skel" aria-busy="true">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="bm-pop-skel-row">
                    <span className="skel-block" style={{ inlineSize: 56, blockSize: 20 }} />
                    <span className="skel-block" style={{ inlineSize: '48%', blockSize: 14 }} />
                    <span className="skel-block" style={{ inlineSize: 40, blockSize: 14, marginInlineStart: 'auto' }} />
                  </div>
                ))}
              </div>
            ) : error ? (
              <p className="bm-pop-empty">{ct(lang, 'charts.hover.error')}</p>
            ) : sortedCharts.length === 0 ? (
              <p className="bm-pop-empty">{ct(lang, 'charts.hover.empty')}</p>
            ) : (
              <div className="bm-mobile-sheet-list">
                {sortedCharts.map((chart) => {
                  const badge = chartTypeBadge(chart.type)
                  const statusCls =
                    chart.type === 2 ? 'is-stable' : chart.type === 1 ? 'is-beta' : 'is-alpha'
                  const chartKey = extractKeyCount(chart)
                  const isModeDim =
                    (activeMode >= 0 && chart.mode !== activeMode) ||
                    (activeMode === 0 &&
                      activeKeyCounts.length > 0 &&
                      (chartKey === undefined || !activeKeyCounts.includes(chartKey)))
                  const hotValue =
                    typeof chart.hot === 'number' && Number.isFinite(chart.hot) && chart.hot >= 0
                      ? chart.hot
                      : null
                  return (
                    <Link
                      key={chart.cid}
                      href={`/chart/${chart.cid}`}
                      className={`bm-pop-row bm-mobile-sheet-row${isModeDim ? ' is-dim' : ''}`}
                      onClick={() => setMobileSheetOpen(false)}
                    >
                      <span className="bm-pop-mode">
                        <ModeIcon mode={chart.mode} size={14} />
                        <span>{formatChartModeLabel(chart)}</span>
                      </span>
                      <span className="bm-pop-ver">{chart.version || `c${chart.cid}`}</span>
                      <span className="bm-pop-hot num">
                        {hotValue !== null && (
                          <>
                            <svg
                              className="bm-hot-icon"
                              width="11"
                              height="11"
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
                          </>
                        )}
                      </span>
                      <span className="bm-pop-lv mono num">
                        {chart.level !== undefined && chart.level > 0 ? `Lv.${chart.level}` : '—'}
                      </span>
                      {badge && (
                        <span className={`bm-pop-status ${statusCls}`}>{badge.label}</span>
                      )}
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
          <div className="dlg-foot">
            <Link
              href={`/song/${item.sid}`}
              className="btn-ink"
              style={{ inlineSize: '100%', justifyContent: 'center' }}
              onClick={() => setMobileSheetOpen(false)}
            >
              {ct(lang, 'charts.hover.viewAll')} →
            </Link>
          </div>
        </ClarityDialog>
      )}
    </div>
  )
}

export default BeatmapHoverCard
