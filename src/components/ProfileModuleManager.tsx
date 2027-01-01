import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { Link } from '../context/RouterContext'
import { useI18n } from '../i18n'
import type {
  DanSet,
  RespPlayerActivityItem,
  RespPlayerChartItem,
  RespPlayerLabelItem,
  RespPlayerRecentScoreItem,
} from '../network/api'
import { ct } from '../utils/clarityText'
import {
  achieveCoverUrl,
  chartTypeBadge,
  coverUrl,
  playerLabelUrl,
} from '../utils/formatters'
import { formatChartModeLabel } from '../utils/chartMode'
import {
  localizeAchievement,
  localizePlayerActivity,
} from '../utils/serverText'
import {
  formatGradePill,
  normalizeJudgeLevel,
  resolveMGrade,
} from '../utils/scoreGrade'
import {
  areProfileLayoutsEqual,
  createDefaultProfileLayout,
  isDefaultProfileLayout,
  moveProfileModule,
  toggleProfileModuleVisible,
  type ProfileModuleId,
  type ProfileModuleItem,
} from '../utils/profileLayout'
import { courseRank } from './danDisplay'

export type PreviewAchieveItem = {
  id: number
  name: string
  desc: string
  cover: string
  type: number
}

export type ProfileModulePreviewData = {
  loadingByModule: Partial<Record<ProfileModuleId, boolean>>
  bioHtml: string
  bioHasContent: boolean
  danSets: DanSet[]
  danLoading: boolean
  danAvailable: boolean
  recentScores: RespPlayerRecentScoreItem[]
  activities: RespPlayerActivityItem[]
  labels: RespPlayerLabelItem[]
  achievements: PreviewAchieveItem[]
  achievementTotal?: number
  charts: RespPlayerChartItem[]
  stableCharts: number
  unstableCharts: number
}

export type ProfileModuleManagerProps = {
  uid?: number
  savedModules: readonly ProfileModuleItem[]
  draft?: ProfileModuleItem[]
  onDraftChange?: (next: ProfileModuleItem[] | ((prev: ProfileModuleItem[]) => ProfileModuleItem[])) => void
  preview: ProfileModulePreviewData
  saving?: boolean
  saveError?: string
  onSave: (modules: ProfileModuleItem[]) => Promise<boolean> | boolean | void
  onReset: () => Promise<boolean> | boolean | void
  onOpenBioTab?: () => void
}

const BASE_URL = import.meta.env.BASE_URL ?? '/'

function danBannerSrcFor(course: DanSet['courses'][number] | null, sets: DanSet[]): string {
  const first = sets[0]
  if (first?.mode === 3 || first?.series === 'catch') return `${BASE_URL}dan/covers/catch.webp`
  if (first?.mode === 6 || first?.series === 'ring') return `${BASE_URL}dan/covers/ring.webp`
  if (first?.keyCount === 6 || first?.series === '6k') return `${BASE_URL}dan/covers/6k.webp`
  if (course?.mark?.startsWith('EX-') || course?.group === 'Extra') {
    return `${BASE_URL}dan/covers/extra.webp`
  }
  return `${BASE_URL}dan/covers/regular.webp`
}

const fillTpl = (tpl: string, vars: Record<string, string | number>): string =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`,
  )

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

function summarizeTopDan(sets: DanSet[]) {
  let bestCourse: DanSet['courses'][number] | null = null
  let bestIsGokou = false
  let passedCount = 0
  let totalCount = 0

  for (const s of sets) {
    for (const c of s.courses) {
      totalCount += 1
      const gokouPass = c.gokou?.status === 'PASS'
      const stdPass = c.standard.status === 'PASS'
      if (!gokouPass && !stdPass) continue
      passedCount += 1
      if (!bestCourse || courseRank(c) > courseRank(bestCourse)) {
        bestCourse = c
        bestIsGokou = gokouPass
      } else if (bestCourse && courseRank(c) === courseRank(bestCourse) && gokouPass) {
        bestIsGokou = true
      }
    }
  }
  const bestAcc = bestCourse
    ? (bestIsGokou ? bestCourse.gokou?.play?.acc : bestCourse.standard.play?.acc)
    : undefined
  return { bestCourse, bestIsGokou, bestAcc, passedCount, totalCount }
}

function ModuleIcon({ id }: { id: ProfileModuleId }): ReactNode {
  switch (id) {
    case 'bio':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M4 5.5h12M4 10h12M4 14.5h7.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      )
    case 'dan':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M10 2.8 16 5.4v4.4c0 3.7-2.5 6.4-6 7.4-3.5-1-6-3.7-6-7.4V5.4L10 2.8Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="m7.5 10.1 1.7 1.7 3.4-3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'recent':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M3.5 14.5 7.5 10l3 2.5 6-7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13 5.5h3.5V9"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'activity':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <circle cx="5" cy="5.5" r="1.5" fill="currentColor" />
          <circle cx="5" cy="10" r="1.5" fill="currentColor" />
          <circle cx="5" cy="14.5" r="1.5" fill="currentColor" />
          <path
            d="M9 5.5h7M9 10h7M9 14.5h5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )
    case 'badges':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <rect
            x="2.8"
            y="5.5"
            width="14.4"
            height="9"
            rx="2.6"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M6.2 10h7.6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )
    case 'achievements':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M10 3.2 11.9 7l4.2.6-3.1 3 .7 4.2L10 12.8l-3.7 2 .7-4.2-3.1-3L8.1 7 10 3.2Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'charts':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M8.5 14.2V5.4l8-1.4v8.8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="6.2" cy="14.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="14.2" cy="13.2" r="2.2" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )
  }
}

type PointerDragState = {
  pointerId: number
  id: ProfileModuleId
  fromIndex: number
  dropIndex: number
  startY: number
  startScrollY: number
  lastClientY: number
  deltaY: number
  handleEl: HTMLButtonElement
}

export function ProfileModuleManager({
  uid,
  savedModules,
  draft: controlledDraft,
  onDraftChange,
  preview,
  saving = false,
  saveError = '',
  onSave,
  onReset,
  onOpenBioTab,
}: ProfileModuleManagerProps) {
  const { lang, t } = useI18n()

  const [internalDraft, setInternalDraft] = useState<ProfileModuleItem[]>(() => [...savedModules])
  const draft = controlledDraft ?? internalDraft
  const setDraft = useCallback(
    (next: ProfileModuleItem[] | ((prev: ProfileModuleItem[]) => ProfileModuleItem[])) => {
      if (onDraftChange) onDraftChange(next)
      else setInternalDraft(next)
    },
    [onDraftChange],
  )
  const [liveStatus, setLiveStatus] = useState('')
  const [justSaved, setJustSaved] = useState(false)

  // Keyboard grab-move-drop state
  const [grabbedId, setGrabbedId] = useState<ProfileModuleId | null>(null)
  const preGrabDraftRef = useRef<ProfileModuleItem[] | null>(null)
  const ignoreBlurRef = useRef(false)

  // Pointer drag state (single active pointer, dedicated drag handle only)
  const [dragVisual, setDragVisual] = useState<{
    id: ProfileModuleId
    deltaY: number
    dropIndex: number | null
  } | null>(null)
  const dragRef = useRef<PointerDragState | null>(null)

  const listRef = useRef<HTMLOListElement>(null)
  const rowRefs = useRef<Map<ProfileModuleId, HTMLLIElement>>(new Map())
  const upBtnRefs = useRef<Map<ProfileModuleId, HTMLButtonElement>>(new Map())
  const downBtnRefs = useRef<Map<ProfileModuleId, HTMLButtonElement>>(new Map())
  const handleBtnRefs = useRef<Map<ProfileModuleId, HTMLButtonElement>>(new Map())
  const flipRectsRef = useRef<Map<ProfileModuleId, DOMRect> | null>(null)
  const pendingFocusRef = useRef<{
    id: ProfileModuleId
    control: 'up' | 'down' | 'handle'
  } | null>(null)
  const liveTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!onDraftChange) setInternalDraft([...savedModules])
  }, [onDraftChange, savedModules])

  useEffect(() => {
    return () => {
      if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current)
      document.documentElement.classList.remove('is-pe-dragging')
    }
  }, [])

  const announce = useCallback((message: string) => {
    setLiveStatus('')
    if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current)
    liveTimerRef.current = window.setTimeout(() => {
      setLiveStatus(message)
      liveTimerRef.current = null
    }, 60)
  }, [])

  const moduleTitle = useCallback(
    (id: ProfileModuleId): string => {
      switch (id) {
        case 'bio':
          return ct(lang, 'player.nav.bio')
        case 'dan':
          return t('dan.title')
        case 'recent':
          return ct(lang, 'player.recent.title')
        case 'activity':
          return ct(lang, 'player.nav.activity')
        case 'badges':
          return ct(lang, 'player.badges.title')
        case 'achievements':
          return ct(lang, 'player.achieve.title')
        case 'charts':
          return ct(lang, 'player.nav.charts')
      }
    },
    [lang, t],
  )

  const danStats = useMemo(() => summarizeTopDan(preview.danSets), [preview.danSets])

  const moduleCountText = useCallback(
    (id: ProfileModuleId): string | null => {
      if (id !== 'dan' && preview.loadingByModule[id]) return null
      switch (id) {
        case 'recent':
          return preview.recentScores.length > 0 ? String(preview.recentScores.length) : null
        case 'activity':
          return preview.activities.length > 0 ? String(preview.activities.length) : null
        case 'badges':
          return preview.labels.length > 0 ? String(preview.labels.length) : null
        case 'achievements': {
          const total = preview.achievements.length
          return total > 0 ? String(total) : null
        }
        case 'charts': {
          const total = Math.max(
            preview.charts.length,
            preview.stableCharts + preview.unstableCharts,
          )
          return total > 0 ? String(total) : null
        }
        case 'dan':
          return danStats.passedCount > 0 ? `${danStats.passedCount}/${danStats.totalCount}` : null
        default:
          return null
      }
    },
    [danStats.passedCount, danStats.totalCount, preview],
  )

  const snapshotRects = useCallback(() => {
    if (prefersReducedMotion()) {
      flipRectsRef.current = null
      return
    }
    const map = new Map<ProfileModuleId, DOMRect>()
    rowRefs.current.forEach((el, id) => {
      el.getAnimations().forEach((anim) => anim.finish())
      map.set(id, el.getBoundingClientRect())
    })
    flipRectsRef.current = map
  }, [])

  // FLIP animation + focus preservation whenever draft order changes
  useLayoutEffect(() => {
    const pendingFocus = pendingFocusRef.current
    pendingFocusRef.current = null

    if (pendingFocus) {
      const row = rowRefs.current.get(pendingFocus.id)
      row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const targetBtn =
        pendingFocus.control === 'up'
          ? upBtnRefs.current.get(pendingFocus.id)
          : pendingFocus.control === 'down'
            ? downBtnRefs.current.get(pendingFocus.id)
            : handleBtnRefs.current.get(pendingFocus.id)
      if (targetBtn && !targetBtn.disabled) {
        ignoreBlurRef.current = true
        targetBtn.focus({ preventScroll: true })
        window.requestAnimationFrame(() => {
          ignoreBlurRef.current = false
        })
      }
    }

    const prevRects = flipRectsRef.current
    flipRectsRef.current = null
    if (!prevRects || prefersReducedMotion()) return

    rowRefs.current.forEach((el, id) => {
      const before = prevRects.get(id)
      if (!before) return
      const after = el.getBoundingClientRect()
      const dx = before.left - after.left
      const dy = before.top - after.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
      if (typeof el.animate === 'function') {
        el.animate(
          [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }],
          {
            duration: 240,
            easing: 'cubic-bezier(0.28, 0.11, 0.32, 1)',
          },
        )
      }
    })
  }, [draft])

  const commitStepMove = useCallback(
    (index: number, delta: -1 | 1, focusSource: 'up' | 'down' | 'handle') => {
      const targetIndex = index + delta
      if (targetIndex < 0 || targetIndex >= draft.length) return
      const item = draft[index]
      if (!item) return
      snapshotRects()

      let nextFocus: 'up' | 'down' | 'handle' = focusSource
      if (focusSource === 'up' && targetIndex === 0) nextFocus = 'down'
      if (focusSource === 'down' && targetIndex === draft.length - 1) nextFocus = 'up'
      pendingFocusRef.current = { id: item.id, control: nextFocus }

      setJustSaved(false)
      setDraft((prev) => moveProfileModule(prev, index, targetIndex))
      announce(
        fillTpl(ct(lang, 'player.edit.modules.announcedMove'), {
          name: moduleTitle(item.id),
          pos: targetIndex + 1,
        }),
      )
    },
    [announce, draft, lang, moduleTitle, snapshotRects],
  )

  const clearDropMarker = useCallback(() => {
    const listEl = listRef.current
    if (!listEl) return
    listEl.removeAttribute('data-drop')
    listEl.style.removeProperty('--drop-x')
    listEl.style.removeProperty('--drop-y')
    listEl.style.removeProperty('--drop-w')
  }, [])

  const updateDropMarker = useCallback(
    (fromIndex: number, dropIndex: number) => {
      const listEl = listRef.current
      if (!listEl) return
      if (dropIndex === fromIndex || dropIndex === fromIndex + 1) {
        clearDropMarker()
        return
      }
      const listRect = listEl.getBoundingClientRect()
      const orderedEls = draft
        .map((m) => rowRefs.current.get(m.id))
        .filter((el): el is HTMLLIElement => Boolean(el))
      if (orderedEls.length === 0) return

      let lineY: number
      if (dropIndex <= 0) {
        lineY = orderedEls[0].getBoundingClientRect().top - 5
      } else if (dropIndex >= orderedEls.length) {
        lineY = orderedEls[orderedEls.length - 1].getBoundingClientRect().bottom + 5
      } else {
        const prevRect = orderedEls[dropIndex - 1].getBoundingClientRect()
        const nextRect = orderedEls[dropIndex].getBoundingClientRect()
        lineY = (prevRect.bottom + nextRect.top) / 2
      }

      listEl.setAttribute('data-drop', 'vertical')
      listEl.style.setProperty('--drop-x', `${Math.round(listRect.left + 12)}px`)
      listEl.style.setProperty('--drop-y', `${Math.round(lineY)}px`)
      listEl.style.setProperty('--drop-w', `${Math.max(0, Math.round(listRect.width - 24))}px`)
    },
    [clearDropMarker, draft],
  )

  const computeDropIndex = useCallback(
    (clientY: number): number => {
      const listEl = listRef.current
      if (!listEl) return 0
      const listRect = listEl.getBoundingClientRect()
      const pointerInList = clientY - listRect.top - listEl.clientTop + listEl.scrollTop
      for (let i = 0; i < draft.length; i += 1) {
        const el = rowRefs.current.get(draft[i].id)
        if (!el) continue
        const mid = el.offsetTop + el.offsetHeight / 2
        if (pointerInList < mid) return i
      }
      return draft.length
    },
    [draft],
  )

  const cancelPointerDrag = useCallback(
    (announceCancel = false) => {
      const active = dragRef.current
      if (!active) return
      dragRef.current = null
      clearDropMarker()
      document.documentElement.classList.remove('is-pe-dragging')
      try {
        if (active.handleEl.hasPointerCapture(active.pointerId)) {
          active.handleEl.releasePointerCapture(active.pointerId)
        }
      } catch {
        // Ignore capture release errors
      }
      setDragVisual(null)
      if (announceCancel) {
        announce(
          fillTpl(ct(lang, 'player.edit.modules.announcedCancel'), {
            name: moduleTitle(active.id),
          }),
        )
      }
    },
    [announce, clearDropMarker, lang, moduleTitle],
  )

  useEffect(() => {
    if (!dragVisual) return
    const onKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        cancelPointerDrag(true)
      }
    }
    const onScroll = () => {
      const active = dragRef.current
      if (!active) return
      const deltaY = active.lastClientY - active.startY + (window.scrollY - active.startScrollY)
      const dropIndex = computeDropIndex(active.lastClientY)
      active.deltaY = deltaY
      active.dropIndex = dropIndex
      updateDropMarker(active.fromIndex, dropIndex)
      setDragVisual({ id: active.id, deltaY, dropIndex })
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll)
    }
  }, [cancelPointerDrag, computeDropIndex, dragVisual, updateDropMarker])

  const onHandlePointerDown = (
    ev: ReactPointerEvent<HTMLButtonElement>,
    id: ProfileModuleId,
    index: number,
  ) => {
    if (ev.button !== 0 || dragRef.current) return
    ev.preventDefault()
    if (grabbedId) {
      setGrabbedId(null)
      preGrabDraftRef.current = null
    }
    const handleEl = ev.currentTarget
    try {
      handleEl.setPointerCapture(ev.pointerId)
    } catch {
      // Proceed if synthetic pointer event cannot capture
    }
    dragRef.current = {
      pointerId: ev.pointerId,
      id,
      fromIndex: index,
      dropIndex: index,
      startY: ev.clientY,
      startScrollY: window.scrollY,
      lastClientY: ev.clientY,
      deltaY: 0,
      handleEl,
    }
    document.documentElement.classList.add('is-pe-dragging')
    setDragVisual({ id, deltaY: 0, dropIndex: null })
  }

  const onHandlePointerMove = (ev: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current
    if (!active || ev.pointerId !== active.pointerId) return
    active.lastClientY = ev.clientY
    const deltaY = ev.clientY - active.startY + (window.scrollY - active.startScrollY)
    const dropIndex = computeDropIndex(ev.clientY)
    active.deltaY = deltaY
    active.dropIndex = dropIndex
    updateDropMarker(active.fromIndex, dropIndex)
    setDragVisual({ id: active.id, deltaY, dropIndex })
  }

  const finishPointerDrag = (ev: ReactPointerEvent<HTMLButtonElement>, commit: boolean) => {
    const active = dragRef.current
    if (!active || ev.pointerId !== active.pointerId) return
    const { fromIndex, dropIndex, id } = active
    const targetIndex = dropIndex > fromIndex ? dropIndex - 1 : dropIndex
    const moved =
      commit && targetIndex !== fromIndex && targetIndex >= 0 && targetIndex < draft.length

    if (moved) {
      snapshotRects()
      pendingFocusRef.current = { id, control: 'handle' }
    }

    dragRef.current = null
    clearDropMarker()
    document.documentElement.classList.remove('is-pe-dragging')
    try {
      if (active.handleEl.hasPointerCapture(active.pointerId)) {
        active.handleEl.releasePointerCapture(active.pointerId)
      }
    } catch {
      // Ignore capture release errors
    }
    setDragVisual(null)

    if (moved) {
      setJustSaved(false)
      setDraft((prev) => moveProfileModule(prev, fromIndex, targetIndex))
      announce(
        fillTpl(ct(lang, 'player.edit.modules.announcedMove'), {
          name: moduleTitle(id),
          pos: targetIndex + 1,
        }),
      )
    }
  }

  const onHandleKeyDown = (
    ev: KeyboardEvent<HTMLButtonElement>,
    id: ProfileModuleId,
    index: number,
  ) => {
    if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault()
      if (grabbedId === id) {
        setGrabbedId(null)
        preGrabDraftRef.current = null
        announce(
          fillTpl(ct(lang, 'player.edit.modules.announcedDrop'), {
            name: moduleTitle(id),
            pos: index + 1,
          }),
        )
      } else {
        preGrabDraftRef.current = [...draft]
        setGrabbedId(id)
        announce(
          fillTpl(ct(lang, 'player.edit.modules.announcedGrab'), {
            name: moduleTitle(id),
            pos: index + 1,
            total: draft.length,
          }),
        )
      }
      return
    }

    if (grabbedId !== id) return

    if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      commitStepMove(index, -1, 'handle')
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      commitStepMove(index, 1, 'handle')
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      const restore = preGrabDraftRef.current
      setGrabbedId(null)
      preGrabDraftRef.current = null
      if (restore) {
        snapshotRects()
        pendingFocusRef.current = { id, control: 'handle' }
        setDraft(restore)
      }
      announce(
        fillTpl(ct(lang, 'player.edit.modules.announcedCancel'), {
          name: moduleTitle(id),
        }),
      )
    }
  }

  const renderModulePreview = (id: ProfileModuleId): ReactNode => {
    if (id !== 'dan' && preview.loadingByModule[id]) {
      return (
        <div className="pe-mod-mini-list" aria-busy="true">
          <div className="skel-block" style={{ inlineSize: '72%', blockSize: 13 }} />
          <div className="skel-block" style={{ inlineSize: '48%', blockSize: 11 }} />
        </div>
      )
    }

    if (id === 'bio') {
      if (!preview.bioHasContent) {
        return <p className="pe-mod-empty">{ct(lang, 'player.edit.modules.empty.bio')}</p>
      }
      return (
        <div className="pe-mod-bio-excerpt">
          <div className="wiki-body" dangerouslySetInnerHTML={{ __html: preview.bioHtml }} />
        </div>
      )
    }

    if (id === 'dan') {
      if (preview.danLoading) {
        return (
          <div className="pe-mod-dan-row" aria-busy="true">
            <div className="skel-block" style={{ inlineSize: 108, blockSize: 52, borderRadius: 9 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="skel-block" style={{ inlineSize: 110, blockSize: 16 }} />
              <div className="skel-block" style={{ inlineSize: 160, blockSize: 12 }} />
            </div>
          </div>
        )
      }
      if (!preview.danAvailable || preview.danSets.length === 0) {
        return <p className="pe-mod-empty">{ct(lang, 'player.edit.modules.empty.dan')}</p>
      }
      return (
        <div className="pe-mod-dan-row">
          <img
            src={danBannerSrcFor(danStats.bestCourse, preview.danSets)}
            alt={t('dan.title')}
            className="pe-mod-dan-banner"
            loading="lazy"
          />
          <div className="pe-mod-dan-meta">
            <div className="pe-mod-dan-headline">
              <strong className="pe-mod-dan-mark">
                {danStats.bestCourse?.label || ct(lang, 'player.edit.modules.danNoPass')}
              </strong>
              {danStats.bestIsGokou && (
                <span className="pe-mod-dan-gokou">✦ {t('dan.gokou')}</span>
              )}
              {danStats.bestAcc !== undefined && (
                <span className="pill-tag num">{danStats.bestAcc.toFixed(2)}%</span>
              )}
            </div>
            <span className="pe-mod-dan-sub num">
              {fillTpl(ct(lang, 'player.edit.modules.danSummary'), {
                passed: danStats.passedCount,
                total: danStats.totalCount,
              })}
            </span>
          </div>
        </div>
      )
    }

    if (id === 'recent') {
      if (preview.recentScores.length === 0) {
        return <p className="pe-mod-empty">{ct(lang, 'player.recent.empty')}</p>
      }
      const rows = preview.recentScores.slice(0, 3)
      return (
        <div>
          <div className="pe-mod-mini-list">
            {rows.map((item, idx) => {
              const song = item.chart?.song
              const title = song?.title || (item.chart_id ? `#${item.chart_id}` : t('player.charts.untitled'))
              const version = item.chart?.display_version || item.chart?.version || ''
              const cover = coverUrl(song?.cover_url || song?.cover)
              const judge = normalizeJudgeLevel(item.judge) ?? normalizeJudgeLevel(item.judge_str)
              const mGrade = resolveMGrade({
                rank: item.rank,
                acc: item.acc,
                best: item.best,
                cool: item.cool,
                good: item.good,
                miss: item.miss,
                fc: item.fc,
              })
              const grade = formatGradePill(judge, mGrade)
              return (
                <div className="pe-mod-mini-row" key={`${item.chart_id ?? 0}-${item.time ?? idx}-${idx}`}>
                  <img
                    src={cover}
                    alt=""
                    className="pe-mod-mini-thumb"
                    width={36}
                    height={36}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="pe-mod-mini-info">
                    <span className="pe-mod-mini-title">{title}</span>
                    <span className="pe-mod-mini-sub">
                      {formatChartModeLabel({ mode: item.mode, version })}
                      {version ? ` · ${version}` : ''}
                    </span>
                  </div>
                  <div className="pe-mod-mini-stat num">
                    {grade !== '-' && <span className="pill-tag">{grade}</span>}
                    {item.acc !== undefined && <span>{item.acc.toFixed(2)}%</span>}
                  </div>
                </div>
              )
            })}
          </div>
          {preview.recentScores.length > 3 && (
            <p className="pe-mod-more-note num">
              {fillTpl(ct(lang, 'player.edit.modules.moreItems'), {
                n: preview.recentScores.length - 3,
              })}
            </p>
          )}
        </div>
      )
    }

    if (id === 'activity') {
      if (preview.activities.length === 0) {
        return <p className="pe-mod-empty">{t('player.activity.empty')}</p>
      }
      const rows = preview.activities.slice(0, 3)
      return (
        <div>
          <ul className="pe-mod-act-list">
            {rows.map((item, idx) => {
              const text =
                localizePlayerActivity(lang, item.msg || item.text) ||
                t('player.activity.unknown')
              const dateText = item.time
                ? new Date(item.time * 1000).toLocaleDateString(lang)
                : ''
              return (
                <li className="pe-mod-act-row" key={`${item.time ?? 0}-${idx}`}>
                  <span className="pe-mod-act-dot" aria-hidden="true" />
                  <span className="pe-mod-act-text">{text}</span>
                  {dateText && <span className="pe-mod-act-date num">{dateText}</span>}
                </li>
              )
            })}
          </ul>
          {preview.activities.length > 3 && (
            <p className="pe-mod-more-note num">
              {fillTpl(ct(lang, 'player.edit.modules.moreItems'), {
                n: preview.activities.length - 3,
              })}
            </p>
          )}
        </div>
      )
    }

    if (id === 'badges') {
      if (preview.labels.length === 0) {
        return <p className="pe-mod-empty">{ct(lang, 'player.edit.modules.empty.badges')}</p>
      }
      return (
        <div className="pe-mod-badge-strip">
          {preview.labels.slice(0, 5).map((item, idx) => (
            <img
              key={`${item.item}-${idx}`}
              src={playerLabelUrl(item.item)}
              alt={`${ct(lang, 'player.badges.title')} #${item.item}`}
              className="pe-mod-badge-img"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          ))}
          {preview.labels.length > 5 && (
            <span className="pill-tag num">+{preview.labels.length - 5}</span>
          )}
        </div>
      )
    }

    if (id === 'achievements') {
      if (preview.achievements.length === 0) {
        return <p className="pe-mod-empty">{ct(lang, 'player.achieve.empty')}</p>
      }
      const rows = preview.achievements.slice(0, 6)
      const total = preview.achievements.length
      return (
        <div>
          <div className="pe-mod-ach-grid">
            {rows.map((item) => {
              const loc = localizeAchievement(lang, item)
              return (
                <div className="pe-mod-ach-chip" key={`${item.id}-${item.name}`}>
                  <img
                    src={achieveCoverUrl(item.cover)}
                    alt=""
                    width={32}
                    height={32}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <span className="pe-mod-ach-name" title={loc.name}>
                    {loc.name}
                  </span>
                </div>
              )
            })}
          </div>
          {total > rows.length && (
            <p className="pe-mod-more-note num">
              {fillTpl(ct(lang, 'player.edit.modules.moreItems'), { n: total - rows.length })}
            </p>
          )}
        </div>
      )
    }

    if (id === 'charts') {
      if (preview.charts.length === 0) {
        return <p className="pe-mod-empty">{ct(lang, 'player.edit.modules.empty.charts')}</p>
      }
      const rows = preview.charts.slice(0, 3)
      const total = Math.max(
        preview.charts.length,
        preview.stableCharts + preview.unstableCharts,
      )
      return (
        <div>
          <div className="pe-mod-mini-list">
            {rows.map((c) => {
              const badge = chartTypeBadge(c.type)
              const ver = (c.display_version || c.version || '').trim()
              return (
                <div className="pe-mod-mini-row" key={c.cid}>
                  <img
                    src={coverUrl(c.cover)}
                    alt=""
                    className="pe-mod-mini-thumb"
                    width={36}
                    height={36}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="pe-mod-mini-info">
                    <span className="pe-mod-mini-title">
                      {c.title || t('player.charts.untitled')}
                    </span>
                    <span className="pe-mod-mini-sub">
                      {formatChartModeLabel({ mode: c.mode, version: ver })}
                      {ver ? ` · ${ver}` : ''}
                    </span>
                  </div>
                  {badge && <span className={badge.className}>{badge.label}</span>}
                </div>
              )
            })}
          </div>
          {total > rows.length && (
            <p className="pe-mod-more-note num">
              {fillTpl(ct(lang, 'player.edit.modules.moreItems'), { n: total - rows.length })}
            </p>
          )}
        </div>
      )
    }

    return null
  }

  const isDirty = useMemo(
    () => !areProfileLayoutsEqual(draft, savedModules),
    [draft, savedModules],
  )
  const isDefault = useMemo(() => isDefaultProfileLayout(draft), [draft])

  const handleSaveClick = async () => {
    if (saving) return
    const ok = await onSave(draft)
    if (ok !== false) setJustSaved(true)
  }

  const handleCancelClick = () => {
    snapshotRects()
    setDraft([...savedModules])
    setJustSaved(false)
    setGrabbedId(null)
    preGrabDraftRef.current = null
  }

  const handleResetClick = async () => {
    if (saving) return
    const ok = await onReset()
    if (ok === false) return
    snapshotRects()
    const def = createDefaultProfileLayout().modules
    setDraft(def)
    setJustSaved(true)
    setGrabbedId(null)
    preGrabDraftRef.current = null
    announce(ct(lang, 'player.edit.modules.resetDone'))
  }

  return (
    <div className="pe-pane-stack">
      <header className="pe-pane-head">
        <div className="pe-pane-head-row">
          <div>
            <h2>{ct(lang, 'player.edit.modules.title')}</h2>
            <p className="pe-pane-sub">{ct(lang, 'player.edit.modules.sub')}</p>
          </div>
          {uid && uid > 1 && (
            <Link href={`/player/${uid}`} className="btn-white btn-sm">
              {ct(lang, 'player.edit.modules.previewLink')} →
            </Link>
          )}
        </div>
      </header>

      {/* Screen reader polite status announcement for keyboard/button/drag reorders */}
      <p className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </p>

      {/* Reorderable WYSIWYG module cards */}
      <ol ref={listRef} className="pe-module-list">
        {draft.map((mod, index) => {
          const title = moduleTitle(mod.id)
          const countText = moduleCountText(mod.id)
          const isFirst = index === 0
          const isLast = index === draft.length - 1
          const isGrabbed = grabbedId === mod.id
          const isDragging = dragVisual?.id === mod.id

          return (
            <li
              key={mod.id}
              ref={(el) => {
                if (el) rowRefs.current.set(mod.id, el)
                else rowRefs.current.delete(mod.id)
              }}
              className={[
                'pe-module-card',
                !mod.visible ? 'is-hidden' : '',
                isGrabbed ? 'is-grabbed' : '',
                isDragging ? 'is-dragging' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={
                isDragging && dragVisual
                  ? { translate: `0 ${dragVisual.deltaY}px` }
                  : undefined
              }
            >
              <div className="pe-module-main">
                <div className="pe-module-head">
                  <div className="pe-module-head-left">
                    <span className="pe-module-index mono num">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="pe-module-icon" aria-hidden="true">
                      <ModuleIcon id={mod.id} />
                    </span>
                    <div className="pe-module-title-block">
                      <div className="pe-module-title-row">
                        <strong className="pe-module-title">{title}</strong>
                        {countText && (
                          <span className="pe-module-count num">({countText})</span>
                        )}
                        {!mod.visible && (
                          <span className="pill-tag">
                            {ct(lang, 'player.edit.modules.hiddenBadge')}
                          </span>
                        )}
                      </div>
                      <span className="pe-module-kbd-hint" aria-hidden="true">
                        {isGrabbed
                          ? ct(lang, 'player.edit.modules.kbdGrabbed')
                          : ct(lang, 'player.edit.modules.kbdIdle')}
                      </span>
                    </div>
                  </div>

                  <div className="pe-module-head-right">
                    {mod.id === 'bio' && onOpenBioTab && (
                      <button
                        type="button"
                        className="pe-module-quick-link"
                        onClick={onOpenBioTab}
                      >
                        {ct(lang, 'player.edit.modules.editBioLink')}
                      </button>
                    )}
                    <label
                      className="pe-module-vis-toggle"
                      title={
                        mod.visible
                          ? ct(lang, 'player.edit.modules.hideTip')
                          : ct(lang, 'player.edit.modules.showTip')
                      }
                    >
                      <span className="sr-only">
                        {fillTpl(ct(lang, 'player.edit.modules.toggleAria'), { name: title })}
                      </span>
                      <input
                        type="checkbox"
                        className="dan-switch"
                        role="switch"
                        {...({ switch: '' } as Record<string, string>)}
                        checked={mod.visible}
                        onChange={() => {
                          setJustSaved(false)
                          setDraft((prev) => toggleProfileModuleVisible(prev, mod.id))
                        }}
                      />
                    </label>
                  </div>
                </div>

                {mod.visible ? (
                  <div className="pe-mod-preview">{renderModulePreview(mod.id)}</div>
                ) : (
                  <p className="pe-module-hidden-note">
                    {ct(lang, 'player.edit.modules.hiddenNote')}
                  </p>
                )}
              </div>

              {/* Steam-style right-edge vertical ▲ / ≡ / ▼ sort control strip */}
              <div
                className="pe-sort-rail"
                role="group"
                aria-label={fillTpl(ct(lang, 'player.edit.modules.sortGroupAria'), {
                  name: title,
                })}
              >
                <button
                  ref={(el) => {
                    if (el) upBtnRefs.current.set(mod.id, el)
                    else upBtnRefs.current.delete(mod.id)
                  }}
                  type="button"
                  className="pe-sort-btn"
                  disabled={isFirst}
                  title={ct(lang, 'player.edit.modules.moveUp')}
                  aria-label={fillTpl(ct(lang, 'player.edit.modules.moveUpAria'), {
                    name: title,
                  })}
                  onClick={() => commitStepMove(index, -1, 'up')}
                >
                  <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden="true">
                    <path
                      d="M2.5 7.5 6 4l3.5 3.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                <button
                  ref={(el) => {
                    if (el) handleBtnRefs.current.set(mod.id, el)
                    else handleBtnRefs.current.delete(mod.id)
                  }}
                  type="button"
                  className={`pe-drag-handle${isGrabbed ? ' is-grabbed' : ''}`}
                  aria-pressed={isGrabbed}
                  title={ct(lang, 'player.edit.modules.dragTip')}
                  aria-label={fillTpl(ct(lang, 'player.edit.modules.dragAria'), {
                    name: title,
                    pos: index + 1,
                    total: draft.length,
                  })}
                  onPointerDown={(ev) => onHandlePointerDown(ev, mod.id, index)}
                  onPointerMove={onHandlePointerMove}
                  onPointerUp={(ev) => finishPointerDrag(ev, true)}
                  onPointerCancel={(ev) => finishPointerDrag(ev, false)}
                  onLostPointerCapture={() => {
                    if (dragRef.current?.id === mod.id) cancelPointerDrag(false)
                  }}
                  onKeyDown={(ev) => onHandleKeyDown(ev, mod.id, index)}
                  onBlur={() => {
                    if (ignoreBlurRef.current) return
                    if (grabbedId === mod.id) {
                      setGrabbedId(null)
                      preGrabDraftRef.current = null
                    }
                  }}
                >
                  <svg viewBox="0 0 14 14" width="13" height="13" fill="none" aria-hidden="true">
                    <path
                      d="M3 4.5h8M3 7h8M3 9.5h8"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>

                <button
                  ref={(el) => {
                    if (el) downBtnRefs.current.set(mod.id, el)
                    else downBtnRefs.current.delete(mod.id)
                  }}
                  type="button"
                  className="pe-sort-btn"
                  disabled={isLast}
                  title={ct(lang, 'player.edit.modules.moveDown')}
                  aria-label={fillTpl(ct(lang, 'player.edit.modules.moveDownAria'), {
                    name: title,
                  })}
                  onClick={() => commitStepMove(index, 1, 'down')}
                >
                  <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden="true">
                    <path
                      d="M2.5 4.5 6 8l3.5-3.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </li>
          )
        })}
      </ol>

      {/* Inline Save / Cancel / Reset Bar */}
      <div className="player-edit-footer">
        <div className="player-edit-status">
          {saveError ? (
            <span className="player-edit-status-msg is-error" role="alert">
              <span className="player-edit-feedback-dot" aria-hidden="true" />
              <span>{saveError}</span>
            </span>
          ) : isDirty ? (
            <span className="player-edit-status-msg">
              <span className="player-edit-dot is-accent" aria-hidden="true" />
              <span>{ct(lang, 'player.edit.modules.unsaved')}</span>
            </span>
          ) : justSaved ? (
            <span className="player-edit-status-msg is-success" role="status">
              <span className="player-edit-feedback-dot" aria-hidden="true" />
              <span>{ct(lang, 'player.edit.modules.saved')}</span>
            </span>
          ) : null}
        </div>

        <div className="pe-footer-actions">
          {!isDefault && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={saving}
              onClick={() => void handleResetClick()}
            >
              {ct(lang, 'player.edit.modules.reset')}
            </button>
          )}
          {isDirty && (
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={saving}
              onClick={handleCancelClick}
            >
              {ct(lang, 'common.cancel')}
            </button>
          )}
          <button
            type="button"
            className="btn-ink"
            disabled={!isDirty || saving}
            onClick={() => void handleSaveClick()}
          >
            {saving && <span className="loading-spinner" aria-hidden="true" />}
            {ct(lang, 'player.edit.modules.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProfileModuleManager
