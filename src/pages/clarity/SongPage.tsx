import { useEffect, useMemo, useState } from 'react'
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
import { avatarUidUrl, avatarUrl, chartTypeBadge, coverUrl, modeLabel } from '../../utils/formatters'
import { parsePositiveIntId } from '../../utils/security'
import { handleInteractiveRowClick } from '../../utils/rowClick'
import { ct } from '../../utils/clarityText'
import AvatarImage from '../../components/AvatarImage'
import WikiViewer from '../../components/WikiViewer'
import ModeIcon from '../../components/ModeIcon'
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
  const { isLoggedIn, groups } = useAuth()
  const { toast } = useToast()
  const canEditSong = useMemo(
    () => isLoggedIn && (isEditor(groups) || isPublisher(groups)),
    [isLoggedIn, groups],
  )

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

  const [chartView, setChartView] = useState<'grid' | 'list'>(readViewPref)
  const [modeFilter, setModeFilter] = useState<string>('all')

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

  const availableModes = useMemo(() => {
    const set = new Set<number>()
    charts.forEach((c) => {
      if (c.mode !== undefined && c.mode !== null) set.add(c.mode)
    })
    return Array.from(set).sort((a, b) => a - b)
  }, [charts])

  useEffect(() => {
    if (modeFilter !== 'all' && !availableModes.includes(Number(modeFilter))) {
      setModeFilter('all')
    }
  }, [availableModes, modeFilter])

  const filteredCharts = useMemo(() => {
    if (modeFilter === 'all') return charts
    const target = Number(modeFilter)
    return charts.filter((c) => c.mode === target)
  }, [charts, modeFilter])

  usePageAmbient({
    imageUrl: info?.cover ? coverUrl(info.cover) : undefined,
    mode: modeFilter === 'all' ? availableModes[0] : Number(modeFilter),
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {songId && canEditSong && (
              <Link href={`/song/${songId}/edit`} className="btn-white btn-sm">
                {t('song.edit.open')}
              </Link>
            )}
          </div>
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {availableModes.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={modeFilter === 'all'}
                  onClick={() => setModeFilter('all')}
                >
                  {t('charts.mode.all')}
                </button>
                {availableModes.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="chip"
                    aria-pressed={modeFilter === String(m)}
                    onClick={() => setModeFilter(String(m))}
                  >
                    <ModeIcon mode={m} size={14} />
                    {modeLabel(m)}
                  </button>
                ))}
              </div>
            )}

            <div style={{ display: 'inline-flex', gap: 4 }}>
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
              {filteredCharts.map((c) => {
                const badge = chartTypeBadge(c.type)
                const creatorAvatar = c.avatar
                  ? avatarUrl(c.avatar, c.uid || c.creator)
                  : c.uid
                    ? avatarUidUrl(c.uid)
                    : undefined
                return (
                  <Link
                    key={c.cid}
                    href={`/chart/${c.cid}`}
                    className="song-chart-card stagger-item"
                  >
                    <div className="song-chart-head">
                      <strong className="song-chart-title">
                        {c.version || t('song.charts.untitled')}
                      </strong>
                      <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                        <span className="pill-tag">
                          <ModeIcon mode={c.mode} size={12} />
                          {modeLabel(c.mode)}
                        </span>
                        {badge && (
                          <span className={badge.className}>
                            {badge.label}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="song-chart-foot">
                      <span className="song-creator-inline">
                        <AvatarImage
                          src={creatorAvatar}
                          seed={c.uid || c.creator}
                          alt={c.creator || ''}
                          className="avatar-img avatar-xs"
                          width={24}
                          height={24}
                          loading="lazy"
                        />
                        <span className="song-creator-name">
                          {c.creator
                            ? t('song.charts.creator', { name: c.creator })
                            : t('song.charts.creatorUnknown')}
                        </span>
                      </span>
                      <span className="num" style={{ flex: 'none' }}>{formatDate(c.time)}</span>
                    </div>
                  </Link>
                )
              })}
            </div>
          )
        ) : (
          <div className="table-scroll">
            <table className="clarity-spaced-table" style={{ minInlineSize: 740 }}>
              <thead>
                <tr>
                  <th style={{ inlineSize: 96 }}>{t('song.charts.table.mode')}</th>
                  <th>{t('song.charts.table.title')}</th>
                  <th style={{ inlineSize: 100 }}>{t('song.charts.table.type')}</th>
                  <th className="is-num" style={{ inlineSize: 84 }}>{t('song.charts.table.hot')}</th>
                  <th style={{ inlineSize: 204 }}>{t('song.charts.table.creator')}</th>
                  <th className="is-num" style={{ inlineSize: 120 }}>{t('song.charts.table.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {loadingCharts ? (
                  <TableSkeletonRows rows={4} cols={6} />
                ) : filteredCharts.length === 0 ? (
                  <tr>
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
                    return (
                      <tr
                        key={c.cid}
                        className="is-clickable-row"
                        onClick={(ev) => handleInteractiveRowClick(ev, `/chart/${c.cid}`, navigate)}
                      >
                        <td>
                          <span className="pill-tag">
                            <ModeIcon mode={c.mode} size={12} />
                            {modeLabel(c.mode)}
                          </span>
                        </td>
                        <td>
                          <Link
                            href={`/chart/${c.cid}`}
                            style={{ fontWeight: 600, color: 'var(--ink-900)' }}
                          >
                            {c.version || t('song.charts.untitled')}
                          </Link>
                        </td>
                        <td>
                          <span className={badge?.className ?? 'pill-tag'}>
                            {badge ? badge.label : t('song.charts.type.unknown', { value: c.type ?? '-' })}
                          </span>
                        </td>
                        <td className="is-num num">{c.hot ?? '—'}</td>
                        <td>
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
                        <td className="is-num table-time-cell num">{formatDate(c.time)}</td>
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
