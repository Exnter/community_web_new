import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchSongCharts,
  fetchSongInfo,
  type RespSongChartsItem,
  type RespSongInfo,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { usePageAmbient } from '../../context/AmbientBackdropContext'
import { isEditor, isPublisher } from '../../utils/auth'
import { avatarUidUrl, avatarUrl, chartTypeBadge, coverUrl } from '../../utils/formatters'
import {
  collectChartModeCategories,
  compareChartsByModeCategory,
  formatChartModeLabel,
  getChartModeCategory,
} from '../../utils/chartMode'
import { parsePositiveIntId } from '../../utils/security'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import { ct } from '../../utils/clarityText'
import AvatarImage from '../../components/AvatarImage'
import WikiViewer from '../../components/WikiViewer'
import ModeIcon from '../../components/ModeIcon'
import DockFilterMenu, { type DockFilterOption } from '../../components/DockFilterMenu'
import SongChartHoverCard from '../../components/SongChartHoverCard'
import { BeatmapSkeletonGrid, TableSkeletonRows } from '../../components/Skeletons'

const parseSongId = (pathname: string, search: string): number | undefined => {
  const match = pathname.match(/\/song\/(\d+)/)
  if (match) return parsePositiveIntId(match[1])
  return parsePositiveIntId(new URLSearchParams(search).get('sid'))
}

const formatDuration = (sec?: number) => {
  if (!sec || !Number.isFinite(sec)) return '—'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const formatDate = (ts?: number) => {
  if (!ts) return '—'
  const d = new Date(ts * 1000)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString()
}

const readViewPref = (): 'grid' | 'list' => {
  try {
    return localStorage.getItem('song-chart-view') === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

export function SongPage() {
  const { lang, t } = useI18n()
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid: sessionUid, groups } = useAuth()
  const { toast } = useToast()
  const songId = useMemo(
    () => parseSongId(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const [info, setInfo] = useState<RespSongInfo | undefined>()
  const [infoError, setInfoError] = useState('')
  const [loadingInfo, setLoadingInfo] = useState(false)

  const [charts, setCharts] = useState<RespSongChartsItem[]>([])
  const [chartsError, setChartsError] = useState('')
  const [loadingCharts, setLoadingCharts] = useState(false)

  const canEditSong = useMemo(
    () =>
      isLoggedIn &&
      (isEditor(groups) ||
        isPublisher(groups) ||
        Boolean(sessionUid && charts.some((c) => c.uid === sessionUid))),
    [isLoggedIn, groups, sessionUid, charts],
  )

  const [chartView, setChartView] = useState<'grid' | 'list'>(readViewPref)
  const [modeFilter, setModeFilter] = useState<string>('all')
  const [mobileModeMenuOpen, setMobileModeMenuOpen] = useState(false)
  const [openHoverCid, setOpenHoverCid] = useState<number | null>(null)
  const modeFilterRef = useRef<HTMLDivElement>(null)
  const [modeScrollCue, setModeScrollCue] = useState({ left: false, right: false })

  const handleRequestOpenHover = useCallback((cid: number) => {
    setOpenHoverCid(cid)
  }, [])

  const handleRequestCloseHover = useCallback((cid: number) => {
    setOpenHoverCid((prev) => (prev === cid ? null : prev))
  }, [])

  useEffect(() => {
    setOpenHoverCid(null)
    setMobileModeMenuOpen(false)
  }, [songId, modeFilter, chartView])

  useEffect(() => {
    try {
      localStorage.setItem('song-chart-view', chartView)
    } catch {
      // ignore storage errors
    }
  }, [chartView])

  useEffect(() => {
    if (!songId || Number.isNaN(songId)) {
      setInfoError(t('song.error.missingId'))
      setInfo(undefined)
      setCharts([])
      return
    }

    let cancelled = false
    setLoadingInfo(true)
    setLoadingCharts(true)
    setInfoError('')
    setChartsError('')

    fetchSongInfo({ sid: songId })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setInfoError(t('song.error.load'))
          setInfo(undefined)
        } else {
          setInfo(resp)
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setInfoError(t('song.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoadingInfo(false)
      })

    fetchSongCharts({ sid: songId })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0 || !resp.data) {
          setChartsError(t('song.charts.loadError'))
          setCharts([])
        } else {
          setCharts(resp.data)
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) {
          setChartsError(t('song.charts.loadError'))
          setCharts([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCharts(false)
      })

    return () => {
      cancelled = true
    }
  }, [songId, t])

  const availableModeCategories = useMemo(
    () => collectChartModeCategories(charts),
    [charts],
  )

  const activeModeCategory = useMemo(
    () => availableModeCategories.find((cat) => cat.key === modeFilter),
    [availableModeCategories, modeFilter],
  )

  const modeMenuOptions = useMemo<Array<DockFilterOption<string>>>(
    () => [
      { value: 'all', label: t('charts.mode.all'), fullWidth: availableModeCategories.length >= 4 },
      ...availableModeCategories.map((cat) => ({
        value: cat.key,
        label: cat.label,
        icon: <ModeIcon mode={cat.mode} size={14} />,
      })),
    ],
    [availableModeCategories, t],
  )

  const activeModeLabel = useMemo(
    () => (activeModeCategory ? activeModeCategory.label : t('charts.mode.all')),
    [activeModeCategory, t],
  )

  const openMobileModeMenu = useCallback(() => setMobileModeMenuOpen(true), [])
  const closeMobileModeMenu = useCallback(() => setMobileModeMenuOpen(false), [])

  useEffect(() => {
    if (modeFilter !== 'all' && !availableModeCategories.some((cat) => cat.key === modeFilter)) {
      setModeFilter('all')
    }
  }, [availableModeCategories, modeFilter])

  useEffect(() => {
    const el = modeFilterRef.current
    if (!el) {
      setModeScrollCue((prev) =>
        prev.left || prev.right ? { left: false, right: false } : prev,
      )
      return
    }
    const sync = () => {
      const maxScroll = el.scrollWidth - el.clientWidth
      const nextLeft = el.scrollLeft > 4
      const nextRight = maxScroll - el.scrollLeft > 4
      setModeScrollCue((prev) =>
        prev.left === nextLeft && prev.right === nextRight
          ? prev
          : { left: nextLeft, right: nextRight },
      )
    }
    sync()
    el.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync, { passive: true })
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(sync)
      ro.observe(el)
    }
    return () => {
      el.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      ro?.disconnect()
    }
  }, [availableModeCategories, lang])

  const filteredCharts = useMemo(() => {
    const subset =
      modeFilter === 'all'
        ? charts
        : charts.filter((c) => getChartModeCategory(c).key === modeFilter)
    return [...subset].sort(compareChartsByModeCategory)
  }, [charts, modeFilter])

  usePageAmbient({
    imageUrl: info?.cover ? coverUrl(info.cover) : undefined,
    mode: activeModeCategory ? activeModeCategory.mode : availableModeCategories[0]?.mode,
  })

  const handleCopyId = async () => {
    if (!songId) return
    const text = `s${songId}`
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

  const displayTitle = info?.titleOrg || info?.title || t('song.placeholder.title')
  const displayArtist = info?.artistOrg || info?.artist || t('song.placeholder.artist')
  const hasSecondary = Boolean(info?.titleOrg || info?.artistOrg)

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <BackLink fallback="/all_chart" fallbackLabel={t('nav.charts')} />
          {songId && canEditSong && (
            <div className="detail-crumb-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Link href={`/song/${songId}/edit`} className="btn-white btn-sm">
                {t('song.edit.open')}
              </Link>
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
                  {songId && (
                    <button
                      type="button"
                      className="pill-tag is-ink is-clickable mono"
                      onClick={handleCopyId}
                      title={ct(lang, 'song.copyId')}
                    >
                      s{songId}
                    </button>
                  )}
                  <span className="pill-tag mono num">
                    {formatDuration(info?.length)}
                  </span>
                  <span className="pill-tag mono num">
                    {info?.bpm ? `${info.bpm} BPM` : 'BPM —'}
                  </span>
                </div>
              </div>
            </div>

            <div className="detail-hero-body is-single">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {loadingInfo ? (
                  <>
                    <div className="skel-block" style={{ inlineSize: '48%', blockSize: 28 }} />
                    <div className="skel-block" style={{ inlineSize: '32%', blockSize: 16 }} />
                  </>
                ) : (
                  <>
                    <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)' }}>{displayTitle}</h1>
                    <p style={{ fontSize: 15, color: 'var(--ink-500)' }}>{displayArtist}</p>
                    {hasSecondary && (
                      <p style={{ fontSize: 13, color: 'var(--ink-400)' }}>
                        {info?.title ?? ''}
                        {info?.artist ? ` — ${info.artist}` : ''}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Charts List / Grid Section */}
      <section className="section-block">
        <div className="section-bar">
          <h2>
            {t('song.charts.title')} ({filteredCharts.length})
          </h2>

          <div className={`song-charts-toolbar${availableModeCategories.length > 1 ? ' has-mode-filters' : ''}`}>
            {availableModeCategories.length > 1 && (
              <>
                <div className="mobile-folded-filters">
                  <DockFilterMenu<string>
                    value={modeFilter}
                    options={modeMenuOptions}
                    ariaLabel={t('charts.filter.mode')}
                    triggerIcon={
                      activeModeCategory ? (
                        <ModeIcon mode={activeModeCategory.mode} size={14} />
                      ) : undefined
                    }
                    triggerLabel={activeModeLabel}
                    open={mobileModeMenuOpen}
                    dockVisible
                    layout={availableModeCategories.length >= 4 ? 'grid2' : 'single'}
                    align="start"
                    portal
                    className={`is-inline${modeFilter !== 'all' ? ' is-filtered' : ''}`}
                    onOpen={openMobileModeMenu}
                    onClose={closeMobileModeMenu}
                    onSelect={(val) => setModeFilter(val)}
                  />
                </div>
                <div
                  ref={modeFilterRef}
                  className={`song-mode-filter-group desktop-expanded-filters${modeScrollCue.left ? ' has-scroll-left' : ''}${modeScrollCue.right ? ' has-scroll-right' : ''}`}
                >
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={modeFilter === 'all'}
                    onClick={() => setModeFilter('all')}
                  >
                    {t('charts.mode.all')}
                  </button>
                  {availableModeCategories.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      className="chip"
                      aria-pressed={modeFilter === cat.key}
                      onClick={() => setModeFilter(cat.key)}
                    >
                      <ModeIcon mode={cat.mode} size={14} />
                      {cat.label}
                    </button>
                  ))}
                </div>
                <span className="adv-filter-sep desktop-expanded-filters" aria-hidden="true" />
              </>
            )}

            <div className="song-view-toggle-group">
              <button
                type="button"
                className="chip"
                aria-pressed={chartView === 'grid'}
                onClick={() => setChartView('grid')}
              >
                {t('song.charts.view.grid')}
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={chartView === 'list'}
                onClick={() => setChartView('list')}
              >
                {t('song.charts.view.list')}
              </button>
            </div>
          </div>
        </div>

        {chartsError && <div className="clarity-notice is-error">{chartsError}</div>}

        {chartView === 'grid' ? (
          loadingCharts ? (
            <BeatmapSkeletonGrid count={4} />
          ) : filteredCharts.length === 0 ? (
            <div className="empty-state">
              <p>{t('song.charts.empty')}</p>
            </div>
          ) : (
            <div className="beatmap-grid stagger-list">
              {filteredCharts.map((c) => (
                <SongChartHoverCard
                  key={c.cid}
                  chart={c}
                  songBpm={info?.bpm}
                  isOpen={openHoverCid === c.cid}
                  onRequestOpen={handleRequestOpenHover}
                  onRequestClose={handleRequestCloseHover}
                  formatDate={formatDate}
                />
              ))}
            </div>
          )
        ) : (
          <div className="table-scroll song-charts-list-wrap">
            <table className="clarity-spaced-table song-charts-list-table">
              <thead>
                <tr>
                  <th data-col="mode" style={{ inlineSize: 108 }}>{t('song.charts.table.mode')}</th>
                  <th data-col="version">{t('song.charts.table.title')}</th>
                  <th data-col="status" style={{ inlineSize: 100 }}>{t('song.charts.table.type')}</th>
                  <th data-col="hot" className="is-num" style={{ inlineSize: 84 }}>{t('song.charts.table.hot')}</th>
                  <th data-col="creator" style={{ inlineSize: 204 }}>{t('song.charts.table.creator')}</th>
                  <th data-col="updated" className="is-num" style={{ inlineSize: 120 }}>{t('song.charts.table.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {loadingCharts ? (
                  <TableSkeletonRows rows={4} cols={6} />
                ) : filteredCharts.length === 0 ? (
                  <tr className="song-charts-empty-row">
                    <td colSpan={6} style={{ textAlign: 'center', padding: 24, borderRadius: 16 }}>
                      {t('song.charts.empty')}
                    </td>
                  </tr>
                ) : (
                  filteredCharts.map((c) => {
                    const badge = chartTypeBadge(c.type)
                    const creatorAvatar = c.avatar
                      ? avatarUrl(c.avatar, c.uid || c.creator)
                      : c.uid
                        ? avatarUidUrl(c.uid)
                        : undefined
                    const levelVal =
                      typeof c.level === 'number' && Number.isFinite(c.level) && c.level > 0
                        ? c.level
                        : undefined
                    return (
                      <tr
                        key={c.cid}
                        className="is-clickable-row"
                        onClick={(ev) => handleInteractiveRowClick(ev, `/chart/${c.cid}`, navigate)}
                      >
                        <td data-col="mode">
                          <span className="pill-tag">
                            <ModeIcon mode={c.mode} size={12} />
                            {formatChartModeLabel(c)}
                          </span>
                        </td>
                        <td data-col="version">
                          <div className="song-table-ver-cell">
                            <Link
                              href={`/chart/${c.cid}`}
                              className="song-table-ver-link"
                              title={c.version || t('song.charts.untitled')}
                            >
                              {c.version || t('song.charts.untitled')}
                            </Link>
                            {levelVal !== undefined && (
                              <span className="song-chart-lv num">Lv.{levelVal}</span>
                            )}
                          </div>
                        </td>
                        <td data-col="status">
                          <span className={badge?.className ?? 'pill-tag'}>
                            {badge ? badge.label : t('song.charts.type.unknown', { value: c.type ?? '-' })}
                          </span>
                        </td>
                        <td data-col="hot" className="is-num num">{c.hot ?? '—'}</td>
                        <td data-col="creator">
                          <div className="table-player-cell">
                            <AvatarImage
                              src={creatorAvatar}
                              seed={c.uid || c.creator}
                              alt={c.creator || ''}
                              className="avatar-img avatar-xs"
                              width={24}
                              height={24}
                              loading="lazy"
                            />
                            {c.uid ? (
                              <Link href={`/player/${c.uid}`} style={{ color: 'var(--ink-700)', fontWeight: 500 }}>
                                {c.creator || `UID ${c.uid}`}
                              </Link>
                            ) : (
                              <span>{c.creator || t('song.charts.creatorUnknown')}</span>
                            )}
                          </div>
                        </td>
                        <td data-col="updated" className="is-num table-time-cell num">{formatDate(c.time)}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Embedded Song Wiki */}
      {songId && (
        <section className="section-block">
          <div className="section-bar">
            <h2>{t('song.wiki.title')}</h2>
            <Link href={`/wiki/?sid=${songId}`} className="btn-ghost">
              {t('song.wiki.viewFull')} →
            </Link>
          </div>
          <WikiViewer sid={songId} emptyText={t('song.wiki.empty')} />
        </section>
      )}
    </>
  )
}

export default SongPage
