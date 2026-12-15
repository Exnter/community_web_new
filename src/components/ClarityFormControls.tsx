import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useI18n, type Locale } from '../i18n'
import { ct } from '../utils/clarityText'
import { MAX_AVATAR_COVER_BYTES, validateUploadImage } from '../utils/security'
import OverlayScrollbar from './OverlayScrollbar'

const COMPACT_FORM_POP_QUERY = '(max-width: 640px)'

function useCompactFormViewport(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_FORM_POP_QUERY).matches
      : false
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(COMPACT_FORM_POP_QUERY)
    const sync = () => setCompact(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  return compact
}

const swallowTouchGhostClick = (x: number, y: number) => {
  if (typeof window === 'undefined') return
  const onGhostClick = (ev: MouseEvent) => {
    if (Math.hypot(ev.clientX - x, ev.clientY - y) <= 32) {
      ev.preventDefault()
      ev.stopPropagation()
      ev.stopImmediatePropagation()
    }
    cleanup()
  }
  const timer = window.setTimeout(cleanup, 360)
  function cleanup() {
    window.clearTimeout(timer)
    window.removeEventListener('click', onGhostClick, true)
  }
  window.addEventListener('click', onGhostClick, true)
}

/* ==========================================================================
   ClaritySegmented — Monochrome Pill Track with Gliding Elevated Surface
   ========================================================================== */
export type SegmentedOption = {
  value: string
  label: string
  disabled?: boolean
}

type ClaritySegmentedProps = {
  options: SegmentedOption[]
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
  disabled?: boolean
}

export function ClaritySegmented({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
}: ClaritySegmentedProps) {
  const activeIdx = Math.max(
    0,
    options.findIndex((opt) => opt.value === value)
  )

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled || options.length === 0) return
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (step === 0) return
    e.preventDefault()
    for (let offset = 1; offset <= options.length; offset++) {
      const idx = (activeIdx + step * offset + options.length) % options.length
      if (!options[idx].disabled) {
        onChange(options[idx].value)
        break
      }
    }
  }

  return (
    <div
      className={`clarity-segmented${disabled ? ' is-disabled' : ''}`}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      style={
        {
          '--seg-count': options.length,
          '--seg-idx': activeIdx,
        } as CSSProperties
      }
    >
      <span className="clarity-segmented-thumb" aria-hidden="true" />
      {options.map((opt) => {
        const active = opt.value === value
        const optDisabled = disabled || Boolean(opt.disabled)
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={optDisabled}
            className={`clarity-segmented-btn${active ? ' is-active' : ''}`}
            onClick={() => {
              if (!optDisabled) onChange(opt.value)
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

/* ==========================================================================
   ClaritySelect — Frosted Searchable Dropdown with OverlayScrollbar
   ========================================================================== */
export type SelectOption = {
  value: string
  label: string
  keywords?: string
}

type ClaritySelectProps = {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  searchable?: boolean
  ariaLabel?: string
  disabled?: boolean
}

export function ClaritySelect({
  options,
  value,
  onChange,
  placeholder = '',
  searchPlaceholder = '',
  emptyText,
  searchable = true,
  ariaLabel,
  disabled = false,
}: ClaritySelectProps) {
  const { lang } = useI18n()
  const isCompact = useCompactFormViewport()
  const resolvedEmptyText = emptyText ?? ct(lang, 'common.noMatches')
  const [open, setOpen] = useState(false)
  const [openAbove, setOpenAbove] = useState(false)
  const [query, setQuery] = useState('')

  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selected = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => {
      if (opt.label.toLowerCase().includes(q)) return true
      if (opt.keywords && opt.keywords.toLowerCase().includes(q)) return true
      return false
    })
  }, [options, query])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    if (searchable) {
      const isTouch =
        window.innerWidth <= 768 ||
        window.matchMedia('(hover: none) and (pointer: coarse)').matches
      if (isTouch) return
      const id = window.requestAnimationFrame(() => searchRef.current?.focus())
      return () => window.cancelAnimationFrame(id)
    }
  }, [open, searchable])

  useEffect(() => {
    if (!open || query) return
    const id = window.requestAnimationFrame(() => {
      const list = listRef.current
      if (!list) return
      const activeEl = list.querySelector<HTMLElement>('[aria-selected="true"]')
      if (activeEl) {
        const targetTop = activeEl.offsetTop - list.clientHeight / 2 + activeEl.offsetHeight / 2
        list.scrollTop = Math.max(0, targetTop)
      }
    })
    return () => window.cancelAnimationFrame(id)
  }, [open, query])

  const toggleOpen = () => {
    if (disabled) return
    setOpen((prev) => {
      const next = !prev
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect()
        const spaceBelow = window.innerHeight - rect.bottom
        setOpenAbove(spaceBelow < 320 && rect.top > 320)
      }
      return next
    })
  }

  return (
    <div ref={wrapRef} className="clarity-picker-wrap">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`clarity-field-control clarity-picker-trigger${open ? ' is-open' : ''}`}
        onClick={toggleOpen}
      >
        <span className={`clarity-picker-value${selected ? '' : ' is-placeholder'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <svg
          className={`clarity-picker-chevron${open ? ' is-open' : ''}`}
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 6.25 8 10.25 12 6.25"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <>
          {isCompact && (
            <div
              className="clarity-pop-backdrop is-portal"
              aria-hidden="true"
              onPointerDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (e.pointerType === 'touch') {
                  swallowTouchGhostClick(e.clientX, e.clientY)
                }
                setOpen(false)
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
              }}
            />
          )}
          <div
            className={`clarity-picker-pop${openAbove ? ' is-above' : ''}`}
            role="dialog"
            aria-label={ariaLabel}
          >
          {searchable && (
            <div className="clarity-picker-search">
              <svg
                className="clarity-picker-search-ico"
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.5" />
                <path
                  d="m10.8 10.8 2.9 2.9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              <input
                ref={searchRef}
                type="text"
                value={query}
                placeholder={searchPlaceholder}
                className="clarity-picker-search-input"
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="clarity-picker-search-clear"
                  aria-label={ct(lang, 'common.clearSearch')}
                  onClick={() => {
                    setQuery('')
                    searchRef.current?.focus()
                  }}
                >
                  <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
                    <path
                      d="M3.5 3.5 10.5 10.5M10.5 3.5 3.5 10.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              )}
            </div>
          )}

          <div className="clarity-picker-list-wrap">
            <div ref={listRef} className="clarity-picker-list" role="listbox">
              {filtered.length === 0 ? (
                <div className="clarity-picker-empty">{resolvedEmptyText}</div>
              ) : (
                filtered.map((opt) => {
                  const isSel = opt.value === value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      className={`clarity-picker-option${isSel ? ' is-selected' : ''}`}
                      onClick={() => {
                        onChange(opt.value)
                        setOpen(false)
                        triggerRef.current?.focus()
                      }}
                    >
                      <span className="clarity-picker-option-label">{opt.label}</span>
                      {isSel && (
                        <svg
                          className="clarity-picker-check"
                          viewBox="0 0 16 16"
                          width="14"
                          height="14"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M3.5 8.4 6.6 11.4 12.6 4.8"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                  )
                })
              )}
            </div>
            <OverlayScrollbar targetRef={listRef} />
          </div>
        </div>
        </>
      )}
    </div>
  )
}

/* ==========================================================================
   ClarityDatePicker — Frosted Monochrome Calendar + Quick Year/Month Grids
   ========================================================================== */
const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

const parseYmd = (val: string): { year: number; month: number; day: number } | null => {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(val.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  const day = Number(m[3])
  if (month < 0 || month > 11 || day < 1 || day > 31) return null
  const probe = new Date(year, month, day)
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month ||
    probe.getDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

const toYmd = (year: number, month: number, day: number): string =>
  `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`

type ClarityDatePickerProps = {
  value: string
  onChange: (value: string) => void
  lang: Locale
  placeholder: string
  clearLabel: string
  todayLabel: string
  selectYearLabel: string
  selectMonthLabel: string
  weekdays: string[]
  ariaLabel?: string
  disabled?: boolean
  /** Allow selecting dates after today (e.g. event schedules) */
  allowFuture?: boolean
  minYear?: number
  maxYear?: number
}

export function ClarityDatePicker({
  value,
  onChange,
  lang,
  placeholder,
  clearLabel,
  todayLabel,
  selectYearLabel,
  selectMonthLabel,
  weekdays,
  ariaLabel,
  disabled = false,
  allowFuture = false,
  minYear,
  maxYear,
}: ClarityDatePickerProps) {
  const today = useMemo(() => {
    const d = new Date()
    return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() }
  }, [])

  const resolvedMinYear = minYear ?? (allowFuture ? 2013 : 1940)
  const resolvedMaxYear = maxYear ?? (allowFuture ? today.year + 5 : today.year)

  const parsed = useMemo(() => parseYmd(value), [value])
  const isCompact = useCompactFormViewport()

  const [open, setOpen] = useState(false)
  const [openAbove, setOpenAbove] = useState(false)
  const [panelMode, setPanelMode] = useState<'day' | 'year' | 'month'>('day')
  const [viewYear, setViewYear] = useState<number>(() => parsed?.year ?? today.year)
  const [viewMonth, setViewMonth] = useState<number>(() => parsed?.month ?? today.month)

  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const yearListRef = useRef<HTMLDivElement>(null)

  const years = useMemo(() => {
    const arr: number[] = []
    for (let y = resolvedMaxYear; y >= resolvedMinYear; y -= 1) arr.push(y)
    return arr
  }, [resolvedMaxYear, resolvedMinYear])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open || panelMode !== 'year') return
    const id = window.requestAnimationFrame(() => {
      const container = yearListRef.current
      if (!container) return
      const activeEl = container.querySelector<HTMLElement>('.is-active')
      if (activeEl) {
        const targetTop =
          activeEl.offsetTop - container.clientHeight / 2 + activeEl.offsetHeight / 2
        container.scrollTop = Math.max(0, targetTop)
      }
    })
    return () => window.cancelAnimationFrame(id)
  }, [open, panelMode])

  const isDisallowedDate = (y: number, m: number, d: number) => {
    if (allowFuture) return y > resolvedMaxYear || y < resolvedMinYear
    if (y > today.year) return true
    if (y < today.year) return false
    if (m > today.month) return true
    if (m < today.month) return false
    return d > today.day
  }

  const calendarCells = useMemo(() => {
    const firstWeekday = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const prevMonthDate = new Date(viewYear, viewMonth, 0)
    const prevYear = prevMonthDate.getFullYear()
    const prevMonth = prevMonthDate.getMonth()
    const daysInPrev = prevMonthDate.getDate()

    const nextMonthDate = new Date(viewYear, viewMonth + 1, 1)
    const nextYear = nextMonthDate.getFullYear()
    const nextMonth = nextMonthDate.getMonth()

    const cells: Array<{
      year: number
      month: number
      day: number
      outside: boolean
      key: string
    }> = []

    for (let i = firstWeekday - 1; i >= 0; i -= 1) {
      const d = daysInPrev - i
      cells.push({
        year: prevYear,
        month: prevMonth,
        day: d,
        outside: true,
        key: `p-${prevYear}-${prevMonth}-${d}`,
      })
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({
        year: viewYear,
        month: viewMonth,
        day: d,
        outside: false,
        key: `c-${viewYear}-${viewMonth}-${d}`,
      })
    }

    const totalCells = cells.length <= 35 ? 35 : 42
    for (let d = 1; cells.length < totalCells; d += 1) {
      cells.push({
        year: nextYear,
        month: nextMonth,
        day: d,
        outside: true,
        key: `n-${nextYear}-${nextMonth}-${d}`,
      })
    }
    return cells
  }, [viewYear, viewMonth])

  const toggleOpen = () => {
    if (disabled) return
    setOpen((prev) => {
      const next = !prev
      if (next) {
        setPanelMode('day')
        setViewYear(parsed?.year ?? today.year)
        setViewMonth(parsed?.month ?? today.month)
        if (triggerRef.current) {
          const rect = triggerRef.current.getBoundingClientRect()
          const spaceBelow = window.innerHeight - rect.bottom
          setOpenAbove(spaceBelow < 350 && rect.top > 350)
        }
      }
      return next
    })
  }

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1)
    if (
      !allowFuture &&
      (next.getFullYear() > today.year ||
        (next.getFullYear() === today.year && next.getMonth() > today.month))
    ) {
      return
    }
    if (next.getFullYear() > resolvedMaxYear || next.getFullYear() < resolvedMinYear) return
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth())
  }

  const canGoNext = allowFuture
    ? viewYear < resolvedMaxYear || (viewYear === resolvedMaxYear && viewMonth < 11)
    : viewYear < today.year || (viewYear === today.year && viewMonth < today.month)
  const canGoPrev = viewYear > resolvedMinYear || viewMonth > 0

  const formattedValue = parsed
    ? `${parsed.year} / ${String(parsed.month + 1).padStart(2, '0')} / ${String(parsed.day).padStart(2, '0')}`
    : ''

  const formatMonthLabel = (m: number) =>
    lang === 'en' ? MONTHS_EN[m] : `${m + 1} 月`

  const formatYearLabel = (y: number) =>
    lang === 'en' ? String(y) : `${y} 年`

  return (
    <div ref={wrapRef} className="clarity-picker-wrap">
      <div
        className={`clarity-field-control clarity-date-field${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
      >
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="clarity-date-trigger"
          onClick={toggleOpen}
        >
          <svg
            className="clarity-date-ico"
            viewBox="0 0 16 16"
            width="15"
            height="15"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2.2"
              y="3.2"
              width="11.6"
              height="10.6"
              rx="2.6"
              stroke="currentColor"
              strokeWidth="1.45"
            />
            <path
              d="M5.2 1.8v2.4M10.8 1.8v2.4M2.4 6.6h11.2"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
          </svg>
          <span className={`clarity-picker-value num${formattedValue ? '' : ' is-placeholder'}`}>
            {formattedValue || placeholder}
          </span>
        </button>

        {formattedValue && !disabled && (
          <button
            type="button"
            className="clarity-date-clear"
            aria-label={clearLabel}
            title={clearLabel}
            onClick={() => onChange('')}
          >
            <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
              <path
                d="M3.5 3.5 10.5 10.5M10.5 3.5 3.5 10.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}
      </div>

      {open && (
        <>
          {isCompact && (
            <div
              className="clarity-pop-backdrop is-portal"
              aria-hidden="true"
              onPointerDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (e.pointerType === 'touch') {
                  swallowTouchGhostClick(e.clientX, e.clientY)
                }
                setOpen(false)
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
              }}
            />
          )}
          <div
            className={`clarity-picker-pop clarity-date-pop${openAbove ? ' is-above' : ''}`}
            role="dialog"
            aria-label={ariaLabel}
          >
          <div className="clarity-cal-head">
            <button
              type="button"
              className="clarity-cal-nav"
              disabled={!canGoPrev || panelMode !== 'day'}
              aria-label={ct(lang, 'common.prevMonth')}
              onClick={() => stepMonth(-1)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                <path
                  d="M9.75 4 5.75 8 9.75 12"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <div className="clarity-cal-ym">
              <button
                type="button"
                className={`clarity-cal-ym-btn num${panelMode === 'year' ? ' is-active' : ''}`}
                aria-label={selectYearLabel}
                onClick={() => setPanelMode((m) => (m === 'year' ? 'day' : 'year'))}
              >
                {formatYearLabel(viewYear)}
              </button>
              <button
                type="button"
                className={`clarity-cal-ym-btn num${panelMode === 'month' ? ' is-active' : ''}`}
                aria-label={selectMonthLabel}
                onClick={() => setPanelMode((m) => (m === 'month' ? 'day' : 'month'))}
              >
                {formatMonthLabel(viewMonth)}
              </button>
            </div>

            <button
              type="button"
              className="clarity-cal-nav"
              disabled={!canGoNext || panelMode !== 'day'}
              aria-label={ct(lang, 'common.nextMonth')}
              onClick={() => stepMonth(1)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                <path
                  d="M6.25 4 10.25 8 6.25 12"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          {panelMode === 'year' ? (
            <div className="clarity-picker-list-wrap">
              <div ref={yearListRef} className="clarity-cal-year-grid">
                {years.map((y) => (
                  <button
                    key={y}
                    type="button"
                    className={`clarity-cal-ym-cell num${y === viewYear ? ' is-active' : ''}`}
                    onClick={() => {
                      setViewYear(y)
                      if (!allowFuture && y === today.year && viewMonth > today.month) {
                        setViewMonth(today.month)
                      }
                      setPanelMode('day')
                    }}
                  >
                    {y}
                  </button>
                ))}
              </div>
              <OverlayScrollbar targetRef={yearListRef} />
            </div>
          ) : panelMode === 'month' ? (
            <div className="clarity-cal-month-grid">
              {Array.from({ length: 12 }, (_, m) => {
                const disabledMonth = !allowFuture && viewYear === today.year && m > today.month
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={disabledMonth}
                    className={`clarity-cal-ym-cell num${m === viewMonth ? ' is-active' : ''}`}
                    onClick={() => {
                      setViewMonth(m)
                      setPanelMode('day')
                    }}
                  >
                    {formatMonthLabel(m)}
                  </button>
                )
              })}
            </div>
          ) : (
            <>
              <div className="clarity-cal-weekdays">
                {weekdays.slice(0, 7).map((w, idx) => (
                  <span key={`${w}-${idx}`}>{w}</span>
                ))}
              </div>

              <div className="clarity-cal-days">
                {calendarCells.map((cell) => {
                  const isSel =
                    parsed !== null &&
                    parsed.year === cell.year &&
                    parsed.month === cell.month &&
                    parsed.day === cell.day
                  const isToday =
                    cell.year === today.year &&
                    cell.month === today.month &&
                    cell.day === today.day
                  const isDisallowed = isDisallowedDate(cell.year, cell.month, cell.day)

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      disabled={isDisallowed}
                      className={`clarity-cal-day num${cell.outside ? ' is-outside' : ''}${isSel ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                      onClick={() => {
                        onChange(toYmd(cell.year, cell.month, cell.day))
                        setOpen(false)
                        triggerRef.current?.focus()
                      }}
                    >
                      {cell.day}
                    </button>
                  )
                })}
              </div>
            </>
          )}

          <div className="clarity-cal-foot">
            <button
              type="button"
              className="btn-ghost clarity-cal-foot-btn"
              disabled={!formattedValue}
              onClick={() => {
                onChange('')
                setOpen(false)
                triggerRef.current?.focus()
              }}
            >
              {clearLabel}
            </button>
            <button
              type="button"
              className="btn-ghost clarity-cal-foot-btn"
              onClick={() => {
                onChange(toYmd(today.year, today.month, today.day))
                setViewYear(today.year)
                setViewMonth(today.month)
                setPanelMode('day')
                setOpen(false)
                triggerRef.current?.focus()
              }}
            >
              {todayLabel}
            </button>
          </div>
        </div>
        </>
      )}
    </div>
  )
}

/* ==========================================================================
   ClarityCoverUploader — Drag-and-Drop Live Preview Cover Stage (No Native File UI)
   ========================================================================== */
type ClarityCoverUploaderProps = {
  title: string
  currentSrc: string
  alt: string
  file: File | null
  onFileChange: (file: File | null) => void
  onUpload: () => void
  uploading: boolean
  disabled?: boolean
  uploadLabel: string
  uploadingLabel: string
  hint?: string
  error?: string
  success?: string
  onInvalidFile?: (message: string) => void
}

export function ClarityCoverUploader({
  title,
  currentSrc,
  alt,
  file,
  onFileChange,
  onUpload,
  uploading,
  disabled = false,
  uploadLabel,
  uploadingLabel,
  hint,
  error,
  success,
  onInvalidFile,
}: ClarityCoverUploaderProps) {
  const { lang } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    if (!file) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const stageFile = (nextFile: File | null) => {
    if (!nextFile) {
      onFileChange(null)
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    const check = validateUploadImage(nextFile, MAX_AVATAR_COVER_BYTES)
    if (check !== 'ok') {
      if (inputRef.current) inputRef.current.value = ''
      const msg =
        check === 'size'
          ? ct(lang, 'security.imageTooLarge').replace(
              '{{mb}}',
              String(Math.round(MAX_AVATAR_COVER_BYTES / (1024 * 1024)))
            )
          : ct(lang, 'player.edit.image.invalidType')
      onInvalidFile?.(msg)
      return
    }
    onFileChange(nextFile)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    if (disabled || uploading) return
    const dropped = e.dataTransfer.files?.[0]
    if (dropped) stageFile(dropped)
  }

  return (
    <div className="surface-sheet form-stack">
      <div className="clarity-cover-head">
        <h2>{title}</h2>
        {file && (
          <span className="pill-tag">
            <span className="player-edit-dot is-accent" aria-hidden="true" />
            {ct(lang, 'cover.previewTag')}
          </span>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        tabIndex={-1}
        disabled={disabled || uploading}
        onChange={(e) => stageFile(e.target.files?.[0] ?? null)}
      />

      <div
        className={`clarity-cover-stage${dragOver ? ' is-dragover' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => {
          if (!disabled && !uploading) inputRef.current?.click()
        }}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled && !uploading) setDragOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOver(false)
          }
        }}
        onDrop={handleDrop}
      >
        <img src={previewUrl || currentSrc} alt={alt} referrerPolicy="no-referrer" />
        <div
          className="clarity-cover-bar"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="player-edit-glass-btn clarity-cover-pick-btn"
            aria-label={file ? ct(lang, 'cover.change') : ct(lang, 'cover.choose')}
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            {file ? ct(lang, 'cover.change') : ct(lang, 'cover.choose')}
          </button>
        </div>
      </div>

      <p className="form-hint">
        {file ? file.name : (hint ?? ct(lang, 'cover.dropHint'))}
      </p>

      {error && (
        <div className="player-edit-feedback is-error" role="alert" style={{ marginBlockEnd: 0 }}>
          <span className="player-edit-feedback-dot" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {!error && success && (
        <div className="player-edit-feedback is-success" role="status" style={{ marginBlockEnd: 0 }}>
          <span className="player-edit-feedback-dot" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <div className="form-actions clarity-cover-actions">
        {file && (
          <button
            type="button"
            className="btn-white btn-sm clarity-cover-clear-btn"
            aria-label={ct(lang, 'common.cancel')}
            disabled={uploading}
            onClick={() => stageFile(null)}
          >
            {ct(lang, 'common.cancel')}
          </button>
        )}
        <button
          type="button"
          className="btn-ink btn-sm clarity-cover-upload-btn"
          aria-label={uploading ? uploadingLabel : uploadLabel}
          disabled={disabled || uploading || !file}
          onClick={onUpload}
        >
          {uploading && <span className="loading-spinner" aria-hidden="true" />}
          {uploading ? uploadingLabel : uploadLabel}
        </button>
      </div>
    </div>
  )
}
