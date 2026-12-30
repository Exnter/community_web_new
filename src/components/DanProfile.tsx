import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Link } from '../context/RouterContext'
import { useTheme } from '../context/ThemeContext'
import { useI18n } from '../i18n'
import {
  type DanPlay,
  type DanRating,
  type DanRecord,
  type DanSet,
} from '../network/api'
import { modeLabel } from '../utils/formatters'
import { courseMatches, courseView, danDisplay } from './danDisplay'
import ExpandableRegion, { ExpandChevron } from './ExpandableRegion'
import { isNoneModToken, ModIcons, resolveModKey } from './ModIcons'
import '../styles/dan.css'

type Course = DanSet['courses'][number]
type Track = 'standard' | 'gokou'
type RecordViewMode = 'primary' | 'best'

const BASE_URL = import.meta.env.BASE_URL ?? '/'
const ALLOWED_MODS = ['Const', 'Flip', 'Dash', 'Rush', 'Random', 'Death']
const HOVER_OPEN_DELAY_MS = 95
const HOVER_CLOSE_DELAY_MS = 85

const MARK_RE = /^(REG-(0[0-9]|10)|EX-(0[1-9]|FINAL))$/

function formatPct(val: unknown): string {
  return typeof val === 'number' && Number.isFinite(val) ? `${val.toFixed(2)}%` : '—'
}

function hasValidStats(stats: unknown): stats is [number, number, number, number, number, number] {
  return (
    Array.isArray(stats) &&
    stats.length >= 6 &&
    stats.slice(0, 6).every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

function isDanDebugEnabled(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location.search).get('danDebug') === '1'
  } catch {
    return false
  }
}

function seriesBannerInfo(
  s: DanSet,
  peak?: Course,
): { file: string; songId?: number } | null {
  if (s.mode === 3 || s.series === 'catch') return { file: 'catch', songId: 6767 }
  if (s.mode === 6 || s.series === 'ring') return { file: 'ring', songId: 5210 }
  if (s.keyCount === 6 || s.series === '6k') return { file: '6k', songId: 17340 }
  if (s.series === 'v4') return null
  if (peak?.mark?.startsWith('EX-') || peak?.group === 'Extra') {
    return { file: 'extra', songId: 6000 }
  }
  return { file: 'regular', songId: 5000 }
}

function seriesRuleSummary(series?: DanSet['series']): string {
  if (series === 'ring') return 'E ≥ 97%'
  if (series === 'catch' || series === '6k') return 'C ≥ 96%'
  if (series === 'v3') return 'REG C/E ≥ 95% · EX C/E ≥ 96%'
  if (series === 'v4') return 'REG C/E ≥ 96% · EX D/E ≥ 96%'
  return ''
}

function formatAccDelta(acc: unknown, line?: number): { text: string; tone: string } | null {
  if (typeof acc !== 'number' || !Number.isFinite(acc) || line === undefined || !Number.isFinite(line)) {
    return null
  }
  const delta = acc - line
  const sign = delta >= 0 ? '+' : ''
  const tone = delta >= 0 ? 'is-pos' : Math.abs(delta) <= 0.055 ? 'is-choke' : 'is-neg'
  return { text: `${sign}${delta.toFixed(2)}%`, tone }
}

function judgeToneClass(judge?: string): string {
  const j = (judge ?? '').trim().toUpperCase()
  return j === 'A' || j === 'B' || j === 'C' || j === 'D' || j === 'E' ? `is-j${j}` : ''
}

function statusToneClass(status?: string): string {
  if (status === 'PASS') return 'is-pass'
  if (status === 'GOKOU_ONLY') return 'is-gokou'
  if (status === 'Choke') return 'is-choke'
  if (status === 'FAIL') return 'is-fail'
  return 'is-none'
}

function DanLogo({
  course,
  track,
  size = 'tile',
}: {
  course?: Course
  track: Track
  size?: 'hero' | 'tile' | 'row'
}) {
  const { resolvedTheme } = useTheme()
  if (!course) return <span className="dan-word is-muted">—</span>
  const { mark, label } = course
  if (!mark || !MARK_RE.test(mark)) {
    return (
      <strong className={`dan-word is-${size}`}>
        {label}
      </strong>
    )
  }
  const darkSurface = mark === 'EX-FINAL' && resolvedTheme === 'dark'
  const folder =
    track === 'standard'
      ? darkSurface
        ? 'Standard_Dark'
        : 'Standard'
      : darkSurface
        ? 'Gokou_Dark'
        : 'Gokou_Light'
  return (
    <img
      className={`dan-logo is-${size}`}
      alt={label}
      loading="lazy"
      decoding="async"
      src={`${BASE_URL}dan/${folder}/${mark}.webp`}
    />
  )
}

function DanMods({
  mods,
  size = 19,
  variant = 'inline',
}: {
  mods?: string[]
  size?: number
  variant?: 'inline' | 'tooltip'
}) {
  if (!Array.isArray(mods) || !mods.length) return null
  const seenUnknown = new Set<string>()
  const unknown: string[] = []
  for (const m of mods) {
    if (typeof m !== 'string') continue
    const trimmed = m.trim()
    if (!trimmed || isNoneModToken(trimmed) || resolveModKey(trimmed)) continue
    const key = trimmed.toLowerCase()
    if (!seenUnknown.has(key)) {
      seenUnknown.add(key)
      unknown.push(trimmed)
    }
  }
  return (
    <span className="dan-mods">
      <ModIcons dan value={mods} size={size} variant={variant} />
      {unknown.length > 0 && <span className="dan-mod-unknown">{unknown.join(' + ')}</span>}
    </span>
  )
}

function DanScoreInline({
  play,
  showMods = true,
  modsAfter = false,
  modSize = 18,
  modVariant = 'inline',
}: {
  play: DanPlay
  showMods?: boolean
  modsAfter?: boolean
  modSize?: number
  modVariant?: 'inline' | 'tooltip'
}) {
  return (
    <span className="dan-score-group num">
      {showMods && !modsAfter && <DanMods mods={play.mods} size={modSize} variant={modVariant} />}
      <strong className="dan-score">
        <span className={`dan-judge-letter ${judgeToneClass(play.judge)}`}>{play.judge}</span>
        <span>{formatPct(play.acc)}</span>
      </strong>
      {showMods && modsAfter && <DanMods mods={play.mods} size={modSize} variant={modVariant} />}
    </span>
  )
}

function DanMetricsBlock({ play }: { play: DanPlay }) {
  const { lang } = useI18n()
  const numFmt = useMemo(() => new Intl.NumberFormat(lang), [lang])
  if (!hasValidStats(play.stats)) return null
  const [score, maxCombo, best, cool, good, miss] = play.stats
  const totalJudgments = Math.max(0, best) + Math.max(0, cool) + Math.max(0, good) + Math.max(0, miss)

  return (
    <div className="dan-metrics-wrap">
      <div className="dan-metrics-grid num">
        <div className="dan-metric-cell">
          <span className="dan-metric-label">SCORE</span>
          <strong className="dan-metric-val">{numFmt.format(score)}</strong>
        </div>
        <div className="dan-metric-cell">
          <span className="dan-metric-label">MAX COMBO</span>
          <strong className="dan-metric-val">{numFmt.format(maxCombo)}x</strong>
        </div>
        <div className="dan-metric-cell">
          <span className="dan-metric-label">
            <span className="dan-metric-dot is-best" aria-hidden="true" />
            BEST
          </span>
          <strong className="dan-metric-val">{numFmt.format(best)}</strong>
        </div>
        <div className="dan-metric-cell">
          <span className="dan-metric-label">
            <span className="dan-metric-dot is-cool" aria-hidden="true" />
            COOL
          </span>
          <strong className="dan-metric-val">{numFmt.format(cool)}</strong>
        </div>
        <div className="dan-metric-cell">
          <span className="dan-metric-label">
            <span className="dan-metric-dot is-good" aria-hidden="true" />
            GOOD
          </span>
          <strong className="dan-metric-val">{numFmt.format(good)}</strong>
        </div>
        <div className="dan-metric-cell">
          <span className="dan-metric-label">
            <span className="dan-metric-dot is-miss" aria-hidden="true" />
            MISS
          </span>
          <strong className="dan-metric-val">{numFmt.format(miss)}</strong>
        </div>
      </div>

      {totalJudgments > 0 && (
        <div className="dan-judge-bar" aria-hidden="true">
          {best > 0 && <span className="dan-judge-bar-seg is-best" style={{ flexGrow: best }} />}
          {cool > 0 && <span className="dan-judge-bar-seg is-cool" style={{ flexGrow: cool }} />}
          {good > 0 && <span className="dan-judge-bar-seg is-good" style={{ flexGrow: good }} />}
          {miss > 0 && <span className="dan-judge-bar-seg is-miss" style={{ flexGrow: miss }} />}
        </div>
      )}
    </div>
  )
}

function DanCourseDetail({
  course,
  series,
  track,
  earned,
  record,
  showGokouRetryHint,
  onClose,
}: {
  course: Course
  series: DanSet['series']
  track: Track
  earned: boolean
  record: DanRecord
  showGokouRetryHint: boolean
  onClose: () => void
}) {
  const { t } = useI18n()
  const { play, status, best, singles } = record
  const { line, mismatch, note } = danDisplay(series, course.mark, record, track)
  const isGokouOnly = status === 'GOKOU_ONLY'
  const isPass = status === 'PASS'
  const attempt = record.lastAttempt
  const hasHigherBest = Boolean(isPass && best && (!play || best.acc > play.acc))
  const [recordMode, setRecordMode] = useState<RecordViewMode>('primary')
  const [singlesFirst, setSinglesFirst] = useState(false)

  useEffect(() => {
    setRecordMode(isPass && !play && best ? 'best' : 'primary')
    setSinglesFirst(false)
  }, [course.cid, track, isPass, play, best])

  const activePlay = recordMode === 'best' && best ? best : play
  const activeDelta = activePlay && !isGokouOnly ? formatAccDelta(activePlay.acc, line) : null
  const debugOn = isDanDebugEnabled()

  const statusText =
    isGokouOnly || (earned && isPass)
      ? t('dan.only54')
      : status === 'NONE'
        ? t('dan.none')
        : status

  return (
    <div className="dan-detail-section">
      {/* Detail Header */}
      <div className="dan-detail-head">
        <div className="dan-detail-title-group">
          <h3 className="dan-detail-title">{course.label}</h3>
          {earned && isPass ? (
            <span className="dan-gokou-pill">{t('dan.only54')}</span>
          ) : isGokouOnly ? (
            <span className="dan-gokou-pill">{t('dan.only54')}</span>
          ) : (
            <span className={`dan-status-text ${statusToneClass(status)}`}>{statusText}</span>
          )}
          {!isGokouOnly && (
            <>
              <span className="dan-dot-sep" aria-hidden="true">
                ·
              </span>
              <span className="dan-detail-threshold num">
                {t('dan.line')} {line === undefined ? '—' : `${line.toFixed(2)}%`}
                {mismatch && (
                  <span className="dan-api-mismatch">
                    {' '}
                    ({t('dan.apiLine')} {record.line.toFixed(2)}%)
                  </span>
                )}
              </span>
            </>
          )}
          <span className="dan-dot-sep" aria-hidden="true">
            ·
          </span>
          <Link href={`/chart/${course.cid}`} className="dan-detail-link num">
            {t('dan.chartLink')} #{course.cid} →
          </Link>
        </div>

        <div className="dan-detail-actions">
          {hasHigherBest && best && (
            <div className="dan-record-switch" role="group" aria-label={t('dan.records')}>
              {play && (
                <button
                  type="button"
                  aria-pressed={recordMode === 'primary'}
                  className={`dan-record-tab${recordMode === 'primary' ? ' is-active' : ''}`}
                  onClick={() => setRecordMode('primary')}
                >
                  <span>{t('dan.first')}</span>
                  <span className="num">{formatPct(play.acc)}</span>
                </button>
              )}
              <button
                type="button"
                aria-pressed={recordMode === 'best'}
                className={`dan-record-tab${recordMode === 'best' ? ' is-active' : ''}`}
                onClick={() => setRecordMode('best')}
              >
                <span>{t('dan.best')}</span>
                <span className="num">{formatPct(best.acc)}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="dan-detail-collapse-btn"
            aria-label={t('dan.close')}
            title={t('dan.close')}
            onClick={onClose}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Contextual Notices */}
      {showGokouRetryHint && (
        <div className="dan-callout is-gokou" role="status">
          <p>{t('dan.retryGokou54')}</p>
        </div>
      )}

      {isGokouOnly && (
        <div className="dan-callout is-gokou" role="status">
          <p>{t(record.reason === 'LEGACY_SUMMARY' ? 'dan.legacy56' : 'dan.retryStandard54')}</p>
          {attempt?.play && (attempt.status === 'FAIL' || attempt.status === 'Choke') && (
            <details className="dan-disclosure dan-attempt-disclosure">
              <summary className="dan-disclosure-summary">
                <span>{t('dan.attempt54')}</span>
                <span className="dan-disclosure-meta num">
                  <span className={`dan-status-text ${statusToneClass(attempt.status)}`}>
                    {attempt.status}
                  </span>
                  <span className="dan-dot-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>{attempt.play.client}</span>
                  <span className="dan-dot-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>{attempt.play.date}</span>
                  <DanScoreInline play={attempt.play} modSize={16} modVariant="tooltip" />
                </span>
              </summary>
              <div className="dan-disclosure-body">
                <DanMetricsBlock play={attempt.play} />
              </div>
            </details>
          )}
        </div>
      )}

      {note && (
        <div
          className={`dan-callout ${note === 'dan.invalid' ? 'is-danger' : 'is-warn'}`}
          role="status"
        >
          <p>{t(note)}</p>
        </div>
      )}

      {/* Focal Play & Judgment Breakdown */}
      {activePlay ? (
        <div className="dan-detail-body">
          <div className="dan-detail-row">
            <div className="dan-detail-focal">
              <div className="dan-detail-acc-line num">
                <span
                  className={`dan-judge-letter ${judgeToneClass(activePlay.judge)}`}
                  aria-label={activePlay.judge}
                >
                  {activePlay.judge}
                </span>
                <strong className="dan-detail-acc-val">{formatPct(activePlay.acc)}</strong>
                {activeDelta && (
                  <span className={`dan-detail-delta ${activeDelta.tone}`}>{activeDelta.text}</span>
                )}
              </div>
              <div className="dan-detail-meta-inline num">
                <strong>
                  {recordMode === 'best'
                    ? t('dan.best')
                    : isPass
                      ? t('dan.first')
                      : status === 'NONE'
                        ? t('dan.none')
                        : status}
                </strong>
                {activePlay.date && (
                  <>
                    <span className="dan-dot-sep" aria-hidden="true">
                      ·
                    </span>
                    <time>{activePlay.date}</time>
                  </>
                )}
                {activePlay.client && (
                  <>
                    <span className="dan-dot-sep" aria-hidden="true">
                      ·
                    </span>
                    <span>{activePlay.client}</span>
                  </>
                )}
                {Array.isArray(activePlay.mods) &&
                  (activePlay.mods.length > 0 ? (
                    <>
                      <span className="dan-dot-sep" aria-hidden="true">
                        ·
                      </span>
                      <DanMods mods={activePlay.mods} size={18} />
                    </>
                  ) : (
                    <>
                      <span className="dan-dot-sep" aria-hidden="true">
                        ·
                      </span>
                      <span>{t('dan.noMods')}</span>
                    </>
                  ))}
              </div>
            </div>

            {activePlay.stats && <DanMetricsBlock play={activePlay} />}
          </div>
        </div>
      ) : isPass ? (
        <p className="dan-unattempted-line">{t('dan.noDetails')}</p>
      ) : !isGokouOnly ? (
        <p className="dan-unattempted-line">{t('dan.none')}</p>
      ) : null}

      {/* Constituent Singles */}
      {singles?.length ? (
        <div className="dan-singles-block">
          <div className="dan-singles-head">
            <span className="dan-singles-title">{t('dan.single')}</span>
            {singles.some((s) => s.first) && (
              <div className="dan-record-switch" role="group" aria-label={t('dan.single')}>
                <button
                  type="button"
                  aria-pressed={!singlesFirst}
                  className={`dan-record-tab${!singlesFirst ? ' is-active' : ''}`}
                  onClick={() => setSinglesFirst(false)}
                >
                  {t('dan.pb')}
                </button>
                <button
                  type="button"
                  aria-pressed={singlesFirst}
                  className={`dan-record-tab${singlesFirst ? ' is-active' : ''}`}
                  onClick={() => setSinglesFirst(true)}
                >
                  {t('dan.first')}
                </button>
              </div>
            )}
          </div>

          <div className="dan-col4-grid">
            {singles.map((s) => {
              const row = singlesFirst ? s.first : s
              const rowStatus = row && row.status !== 'NONE' ? row.status : '—'
              const metaLine = row?.play
                ? [row.play.client, row.play.date].filter(Boolean).join(' · ')
                : ''
              return (
                <Link
                  key={s.cid}
                  href={`/chart/${s.cid}`}
                  className={`dan-col4-item${!row?.play ? ' is-empty' : ''}`}
                  title={`${s.title} (CID ${s.cid})`}
                >
                  <div className="dan-col4-top">
                    <span className="dan-skill-name">{s.skill}</span>
                    <span className={`dan-status-text ${statusToneClass(row?.status)}`}>
                      {rowStatus}
                    </span>
                  </div>
                  <div className="dan-col4-chart">{s.title}</div>
                  <div className="dan-col4-sub num">CID {s.cid}</div>
                  <div className="dan-col4-foot num">
                    <span className="dan-col4-acc">
                      {row?.play ? (
                        <DanScoreInline play={row.play} modsAfter modSize={15} modVariant="tooltip" />
                      ) : (
                        '—'
                      )}
                    </span>
                    <span className="dan-col4-date">{metaLine}</span>
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      ) : null}

      {debugOn && (
        <details className="dan-debug-box">
          <summary>
            API · {series} / {course.mark ?? course.label} / {track}
          </summary>
          <pre>{JSON.stringify(record, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}

function DanRadarChart({ data }: { data: DanRating }) {
  const axes = Array.isArray(data.axes) ? data.axes : []
  const max = Number.isFinite(data.max) && data.max > 0 ? data.max : 0
  const showVisual = max > 0 && axes.length >= 3
  const points = (scale?: number) =>
    axes
      .map((axis, i) => {
        const angle = (2 * Math.PI * i) / axes.length
        const safeVal = Number.isFinite(axis.value) ? axis.value : 0
        const r = 82 * (scale ?? Math.max(0, Math.min(1, safeVal / max)))
        return `${(100 + Math.sin(angle) * r).toFixed(2)},${(100 - Math.cos(angle) * r).toFixed(2)}`
      })
      .join(' ')

  return (
    <div className={`dan-radar-layout${showVisual ? '' : ' is-no-visual'}`}>
      {showVisual && (
        <div className="dan-radar-visual">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            {[0.25, 0.5, 0.75, 1].map((n) => (
              <polygon
                key={n}
                points={points(n)}
                className="dan-radar-grid"
              />
            ))}
            {axes.map((axis, i) => {
              const angle = (2 * Math.PI * i) / axes.length
              return (
                <line
                  key={`spoke-${axis.name}-${i}`}
                  x1="100"
                  y1="100"
                  x2={(100 + Math.sin(angle) * 82).toFixed(2)}
                  y2={(100 - Math.cos(angle) * 82).toFixed(2)}
                  className="dan-radar-spoke"
                />
              )
            })}
            <polygon points={points()} className="dan-radar-area" />
            {axes.map((axis, i) => {
              const angle = (2 * Math.PI * i) / axes.length
              return (
                <text
                  key={`lbl-${axis.name}-${i}`}
                  x={(100 + 93 * Math.sin(angle)).toFixed(2)}
                  y={(103 - 93 * Math.cos(angle)).toFixed(2)}
                  textAnchor="middle"
                  className="dan-radar-idx"
                >
                  {i + 1}
                </text>
              )
            })}
          </svg>
        </div>
      )}

      <div className="dan-radar-summary">
        <div className="dan-radar-score num">{data.score}</div>
        <div className="dan-radar-axes">
          {axes.map((a, i) => {
            const validCid = Number.isSafeInteger(a.cid) && a.cid > 0
            const inner = (
              <>
                <span className="dan-radar-axis-num num">{i + 1}</span>
                <span className="dan-radar-axis-name">{a.name}</span>
                <strong className="dan-radar-axis-val">{a.label}</strong>
                {validCid && <span className="dan-radar-axis-cid num">#{a.cid}</span>}
              </>
            )
            return validCid ? (
              <Link
                key={`${a.name}-${a.cid}-${i}`}
                href={`/chart/${a.cid}`}
                className="dan-radar-axis-row"
              >
                {inner}
              </Link>
            ) : (
              <div key={`${a.name}-none-${i}`} className="dan-radar-axis-row">
                {inner}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function DanProfile({
  sets,
  index,
  select,
  rating,
  isPreview = false,
}: {
  sets: DanSet[]
  index: number
  select: (n: number) => void
  rating: boolean
  isPreview?: boolean
}) {
  const { lang, t } = useI18n()
  const numFmt = useMemo(() => new Intl.NumberFormat(lang), [lang])
  const dialogRef = useRef<HTMLDialogElement>(null)
  const detailAnchorRef = useRef<HTMLDivElement>(null)
  const pressedOutsideRef = useRef(false)
  const radarHeadingId = useId()
  const tooltipBaseId = useId()

  const [track, setTrack] = useState<Track>('standard')
  const [selectedCid, setSelectedCid] = useState<number | null>(null)
  const [renderedCid, setRenderedCid] = useState<number | null>(null)
  const [listExpanded, setListExpanded] = useState(false)
  const [timelineExpanded, setTimelineExpanded] = useState(false)
  const [filter, setFilter] = useState<string>('all53')
  const [hoveredCid, setHoveredCid] = useState<number | null>(null)
  const [hoverPlacement, setHoverPlacement] = useState<'above' | 'below'>('above')
  const [hoverAlign, setHoverAlign] = useState<'center' | 'start' | 'end'>('center')
  const [radarState, setRadarState] = useState<{
    index: number
    track: Track
    year: boolean
  }>({
    index: 0,
    track: 'standard',
    year: false,
  })

  const hoverOpenTimerRef = useRef<number | null>(null)
  const hoverCloseTimerRef = useRef<number | null>(null)

  const clearHoverTimers = () => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }

  useEffect(() => () => clearHoverTimers(), [])

  const selected = sets[index] ?? sets[0]

  const seriesName = (s: DanSet) =>
    s.name ??
    [modeLabel(s.mode), s.keyCount ? `${s.keyCount}K` : '', s.version].filter(Boolean).join(' ')

  const seriesTabLabel = (s: DanSet) => {
    if (s.series === 'v3') return '4K v3'
    if (s.series === '6k') return '6K v1'
    if (s.series === 'v4') return '4K v4'
    return seriesName(s)
  }

  const noticeFor = (s: DanSet) =>
    s.leaderboardOpen === false
      ? t('dan.closedLeaderboard')
      : !s.courses.length
        ? t(s.series === 'v4' ? 'dan.empty' : 'dan.none')
        : null

  const hasGokouTrack = (s: DanSet) => s.courses.some((c) => Boolean(c.gokou))
  const listCourses = (s: DanSet, k: Track) => s.courses.filter((c) => Boolean(c[k]))
  const highestCourse = (s: DanSet, k: Track) =>
    listCourses(s, k)
      .filter((c) => courseMatches(c, k, 'PASS'))
      .at(-1)

  const activeTrack: Track = hasGokouTrack(selected) ? track : 'standard'
  const activeCourses = useMemo(
    () => listCourses(selected, activeTrack),
    [selected, activeTrack],
  )
  const peak = useMemo(
    () => highestCourse(selected, activeTrack),
    [selected, activeTrack],
  )
  const peakRecord = peak ? courseView(peak, activeTrack) : undefined
  const passedCount = useMemo(
    () => activeCourses.filter((c) => courseMatches(c, activeTrack, 'PASS')).length,
    [activeCourses, activeTrack],
  )
  const progressPct =
    activeCourses.length > 0 ? Math.round((passedCount / activeCourses.length) * 100) : 0

  const hasGokouPassOnStandard = useMemo(
    () => activeTrack === 'standard' && activeCourses.some((c) => c.gokou?.status === 'PASS'),
    [activeCourses, activeTrack],
  )

  const effectiveFilter =
    filter === 'gokouPass' && !hasGokouPassOnStandard ? 'all53' : filter

  // Reset inline drawer & filter when switching series or track
  useEffect(() => {
    setSelectedCid(null)
    setRenderedCid(null)
    setHoveredCid(null)
    setFilter('all53')
  }, [index, selected.mode, selected.series, selected.version, selected.keyCount, activeTrack])

  // Dismiss floating hover tooltip on Escape or scroll (WCAG 1.4.13)
  useEffect(() => {
    if (hoveredCid === null) return
    const dismiss = () => {
      clearHoverTimers()
      setHoveredCid(null)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', dismiss, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', dismiss)
    }
  }, [hoveredCid])

  useEffect(() => {
    if (selectedCid !== null) {
      setRenderedCid(selectedCid)
    }
  }, [selectedCid])

  const detailCourse = useMemo(() => {
    const targetCid = selectedCid ?? renderedCid
    if (targetCid === null) return null
    return activeCourses.find((c) => c.cid === targetCid) ?? null
  }, [activeCourses, selectedCid, renderedCid])

  const detailExpanded = selectedCid !== null && Boolean(activeCourses.find((c) => c.cid === selectedCid))

  const groups = useMemo(() => {
    const seen: string[] = []
    for (const c of activeCourses) {
      const g = c.group ?? ''
      if (!seen.includes(g)) seen.push(g)
    }
    return seen
  }, [activeCourses])

  const isRegExLayout = useMemo(
    () =>
      groups.length === 2 &&
      groups.some((g) => /^reg/i.test(g)) &&
      groups.some((g) => /^ex/i.test(g)),
    [groups],
  )

  const filteredRows = useMemo(
    () =>
      activeCourses
        .slice()
        .reverse()
        .filter((c) => effectiveFilter === 'all53' || courseMatches(c, activeTrack, effectiveFilter)),
    [activeCourses, activeTrack, effectiveFilter],
  )

  const passTimeline = useMemo(
    () =>
      activeCourses
        .filter((c) => c[activeTrack]?.status === 'PASS' && typeof c[activeTrack]?.play?.date === 'string' && c[activeTrack]!.play!.date)
        .sort((a, b) =>
          String(b[activeTrack]?.play?.date ?? '').localeCompare(
            String(a[activeTrack]?.play?.date ?? ''),
          ),
        ),
    [activeCourses, activeTrack],
  )

  const computeHoverGeometry = (targetEl: HTMLElement) => {
    const rect = targetEl.getBoundingClientRect()
    const placeBelow = rect.top < 220
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const align: 'center' | 'start' | 'end' =
      rect.left + rect.width / 2 < 160
        ? 'start'
        : vw - (rect.left + rect.width / 2) < 160
          ? 'end'
          : 'center'
    return { placeBelow, align }
  }

  const handleTileEnter = (cid: number, pointerType: string, targetEl: HTMLElement) => {
    if (pointerType === 'touch') return
    clearHoverTimers()
    const { placeBelow, align } = computeHoverGeometry(targetEl)
    hoverOpenTimerRef.current = window.setTimeout(() => {
      setHoverPlacement(placeBelow ? 'below' : 'above')
      setHoverAlign(align)
      setHoveredCid(cid)
    }, HOVER_OPEN_DELAY_MS)
  }

  const handleTileLeave = (pointerType: string) => {
    if (pointerType === 'touch') return
    clearHoverTimers()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredCid(null)
    }, HOVER_CLOSE_DELAY_MS)
  }

  const handleTileFocus = (cid: number, targetEl: HTMLElement) => {
    clearHoverTimers()
    const { placeBelow, align } = computeHoverGeometry(targetEl)
    setHoverPlacement(placeBelow ? 'below' : 'above')
    setHoverAlign(align)
    setHoveredCid(cid)
  }

  const handleTileBlur = () => {
    clearHoverTimers()
    setHoveredCid(null)
  }

  const toggleCourseDetail = (cid: number, scrollIntoView = false) => {
    clearHoverTimers()
    setHoveredCid(null)
    setSelectedCid((prev) => (prev === cid && !scrollIntoView ? null : cid))
    if (scrollIntoView) {
      window.requestAnimationFrame(() => {
        detailAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }

  const openRadarModal = () => {
    setRadarState({ index, track: activeTrack, year: false })
    dialogRef.current?.showModal()
  }

  // Fallback click-outside dismissal for browsers without native <dialog closedby="any">
  const isPointerOutsideDialog = (e: ReactPointerEvent<HTMLDialogElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  const bannerInfo = seriesBannerInfo(selected, peak)
  const selectedNotice = noticeFor(selected)
  const ruleText = seriesRuleSummary(selected.series)

  // Radar modal resolved state
  const radarSet = sets[radarState.index] ?? selected
  const radarTrack: Track = hasGokouTrack(radarSet) ? radarState.track : 'standard'
  const radarRatingBucket = rating
    ? radarTrack === 'standard'
      ? radarSet.rating
      : radarSet.rating?.gokou
    : undefined
  const radarGraph = radarState.year ? radarRatingBucket?.year : radarRatingBucket?.lifetime

  const renderTile = (c: Course, _colIdx: number, _colCount: number) => {
    const r = courseView(c, activeTrack)
    const isPassed = courseMatches(c, activeTrack, 'PASS')
    const isGokouEarned = activeTrack === 'standard' && c.gokou?.status === 'PASS'
    const hasPb = Boolean(
      r.status === 'PASS' &&
        r.best &&
        (!r.play || (Number.isFinite(r.best.acc) && Number.isFinite(r.play.acc) && r.best.acc > r.play.acc)),
    )
    const isSelected = selectedCid === c.cid
    const isHovered = hoveredCid === c.cid
    const isFinal = c.mark === 'EX-FINAL'
    const { line } = danDisplay(selected.series, c.mark, r, activeTrack)
    const alignClass =
      hoverAlign === 'start' ? 'is-align-start' : hoverAlign === 'end' ? 'is-align-end' : ''
    const tipId = `${tooltipBaseId}-${c.cid}`

    return (
      <div
        key={c.cid}
        className={`dan-tile-wrap${isFinal ? ' is-final' : ''}`}
        onPointerEnter={(e) => handleTileEnter(c.cid, e.pointerType, e.currentTarget)}
        onPointerLeave={(e) => handleTileLeave(e.pointerType)}
      >
        <button
          type="button"
          className={[
            'dan-tile',
            isPassed ? 'is-pass' : r.status === 'NONE' ? 'is-unplayed' : 'is-attempt',
            isSelected ? 'is-selected' : '',
            isFinal ? 'is-final' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-pressed={isSelected}
          aria-describedby={isHovered ? tipId : undefined}
          aria-label={`${c.label} ${r.status === 'GOKOU_ONLY' ? t('dan.only54') : r.status === 'NONE' ? t('dan.none') : r.status}${r.play ? ` ${r.play.judge} ${formatPct(r.play.acc)}` : ''}`}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) {
              handleTileFocus(c.cid, e.currentTarget)
            }
          }}
          onBlur={handleTileBlur}
          onClick={() => toggleCourseDetail(c.cid)}
        >
          {isGokouEarned && (
            <span className="dan-tile-gokou-star" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M6 0.4L7.55 4.45L11.6 6L7.55 7.55L6 11.6L4.45 7.55L0.4 6L4.45 4.45Z"
                  fill="currentColor"
                />
              </svg>
            </span>
          )}
          <DanLogo course={c} track={activeTrack} size="tile" />
          {!isPassed && r.status === 'Choke' && (
            <span className="dan-tile-state-dot is-choke" aria-hidden="true" />
          )}
        </button>

        {isHovered && (
          <div
            id={tipId}
            className={[
              'dan-hover-card',
              alignClass,
              hoverPlacement === 'below' ? 'is-below' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            role="tooltip"
          >
            <div className="dan-hover-head">
              <span className="dan-hover-title">{c.label}</span>
              {isGokouEarned ? (
                <span className="dan-gokou-pill is-compact">{t('dan.only54')}</span>
              ) : (
                <span className={`dan-status-text ${statusToneClass(r.status)}`}>
                  {r.status === 'NONE' ? t('dan.none') : r.status}
                </span>
              )}
            </div>

            {r.play ? (
              <>
                <div className="dan-hover-score num">
                  <DanScoreInline play={r.play} showMods={false} />
                  {line !== undefined && (
                    <span className="dan-detail-threshold">≥ {formatPct(line)}</span>
                  )}
                </div>
                <div className="dan-hover-meta num">
                  <span>{r.play.client ?? ''}</span>
                  <span>{r.play.date ?? ''}</span>
                </div>
              </>
            ) : (
              <div className="dan-hover-meta num">
                <span>
                  {r.status === 'GOKOU_ONLY'
                    ? t('dan.legacy56')
                    : r.status === 'PASS'
                      ? t('dan.noDetails')
                      : t('dan.none')}
                </span>
                {line !== undefined && <span>≥ {formatPct(line)}</span>}
              </div>
            )}

            {hasPb && r.best && (
              <div className="dan-hover-pb num">
                <span>{t('dan.best')}</span>
                <DanScoreInline play={r.best} showMods={false} />
              </div>
            )}

            <div className="dan-hover-foot">{t('dan.hoverHint')}</div>
          </div>
        )}
      </div>
    )
  }

  const peakMods = peakRecord?.play?.mods

  return (
    <section className="section-block dan-section">
      {/* Section Bar — matches PlayerPage section rhythm */}
      <div className="section-bar">
        <div className="dan-title-wrap">
          <h2>
            {t('dan.title')}
            {activeCourses.length > 0 && (
              <span className="section-count-num num">
                ({passedCount}/{activeCourses.length})
              </span>
            )}
          </h2>
          {sets.length === 1 && <span className="dan-series-tag">{seriesName(selected)}</span>}
          {isPreview && <span className="dan-preview-note">· {t('dan.previewNote')}</span>}
        </div>

        <div className="dan-header-controls">
          {hasGokouTrack(selected) && (
            <>
              <div className="dan-inline-group" role="group" aria-label={t('dan.title')}>
                {(['standard', 'gokou'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`player-inline-filter${activeTrack === v ? ' is-active' : ''}`}
                    aria-pressed={activeTrack === v}
                    onClick={() => {
                      setSelectedCid(null)
                      setRenderedCid(null)
                      setHoveredCid(null)
                      setFilter('all53')
                      setTrack(v)
                    }}
                  >
                    {t(`dan.${v}`)}
                  </button>
                ))}
              </div>
              {(sets.length > 1 || (rating && !selectedNotice && selected.rating)) && (
                <span className="dan-header-sep" aria-hidden="true" />
              )}
            </>
          )}

          {sets.length > 1 && (
            <div className="dan-inline-group" role="group" aria-label={t('dan.title')}>
              {sets.map((s, i) => (
                <button
                  key={s.series ?? i}
                  type="button"
                  className={`player-inline-filter${i === index ? ' is-active' : ''}`}
                  aria-pressed={i === index}
                  onClick={() => {
                    setSelectedCid(null)
                    setRenderedCid(null)
                    setHoveredCid(null)
                    setFilter('all53')
                    select(i)
                  }}
                >
                  {seriesTabLabel(s)}
                </button>
              ))}
            </div>
          )}

          {rating && !selectedNotice && selected.rating && (
            <>
              {sets.length > 1 && <span className="dan-header-sep" aria-hidden="true" />}
              <button
                type="button"
                className="btn-white btn-sm dan-rating-trigger"
                onClick={openRadarModal}
              >
                {t('dan.rating')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Single Unified Clarity Surface Sheet */}
      <div className="surface-sheet dan-sheet" data-dan-tier={activeTrack}>
        {selectedNotice ? (
          <div className={`dan-reserved-box${bannerInfo ? ' has-banner' : ''}`} role="status">
            {bannerInfo &&
              (bannerInfo.songId ? (
                <Link
                  href={`/song/${bannerInfo.songId}`}
                  className="dan-banner-thumb"
                  title={seriesName(selected)}
                  aria-label={seriesName(selected)}
                >
                  <img
                    src={`${BASE_URL}dan/covers/${bannerInfo.file}.webp`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </Link>
              ) : (
                <div className="dan-banner-thumb">
                  <img
                    src={`${BASE_URL}dan/covers/${bannerInfo.file}.webp`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              ))}
            <div className="dan-reserved-copy">
              <strong>{seriesName(selected)}</strong>
              <p>{selectedNotice}</p>
            </div>
          </div>
        ) : (
          <>
            {/* Band 1 · Calm Editorial Headline Strip */}
            <div className="dan-headline">
              <div className="dan-headline-lead">
                {bannerInfo &&
                  (bannerInfo.songId ? (
                    <Link
                      href={`/song/${bannerInfo.songId}`}
                      className="dan-banner-thumb"
                      title={seriesName(selected)}
                      aria-label={seriesName(selected)}
                    >
                      <img
                        src={`${BASE_URL}dan/covers/${bannerInfo.file}.webp`}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </Link>
                  ) : (
                    <div className="dan-banner-thumb">
                      <img
                        src={`${BASE_URL}dan/covers/${bannerInfo.file}.webp`}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                  ))}

                <div className="dan-headline-summary">
                  <div className="dan-headline-top">
                    {peak ? (
                      <button
                        type="button"
                        className="dan-headline-trigger"
                        aria-expanded={selectedCid === peak.cid}
                        onClick={() => toggleCourseDetail(peak.cid)}
                      >
                        <DanLogo course={peak} track={activeTrack} size="hero" />
                      </button>
                    ) : (
                      <span className="dan-word is-hero is-muted">{t('dan.none')}</span>
                    )}
                    {activeTrack === 'standard' && peak?.gokou?.status === 'PASS' && (
                      <span className="dan-gokou-pill">{t('dan.only54')}</span>
                    )}
                  </div>

                  <div className="dan-headline-meta num">
                    <span className="dan-meta-chunk">
                      <span className="dan-headline-track">
                        {hasGokouTrack(selected)
                          ? activeTrack === 'standard' && peak?.gokou?.status === 'PASS'
                            ? t('dan.passLabel')
                            : t(`dan.${activeTrack}`)
                          : seriesName(selected)}
                      </span>
                      <span className="dan-dot-sep" aria-hidden="true">
                        ·
                      </span>
                      <span>{t('dan.high')}</span>
                    </span>
                    {peakRecord?.play ? (
                      <>
                        <span className="dan-meta-sep" aria-hidden="true" />
                        <span className="dan-meta-chunk">
                          <DanScoreInline play={peakRecord.play} showMods={false} />
                          {peakRecord.play.date && (
                            <>
                              <span className="dan-dot-sep" aria-hidden="true">
                                ·
                              </span>
                              <time>{peakRecord.play.date}</time>
                            </>
                          )}
                          {peakRecord.play.client && (
                            <>
                              <span className="dan-dot-sep" aria-hidden="true">
                                ·
                              </span>
                              <span>{peakRecord.play.client}</span>
                            </>
                          )}
                        </span>
                      </>
                    ) : peak ? (
                      <>
                        <span className="dan-meta-sep" aria-hidden="true" />
                        <span className="dan-meta-chunk">
                          <span>
                            {t(
                              peakRecord?.status === 'GOKOU_ONLY'
                                ? 'dan.legacy56'
                                : 'dan.noDetails',
                            )}
                          </span>
                        </span>
                      </>
                    ) : null}
                    {peakMods && peakMods.length > 0 && (
                      <>
                        <span className="dan-meta-sep" aria-hidden="true" />
                        <span className="dan-meta-chunk">
                          <DanMods mods={peakMods} size={17} />
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="dan-headline-progress">
                <div className="dan-progress-rail" aria-hidden="true">
                  <span className="dan-progress-fill" style={{ inlineSize: `${progressPct}%` }} />
                </div>
                <div className="dan-progress-caption num">
                  <strong>{passedCount}</strong>
                  <span>/ {activeCourses.length} PASS</span>
                </div>
              </div>
            </div>

            {/* Band 2 · Serene Course Mark Gallery */}
            <div className="dan-matrix" aria-label={t('dan.all')}>
              {isRegExLayout ? (
                groups.map((group) => {
                  const items = activeCourses.filter((c) => (c.group ?? '') === group)
                  const isEx = /^ex/i.test(group)
                  const groupPassed = items.filter((c) => courseMatches(c, activeTrack, 'PASS')).length
                  const hasFinal = isEx && items.some((c) => c.mark === 'EX-FINAL')
                  const gridVars = {
                    '--dan-cols': String(Math.max(1, items.length)),
                    '--dan-ex-pre': String(Math.max(1, items.length - 1)),
                  } as CSSProperties
                  return (
                    <div key={group} className="dan-band">
                      <div className="dan-band-rail">
                        <span className="dan-band-label">{isEx ? 'EX' : 'REG'}</span>
                        <span className="dan-band-count num">
                          {groupPassed}/{items.length}
                        </span>
                      </div>
                      <div
                        className={`dan-gallery-row${isEx ? ' is-ex' : ' is-reg'}${hasFinal ? ' has-final' : ''}`}
                        style={gridVars}
                      >
                        {items.map((c, idx) => renderTile(c, idx, items.length))}
                      </div>
                    </div>
                  )
                })
              ) : groups.length > 1 ? (
                groups.map((group) => {
                  const items = activeCourses.filter((c) => (c.group ?? '') === group)
                  const groupPassed = items.filter((c) => courseMatches(c, activeTrack, 'PASS')).length
                  return (
                    <div key={group || 'all'} className="dan-band">
                      <div className="dan-band-rail">
                        <span className="dan-band-label">{group || t('dan.all53')}</span>
                        <span className="dan-band-count num">
                          {groupPassed}/{items.length}
                        </span>
                      </div>
                      <div className="dan-gallery-flow">
                        {items.map((c, idx) => renderTile(c, idx, items.length))}
                      </div>
                    </div>
                  )
                })
              ) : (
                <div className="dan-gallery-flow is-single">
                  {activeCourses.map((c, idx) => renderTile(c, idx, activeCourses.length))}
                </div>
              )}
            </div>

            {/* Band 3 · Smooth On-Demand Inline Detail Drawer */}
            <div ref={detailAnchorRef}>
              <ExpandableRegion expanded={detailExpanded} bleed>
                {detailCourse && (
                  <DanCourseDetail
                    key={`${selected.series ?? index}-${activeTrack}-${detailCourse.cid}`}
                    course={detailCourse}
                    series={selected.series}
                    track={activeTrack}
                    earned={activeTrack === 'standard' && detailCourse.gokou?.status === 'PASS'}
                    record={courseView(detailCourse, activeTrack)}
                    showGokouRetryHint={
                      activeTrack === 'gokou' &&
                      detailCourse.gokou?.status === 'NONE' &&
                      detailCourse.standard.status === 'PASS'
                    }
                    onClose={() => setSelectedCid(null)}
                  />
                )}
              </ExpandableRegion>
            </div>

            {/* Band 4 · Quiet Utility Footer + On-Demand Filterable List & Pass Timeline */}
            <div className="dan-sheet-footer">
              <div className="dan-rules-strip">
                {ruleText && <span className="dan-rules-line num">{ruleText}</span>}
                {ruleText && <span className="dan-meta-sep" aria-hidden="true" />}
                <span className="dan-rules-allowed-label">{t('dan.allowed')}</span>
                <DanMods mods={ALLOWED_MODS} size={17} />
              </div>

              <button
                type="button"
                className="btn-ghost expand-toggle-btn dan-list-toggle"
                aria-expanded={listExpanded}
                onClick={() => setListExpanded((v) => !v)}
              >
                {listExpanded ? t('dan.hideList') : `${t('dan.listToggle')} (${activeCourses.length})`}
                <ExpandChevron expanded={listExpanded} />
              </button>
            </div>

            <ExpandableRegion expanded={listExpanded} bleed>
              <div className="dan-list-drawer">
                {/* Unified Compact List Toolbar: Filter Pills + On-Demand Pass Timeline Toggle */}
                <div className="dan-list-toolbar">
                  <div className="dan-filter-bar" role="group" aria-label={t('dan.records')}>
                    {(
                      [
                        'all53',
                        'PASS',
                        ...(hasGokouPassOnStandard ? ['gokouPass'] : []),
                        'notPassed',
                        'NONE',
                      ] as const
                    ).map((f) => {
                      const count =
                        f === 'all53'
                          ? activeCourses.length
                          : activeCourses.filter((c) => courseMatches(c, activeTrack, f)).length
                      const label =
                        f === 'all53'
                          ? t('dan.all53')
                          : f === 'gokouPass'
                            ? t('dan.gokouFilter')
                            : f === 'notPassed'
                              ? t('dan.notPassed')
                              : f === 'NONE'
                                ? t('dan.none')
                                : f
                      return (
                        <button
                          key={f}
                          type="button"
                          className={`player-inline-filter${effectiveFilter === f ? ' is-active' : ''}`}
                          aria-pressed={effectiveFilter === f}
                          onClick={() => setFilter(f)}
                        >
                          <span>{label}</span>
                          <span className="dan-filter-count num">{count}</span>
                        </button>
                      )
                    })}
                  </div>

                  {passTimeline.length > 0 && (
                    <button
                      type="button"
                      className="btn-ghost expand-toggle-btn dan-timeline-toggle"
                      aria-expanded={timelineExpanded}
                      onClick={() => setTimelineExpanded((v) => !v)}
                    >
                      <span>{t('dan.dates53')}</span>
                      <span className="dan-filter-count num">{passTimeline.length}</span>
                      <ExpandChevron expanded={timelineExpanded} />
                    </button>
                  )}
                </div>

                {passTimeline.length > 0 && (
                  <ExpandableRegion expanded={timelineExpanded} bleed>
                    <div className="dan-timeline-panel">
                      <div className="dan-timeline-chips">
                        {passTimeline.map((c) => (
                          <button
                            key={c.cid}
                            type="button"
                            className="dan-timeline-chip num"
                            onClick={() => toggleCourseDetail(c.cid, true)}
                          >
                            <time>{c[activeTrack]!.play!.date}</time>
                            <span className="dan-dot-sep" aria-hidden="true">
                              ·
                            </span>
                            <strong>{c.label}</strong>
                          </button>
                        ))}
                      </div>
                    </div>
                  </ExpandableRegion>
                )}

                {filteredRows.length === 0 ? (
                  <p className="dan-unattempted-line">{t('dan.none')}</p>
                ) : (
                  <div
                    className={`dan-list-table${
                      filteredRows.some((c) => Boolean(c.mark && MARK_RE.test(c.mark)))
                        ? ''
                        : ' is-text-only'
                    }`}
                  >
                    {/* Descriptive Column Headings (Apple HIG: lists-and-tables.md › Content) */}
                    <div className="dan-list-head" aria-hidden="true">
                      <span>{t('dan.colCourse')}</span>
                      <span className="is-center">{t('dan.colStatus')}</span>
                      <span>{t('dan.colRecord')}</span>
                      <span className="is-end">{t('dan.colDate')}</span>
                    </div>

                    <div className="dan-list-rows">
                      {filteredRows.map((c) => {
                        const r = courseView(c, activeTrack)
                        const earned = activeTrack === 'standard' && c.gokou?.status === 'PASS'
                        const isRowSelected = selectedCid === c.cid
                        const hasArtMark = Boolean(c.mark && MARK_RE.test(c.mark))
                        const { line: rowLine } = danDisplay(
                          selected.series,
                          c.mark,
                          r,
                          activeTrack,
                        )
                        const rowDelta =
                          r.play && r.status !== 'GOKOU_ONLY'
                            ? formatAccDelta(r.play.acc, rowLine)
                            : null
                        const hasStats = hasValidStats(r.play?.stats)
                        const hasHigherPb = Boolean(
                          r.status === 'PASS' &&
                            r.best &&
                            (!r.play ||
                              (Number.isFinite(r.best.acc) &&
                                Number.isFinite(r.play.acc) &&
                                r.best.acc > r.play.acc)),
                        )

                        const secondaryParts: string[] = []
                        if (hasStats && r.play?.stats) {
                          secondaryParts.push(numFmt.format(r.play.stats[0]))
                          secondaryParts.push(`${numFmt.format(r.play.stats[1])}x`)
                        } else if (hasHigherPb && r.best) {
                          secondaryParts.push(`${t('dan.pb')} ${formatPct(r.best.acc)}`)
                        }
                        if (r.play?.client) {
                          secondaryParts.push(r.play.client)
                        }

                        return (
                          <button
                            key={c.cid}
                            type="button"
                            className={`dan-list-row${r.status === 'NONE' ? ' is-unplayed' : ''}${isRowSelected ? ' is-selected' : ''}`}
                            aria-pressed={isRowSelected}
                            onClick={() => toggleCourseDetail(c.cid, true)}
                          >
                            {/* Col 1 · Course Identity (Art mark + Name / Pass threshold) */}
                            <span
                              className={`dan-list-course${hasArtMark ? '' : ' is-text-only'}`}
                            >
                              {hasArtMark && (
                                <span className="dan-list-mark">
                                  <DanLogo course={c} track={activeTrack} size="row" />
                                </span>
                              )}
                              <span className="dan-list-course-text">
                                <span className="dan-list-label">{c.label}</span>
                                {rowLine !== undefined && (
                                  <span className="dan-list-line num">
                                    {t('dan.line')} {rowLine.toFixed(2)}%
                                  </span>
                                )}
                              </span>
                            </span>

                            {/* Col 2 · Certification Status (Centered) */}
                            <span className="dan-list-status">
                              {earned ? (
                                <span className="dan-gokou-pill is-compact">{t('dan.only54')}</span>
                              ) : (
                                <span className={`dan-status-text ${statusToneClass(r.status)}`}>
                                  {r.status === 'NONE' ? t('dan.none') : r.status}
                                </span>
                              )}
                            </span>

                            {/* Col 3 · Focal Result (Primary Acc + Delta + MODs / Grouped Secondary Telemetry) */}
                            <span className="dan-list-record num">
                              {r.play ? (
                                <>
                                  <span className="dan-list-record-top">
                                    <DanScoreInline play={r.play} showMods={false} />
                                    {rowDelta && (
                                      <span className={`dan-list-delta ${rowDelta.tone}`}>
                                        {rowDelta.text}
                                      </span>
                                    )}
                                    {r.play.mods && r.play.mods.length > 0 && (
                                      <DanMods mods={r.play.mods} size={16} variant="tooltip" />
                                    )}
                                  </span>
                                  {secondaryParts.length > 0 && (
                                    <span className="dan-list-record-sub">
                                      {secondaryParts.join(' · ')}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <>
                                  <span className="dan-list-record-top">
                                    <span className="dan-list-nodetail">
                                      {r.status === 'PASS' ? t('dan.noDetails') : '—'}
                                    </span>
                                  </span>
                                  {secondaryParts.length > 0 && (
                                    <span className="dan-list-record-sub">
                                      {secondaryParts.join(' · ')}
                                    </span>
                                  )}
                                </>
                              )}
                            </span>

                            {/* Col 4 · Trailing Date & Disclosure Indicator */}
                            <span className="dan-list-end num">
                              <time className="dan-list-date">{r.play?.date ?? ''}</time>
                              <span className="dan-list-arrow" aria-hidden="true">
                                ›
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </ExpandableRegion>
          </>
        )}
      </div>

      {/* Skill Analysis Native Modal Dialog (Modern Web Guidance: closedby="any" + overscroll-behavior) */}
      <dialog
        ref={dialogRef}
        className="dan-radar-dialog"
        aria-labelledby={radarHeadingId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onPointerDown={(e) => {
          pressedOutsideRef.current = e.target === e.currentTarget && isPointerOutsideDialog(e)
        }}
        onPointerUp={(e) => {
          if (
            pressedOutsideRef.current &&
            e.target === e.currentTarget &&
            isPointerOutsideDialog(e)
          ) {
            e.currentTarget.close()
          }
          pressedOutsideRef.current = false
        }}
      >
        <div className="dan-modal-head">
          <div className="dan-modal-title-group">
            <h2 id={radarHeadingId} className="dan-modal-title">
              {t('dan.rating')} · {seriesName(radarSet)}
            </h2>
            <span className="dan-modal-estimate">{t('dan.estimate')}</span>
          </div>
          <button
            type="button"
            className="dan-detail-collapse-btn"
            aria-label={t('dan.close')}
            autoFocus
            onClick={() => dialogRef.current?.close()}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="dan-modal-controls">
          {sets.length > 1 && (
            <div className="dan-inline-group" role="group" aria-label={t('dan.title')}>
              {sets.map((s, i) => (
                <button
                  key={s.series ?? i}
                  type="button"
                  className={`player-inline-filter${radarSet === s ? ' is-active' : ''}`}
                  aria-pressed={radarSet === s}
                  onClick={() => {
                    select(i)
                    setRadarState((prev) => ({ ...prev, index: i }))
                  }}
                >
                  {seriesTabLabel(s)}
                </button>
              ))}
            </div>
          )}

          {sets.length > 1 && hasGokouTrack(radarSet) && (
            <span className="dan-header-sep" aria-hidden="true" />
          )}

          {hasGokouTrack(radarSet) && (
            <div className="dan-inline-group" role="group" aria-label={t('dan.title')}>
              {(['standard', 'gokou'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`player-inline-filter${radarTrack === v ? ' is-active' : ''}`}
                  aria-pressed={radarTrack === v}
                  onClick={() => {
                    setTrack(v)
                    setRadarState((prev) => ({ ...prev, track: v }))
                  }}
                >
                  {t(`dan.${v}`)}
                </button>
              ))}
            </div>
          )}

          <div className="dan-inline-group dan-modal-period" role="group" aria-label={t('dan.date')}>
            {([false, true] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                className={`player-inline-filter${radarState.year === v ? ' is-active' : ''}`}
                aria-pressed={radarState.year === v}
                onClick={() => setRadarState((prev) => ({ ...prev, year: v }))}
              >
                {t(v ? 'dan.year' : 'dan.life')}
              </button>
            ))}
          </div>
        </div>

        <div className="dan-modal-body">
          {noticeFor(radarSet) ? (
            <p className="dan-unattempted-line" role="status">
              {noticeFor(radarSet)}
            </p>
          ) : radarGraph ? (
            <DanRadarChart data={radarGraph} />
          ) : (
            <p className="dan-unattempted-line">{t('dan.noRating53')}</p>
          )}
        </div>
      </dialog>
    </section>
  )
}
