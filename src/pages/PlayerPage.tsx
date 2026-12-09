import { useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchPlayerAchievements,
  fetchPlayerActivity,
  fetchPlayerAllRank,
  fetchPlayerCharts,
  fetchPlayerInfo,
  fetchPlayerLabels,
  type RespPlayerAchieveItem,
  type RespPlayerActivityItem,
  type RespPlayerAllRankItem,
  type RespPlayerChartItem,
  type RespPlayerInfoData,
  type RespPlayerLabelItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import {
  achieveCoverUrl,
  avatarUrl,
  coverUrl,
  modeLabel,
  playerBannerUrl,
  playerLabelUrl,
} from '../utils/formatters'
import { regionMap } from '../utils/profile'
import { ct } from '../utils/clarityText'
import AvatarImage from '../components/AvatarImage'
import WikiViewer from '../components/WikiViewer'
import ClarityDialog from '../components/ClarityDialog'
import { BeatmapSkeletonGrid } from '../components/Skeletons'

type PlayerTab = 'activity' | 'charts' | 'rank' | 'collection' | 'wiki'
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

const parsePlayerId = (pathname: string, search: string): number | undefined => {
  const achMatch = pathname.match(/\/accounts\/user\/achieve\/(\d+)/)
  if (achMatch) return Number(achMatch[1])
  const match = pathname.match(/(?:\/player\/|\/accounts\/user\/)(\d+)/)
  if (match) return Number(match[1])
  const uid = new URLSearchParams(search).get('uid')
  if (!uid) return undefined
  const num = Number(uid)
  return Number.isFinite(num) ? num : undefined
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
  9: 'Organization',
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
  let age = now.getFullYear() - d.getFullYear()
  const monthDiff = now.getMonth() - d.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d.getDate())) {
    age -= 1
  }
  return age >= 0 ? age : undefined
}

export function PlayerPage() {
  const { lang, t } = useI18n()
  const { location } = useRouter()
  const { isLoggedIn, uid: sessionUid } = useAuth()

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
  const [bannerBroken, setBannerBroken] = useState(false)
  const [bannerLightboxOpen, setBannerLightboxOpen] = useState(false)

  const [activities, setActivities] = useState<RespPlayerActivityItem[]>([])
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')

  const [charts, setCharts] = useState<RespPlayerChartItem[]>([])
  const [chartLoading, setChartLoading] = useState(false)
  const [chartError, setChartError] = useState('')

  const [ranks, setRanks] = useState<RespPlayerAllRankItem[]>([])
  const [rankLoading, setRankLoading] = useState(false)
  const [rankError, setRankError] = useState('')

  const [labels, setLabels] = useState<RespPlayerLabelItem[]>([])
  const [labelOffset, setLabelOffset] = useState(0)
  const [labelAnimate, setLabelAnimate] = useState(true)
  const [labelExpanded, setLabelExpanded] = useState(false)
  const [selectedLabel, setSelectedLabel] = useState<RespPlayerLabelItem | null>(null)
  const [renderedLabel, setRenderedLabel] = useState<RespPlayerLabelItem | null>(null)

  const [achievements, setAchievements] = useState<NormalizedAchieve[]>([])
  const [achieveLoading, setAchieveLoading] = useState(false)
  const [collectionFilter, setCollectionFilter] = useState<CollectionFilter>('all')
  const [selectedAchieve, setSelectedAchieve] = useState<NormalizedAchieve | null>(null)
  const [renderedAchieve, setRenderedAchieve] = useState<NormalizedAchieve | null>(null)

  const [activeTab, setActiveTab] = useState<PlayerTab>(() =>
    openedViaAchieveRoute ? 'collection' : 'activity'
  )
  const initialTabApplied = useRef(false)
  const tabsSectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    initialTabApplied.current = false
    setLabelOffset(0)
    setLabelExpanded(false)
    setBannerBroken(false)
    setBannerLightboxOpen(false)
    setCollectionFilter('all')
    if (openedViaAchieveRoute) {
      setActiveTab('collection')
      initialTabApplied.current = true
    }

    if (!playerId || Number.isNaN(playerId)) {
      setInfoError(t('player.error.missingId'))
      setInfo(undefined)
      setActivities([])
      setCharts([])
      setRanks([])
      setLabels([])
      setAchievements([])
      return
    }

    let cancelled = false
    setInfoLoading(true)
    setActivityLoading(true)
    setChartLoading(true)
    setRankLoading(true)
    setAchieveLoading(true)
    setInfoError('')
    setActivityError('')
    setChartError('')
    setRankError('')

    fetchPlayerInfo({ uid: playerId })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setInfoError(t('player.error.info'))
          setInfo(undefined)
          return
        }
        const raw = resp.data ?? (resp as unknown as RespPlayerInfoData)
        setInfo({ ...raw, uid: raw.uid ?? playerId })
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setInfoError(t('player.error.info'))
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false)
      })

    fetchPlayerLabels({ uid: playerId })
      .then((resp) => {
        if (!cancelled) setLabels(resp.code === 0 ? (resp.data ?? []) : [])
      })
      .catch(() => {
        if (!cancelled) setLabels([])
      })

    fetchPlayerAchievements({ uid: playerId })
      .then((resp) => {
        if (cancelled) return
        const rawList = resp.code === 0
          ? (resp.data?.list ?? resp.data?.achievements ?? [])
          : []
        setAchievements(normalizeAchievements(rawList))
      })
      .catch(() => {
        if (!cancelled) setAchievements([])
      })
      .finally(() => {
        if (!cancelled) setAchieveLoading(false)
      })

    fetchPlayerActivity({ uid: playerId })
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
        console.error(err)
        if (!cancelled) setActivityError(t('player.error.activity'))
      })
      .finally(() => {
        if (!cancelled) setActivityLoading(false)
      })

    fetchPlayerCharts({ uid: playerId })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setChartError(t('player.error.charts'))
          setCharts([])
        } else {
          setCharts(resp.data ?? [])
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setChartError(t('player.error.charts'))
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false)
      })

    fetchPlayerAllRank({ uid: playerId })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setRankError(t('player.error.rank'))
          setRanks([])
        } else {
          setRanks(resp.data ?? [])
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setRankError(t('player.error.rank'))
      })
      .finally(() => {
        if (!cancelled) setRankLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [openedViaAchieveRoute, playerId, t])

  useEffect(() => {
    if (initialTabApplied.current || info?.tab === undefined) return
    initialTabApplied.current = true
    const tabMap: Record<number, PlayerTab> = {
      0: 'activity',
      1: 'rank',
      2: 'charts',
      3: 'wiki',
    }
    if (tabMap[info.tab]) {
      setActiveTab(tabMap[info.tab])
    }
  }, [info?.tab])

  useEffect(() => {
    if (labels.length <= 4 || labelExpanded) return
    const timer = window.setInterval(() => {
      setLabelOffset((prev) => {
        const next = prev + 1
        if (next >= labels.length) {
          setLabelAnimate(false)
          window.setTimeout(() => setLabelAnimate(true), 40)
          return 0
        }
        return next
      })
    }, 2000)
    return () => window.clearInterval(timer)
  }, [labelExpanded, labels.length])

  const formatDuration = (seconds?: number) => {
    if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
      return t('player.time.zero')
    }
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    const parts: string[] = []
    if (days > 0) parts.push(t('player.time.days', { value: days }))
    if (hours > 0) parts.push(t('player.time.hours', { value: hours }))
    if (mins > 0 || (days === 0 && hours === 0)) parts.push(t('player.time.minutes', { value: mins }))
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

  const jumpToCollection = (filter: CollectionFilter = 'all') => {
    setCollectionFilter(filter)
    setActiveTab('collection')
    window.requestAnimationFrame(() => {
      tabsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const canEditProfile = Boolean(isLoggedIn && playerId && sessionUid === playerId)
  const displayName = info?.name || info?.username || t('player.placeholder.name')
  const groupBadges = useMemo(() => getGroupBadges(info), [info])
  const bannerSrc = useMemo(
    () => playerBannerUrl(info?.banner ?? info?.banner_url ?? info?.bannerUrl),
    [info?.banner, info?.bannerUrl, info?.banner_url]
  )
  const hasBanner = Boolean(bannerSrc && !bannerBroken)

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

  const lastPlayValue = info?.lastPlay ?? info?.last_play
  const playTimeValue = info?.playTime ?? info?.play_time
  const playedTimeValue = info?.playedTime ?? info?.played_time
  const goldIncomeValue = info?.goldD ?? info?.gold_d
  const areaValue = info?.area ?? info?.country
  const stableChartsValue = info?.stableCharts ?? info?.stableCount ?? info?.count_2
  const unstableChartsValue = info?.unstableCharts ?? info?.unstableCount ?? info?.count_1
  const chartSlotValue = info?.chartSlot ?? info?.slot ?? info?.count_0

  const joinedDate = toDateValue(info?.regtime)
  const lastPlayDate = toDateValue(lastPlayValue)
  const ageVal = formatAge(info?.birth)

  const chartKeyword = info?.username || displayName

  return (
    <>
      <section className="page-head" style={{ gap: 14 }}>
        <div className="detail-crumb-row">
          <Link href="/page/all/player" className="btn-ghost">
            ← {t('nav.players')}
          </Link>
          {playerId && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
              UID {playerId}
            </span>
          )}
        </div>

        {infoError ? (
          <div className="clarity-notice is-error">{infoError}</div>
        ) : (
          <div className={`surface-sheet player-hero-card${hasBanner ? ' has-banner' : ''}`}>
            {hasBanner && bannerSrc && (
              <button
                type="button"
                className="player-hero-banner"
                onClick={() => setBannerLightboxOpen(true)}
                aria-label={ct(lang, 'player.banner.preview')}
              >
                <img
                  src={bannerSrc}
                  alt={`${displayName} banner`}
                  referrerPolicy="no-referrer"
                  onError={() => setBannerBroken(true)}
                />
                <span className="player-hero-banner-fade" aria-hidden="true" />
              </button>
            )}

            <div className="player-hero-content">
              <div className="player-hero-top">
                <div className="player-identity">
                  <div className={`player-avatar-wrap${hasBanner ? ' has-banner' : ''}`}>
                    <AvatarImage
                      src={avatarUrl(info?.avatar, playerId ?? info?.uid)}
                      seed={playerId ?? info?.uid}
                      alt={displayName}
                      className="avatar-img avatar-xl"
                      width={72}
                      height={72}
                    />
                  </div>
                  <div style={{ minInlineSize: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {groupBadges.map((badge) => (
                        <span key={badge} className="pill-tag is-ink">
                          {badge}
                        </span>
                      ))}
                      {playerId && <span className="pill-tag mono">UID {playerId}</span>}
                    </div>
                    {infoLoading ? (
                      <div className="skel-block" style={{ inlineSize: 180, blockSize: 28, marginBlockStart: 8 }} />
                    ) : (
                      <>
                        <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)', marginBlockStart: 6 }}>
                          {displayName}
                        </h1>
                        {info?.sign && (
                          <p style={{ fontSize: 13.5, color: 'var(--ink-500)', marginBlockStart: 4 }}>
                            {info.sign}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {canEditProfile && (
                  <Link href="/accounts/config/profile" className="btn-white btn-sm">
                    {t('player.edit.open')}
                  </Link>
                )}
              </div>

              {!infoLoading && info && (
                <div className="player-meta-strip">
                  <div className="player-meta-item">
                    <span>{t('player.profile.joinedLabel')}</span>
                    <strong className="num">
                      {joinedDate ? joinedDate.toLocaleDateString() : t('player.profile.unknown')}
                    </strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.lastPlayLabel')}</span>
                    <strong className="num">
                      {lastPlayDate ? lastPlayDate.toLocaleDateString() : t('player.profile.lastPlay.never')}
                    </strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.playTimeLabel')}</span>
                    <strong className="num">{formatDuration(playTimeValue)}</strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.genderLabel')}</span>
                    <strong>{formatGender(info.gender)}</strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.ageLabel')}</span>
                    <strong className="num">{ageVal !== undefined ? ageVal : t('player.profile.unknown')}</strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.locationLabel')}</span>
                    <strong>{formatRegion(areaValue)}</strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.goldLabel')}</span>
                    <strong className="num">
                      {new Intl.NumberFormat(lang).format(info.gold ?? 0)}
                    </strong>
                  </div>
                  {Boolean(goldIncomeValue) && (
                    <div className="player-meta-item">
                      <span>{t('player.profile.incomeLabel')}</span>
                      <strong className="num">
                        {new Intl.NumberFormat(lang).format(goldIncomeValue ?? 0)}
                      </strong>
                    </div>
                  )}
                  {Boolean(playedTimeValue) && (
                    <div className="player-meta-item">
                      <span>{t('player.profile.chartsPlayedLabel')}</span>
                      <strong className="num">{formatDuration(playedTimeValue)}</strong>
                    </div>
                  )}
                  <div className="player-meta-item">
                    <span>{t('player.profile.stableChartsLabel')}</span>
                    <strong className="num">{stableChartsValue ?? 0}</strong>
                  </div>
                  <div className="player-meta-item">
                    <span>{t('player.profile.unstableChartsLabel')}</span>
                    <strong className="num">{unstableChartsValue ?? 0}</strong>
                  </div>
                  {chartSlotValue !== undefined && chartSlotValue !== null && (
                    <div className="player-meta-item">
                      <span>{t('player.profile.chartSlotLabel')}</span>
                      <strong className="num">{chartSlotValue}</strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Compact Achievements & Collection Preview Strip */}
      {!achieveLoading && achievements.length > 0 && (
        <section className="section-block">
          <div className="section-bar">
            <h2>
              {ct(lang, 'player.achieve.title')}
              <span className="section-count-num num">({achievements.length})</span>
            </h2>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => jumpToCollection('all')}
            >
              {ct(lang, 'player.achieve.viewAll')} →
            </button>
          </div>
          <div className="ach-preview-row">
            {achievements.slice(0, 12).map((item) => (
              <button
                key={item.key}
                type="button"
                className="ach-preview-tile"
                title={item.desc ? `${item.name} · ${item.desc}` : item.name}
                onClick={() => openAchieveModal(item)}
              >
                <img
                  src={item.cover}
                  alt={item.name}
                  width={54}
                  height={54}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
                {item.count > 1 && <span className="ach-mini-count num">×{item.count}</span>}
              </button>
            ))}
            {achievements.length > 12 && (
              <button
                type="button"
                className="ach-preview-more num"
                onClick={() => jumpToCollection('all')}
              >
                +{achievements.length - 12}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Player Labels / Badges & Collector Plates Carousel */}
      {labels.length > 0 && (
        <section className="section-block">
          <div className="section-bar">
            <h2>
              {ct(lang, 'player.badges.title')}
              <span className="section-count-num num">({labels.length})</span>
            </h2>
            {labels.length > 4 && (
              <button
                type="button"
                className="btn-ghost"
                aria-expanded={labelExpanded}
                onClick={() => {
                  if (labelExpanded) {
                    setLabelOffset(0)
                    setLabelAnimate(false)
                    setLabelExpanded(false)
                    window.setTimeout(() => setLabelAnimate(true), 40)
                  } else {
                    setLabelExpanded(true)
                  }
                }}
              >
                {labelExpanded
                  ? ct(lang, 'player.badges.collapse')
                  : ct(lang, 'player.badges.expand')}
              </button>
            )}
          </div>
          <div className="label-viewport">
            <div
              className={`label-track${labelAnimate ? ' is-animated' : ''}${labelExpanded ? ' is-expanded' : ''}`}
              style={{
                transform: labelExpanded ? undefined : `translateX(-${labelOffset * LABEL_STEP}px)`,
              }}
            >
              {labels.map((item, idx) => (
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
      )}

      {/* Profile Tabs */}
      <section className="section-block" ref={tabsSectionRef}>
        <div className="subtabs-line">
          <div className="subtabs-row" role="tablist">
            {(
              [
                ['activity', t('player.tab.activity')],
                ['charts', t('player.tab.charts')],
                ['rank', t('player.tab.rank')],
                [
                  'collection',
                  achievements.length > 0
                    ? `${ct(lang, 'player.tab.collection')} (${achievements.length})`
                    : ct(lang, 'player.tab.collection'),
                ],
                ['wiki', t('player.tab.wiki')],
              ] as Array<[PlayerTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                className="subtab"
                aria-selected={activeTab === tabId}
                onClick={() => setActiveTab(tabId)}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'wiki' && playerId && (
            <Link href={`/wiki/?touid=${playerId}`} className="btn-ghost" style={{ paddingBlockEnd: 10 }}>
              {t('player.wikiLink')} →
            </Link>
          )}
        </div>

        {/* Tab 1: Activity */}
        {activeTab === 'activity' && (
          <>
            {activityError && <div className="clarity-notice is-error">{activityError}</div>}
            {activityLoading ? (
              <div className="surface-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="skel-block" style={{ inlineSize: '65%', blockSize: 15 }} />
                <div className="skel-block" style={{ inlineSize: '50%', blockSize: 15 }} />
              </div>
            ) : activities.length === 0 ? (
              <div className="empty-state">
                <p>{t('player.activity.empty')}</p>
              </div>
            ) : (
              <div className="topic-stack">
                {activities.map((item, idx) => {
                  const titleText = item.msg || item.text || t('player.activity.unknown')
                  const timeText = item.time
                    ? new Date(item.time * 1000).toLocaleString()
                    : ''
                  return (
                    <div key={`${item.time ?? 0}-${idx}`} className="topic-card">
                      <div style={{ minInlineSize: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {item.type && <span className="pill-tag">{item.type}</span>}
                          <strong style={{ fontSize: 14, color: 'var(--ink-900)' }}>
                            {titleText}
                          </strong>
                        </div>
                        {item.desc && item.desc !== titleText && (
                          <p style={{ fontSize: 12.5, color: 'var(--ink-500)', marginBlockStart: 4 }}>
                            {item.desc}
                          </p>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 'none' }}>
                        {timeText && (
                          <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                            {timeText}
                          </span>
                        )}
                        {item.link && (
                          <Link href={item.link} className="btn-ghost">
                            →
                          </Link>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* Tab 2: Charts */}
        {activeTab === 'charts' && (
          <>
            {chartError && <div className="clarity-notice is-error">{chartError}</div>}
            {chartLoading ? (
              <BeatmapSkeletonGrid count={6} />
            ) : charts.length === 0 ? (
              <div className="empty-state">
                <p>{t('player.charts.empty')}</p>
              </div>
            ) : (
              <>
                <div className="beatmap-grid stagger-list">
                  {charts.map((c) => (
                    <Link
                      key={c.cid}
                      href={`/chart/${c.cid}`}
                      className="bm-card stagger-item"
                    >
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
                        <div className="bm-title">
                          {c.title || t('player.charts.untitled')}
                        </div>
                        <div className="bm-sub">
                          {c.artist || t('player.charts.unknown')}
                        </div>
                        <div className="bm-meta">
                          <span className="pill-tag">{modeLabel(c.mode)}</span>
                          {c.version && <span className="bm-meta-num">{c.version}</span>}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
                {charts.length === 15 && (
                  <div className="load-more-bar">
                    <Link
                      href={
                        chartKeyword
                          ? `/all_chart?word=${encodeURIComponent(chartKeyword)}`
                          : '/all_chart'
                      }
                      className="btn-white btn-sm"
                    >
                      {t('player.charts.viewAll')} →
                    </Link>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Tab 3: All-Rank */}
        {activeTab === 'rank' && (
          <>
            {rankError && <div className="clarity-notice is-error">{rankError}</div>}
            {rankLoading ? (
              <div className="all-rank-grid">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="all-rank-card">
                    <div className="skel-block" style={{ inlineSize: 64, blockSize: 20 }} />
                    <div className="skel-block" style={{ inlineSize: '70%', blockSize: 24 }} />
                  </div>
                ))}
              </div>
            ) : ranks.length === 0 ? (
              <div className="empty-state">
                <p>{t('player.rank.empty')}</p>
              </div>
            ) : (
              <div className="all-rank-grid">
                {ranks.map((r, idx) => {
                  const hasRank = r.gradeRank !== undefined || r.rank !== undefined
                  return (
                    <div key={`${r.mode ?? idx}-${idx}`} className="all-rank-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="pill-tag is-ink">{modeLabel(r.mode)}</span>
                        {r.level !== undefined && (
                          <span className="mono num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                            Lv.{r.level}
                          </span>
                        )}
                      </div>
                      <div className="num" style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700 }}>
                        {hasRank
                          ? `#${r.gradeRank ?? '—'} / #${r.rank ?? '—'}`
                          : t('player.rank.unknown')}
                      </div>
                      <div style={{ display: 'flex', gap: 14, fontSize: 12.5, color: 'var(--ink-500)' }} className="num">
                        {r.acc !== undefined && <span>Acc {r.acc.toFixed(2)}%</span>}
                        {r.combo !== undefined && <span>Combo {r.combo.toLocaleString()}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* Tab 4: Achievements & Collection (Milestones, Event Collectibles, Puzzles) */}
        {activeTab === 'collection' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  ['all', `${ct(lang, 'player.achieve.all')} (${achievements.length})`],
                  ['milestones', `${ct(lang, 'player.achieve.milestones')} (${milestoneAchieves.length})`],
                  ['events', `${ct(lang, 'player.achieve.events')} (${eventAchieves.length})`],
                  ['puzzle', ct(lang, 'player.achieve.puzzle')],
                ] as Array<[CollectionFilter, string]>
              ).map(([filterId, label]) => (
                <button
                  key={filterId}
                  type="button"
                  className="chip"
                  aria-pressed={collectionFilter === filterId}
                  onClick={() => setCollectionFilter(filterId)}
                >
                  {label}
                </button>
              ))}
            </div>

            {collectionFilter === 'puzzle' ? (
              <div className="empty-state" style={{ gap: 10 }}>
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: 16, color: 'var(--ink-900)' }}>
                  {ct(lang, 'player.puzzle.title')}
                </strong>
                <p style={{ maxInlineSize: '58ch', lineHeight: 1.7 }}>
                  {ct(lang, 'player.puzzle.notice')}
                </p>
                <Link href="/wiki/2247" className="btn-white btn-sm" style={{ marginBlockStart: 4 }}>
                  {ct(lang, 'player.puzzle.wikiLink')}
                </Link>
              </div>
            ) : achieveLoading ? (
              <div className="ach-grid">
                {[1, 2, 3, 4, 5, 6].map((k) => (
                  <div key={k} className="ach-card" style={{ pointerEvents: 'none' }}>
                    <div className="skel-block" style={{ inlineSize: 60, blockSize: 60, borderRadius: 14 }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="skel-block" style={{ inlineSize: '65%', blockSize: 14 }} />
                      <div className="skel-block" style={{ inlineSize: '45%', blockSize: 12 }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredAchieves.length === 0 ? (
              <div className="empty-state">
                <p>{ct(lang, 'player.achieve.empty')}</p>
              </div>
            ) : (
              <div className="ach-grid">
                {filteredAchieves.map((item) => {
                  const unlockedDate = toDateValue(item.time)
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className="ach-card"
                      onClick={() => openAchieveModal(item)}
                    >
                      <div className="ach-card-thumb">
                        <img
                          src={item.cover}
                          alt={item.name}
                          width={64}
                          height={64}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                        {item.count > 1 && (
                          <span className="ach-mini-count num">×{item.count}</span>
                        )}
                      </div>
                      <div className="ach-card-body">
                        <div className="ach-card-title">{item.name}</div>
                        <div className="ach-card-desc">
                          {item.desc || ct(lang, 'player.achieve.noDesc')}
                        </div>
                        <div className="ach-card-meta">
                          <span className="pill-tag">{achieveTypeLabel(item.type)}</span>
                          {unlockedDate && (
                            <span className="num" style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>
                              {unlockedDate.toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 5: Wiki */}
        {activeTab === 'wiki' && playerId && (
          <WikiViewer touid={playerId} passLang emptyText={t('player.wiki.empty')} />
        )}
      </section>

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
                className="circle-pill"
                style={{ inlineSize: 32, blockSize: 32, boxShadow: 'none', background: 'var(--canvas)' }}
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
                style={{ inlineSize: '100%', borderRadius: 16 }}
                referrerPolicy="no-referrer"
              />
            </div>
          </>
        )}
      </ClarityDialog>

      {/* Achievement Detail Dialog */}
      <ClarityDialog
        open={Boolean(selectedAchieve)}
        onClose={() => setSelectedAchieve(null)}
        onExited={() => setRenderedAchieve(null)}
      >
        {renderedAchieve && (
          <>
            <div className="dlg-head">
              <h2>{renderedAchieve.name}</h2>
              <button
                type="button"
                className="circle-pill"
                style={{ inlineSize: 32, blockSize: 32, boxShadow: 'none', background: 'var(--canvas)' }}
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
                  alt={renderedAchieve.name}
                  referrerPolicy="no-referrer"
                />
              </div>
              <p style={{ color: 'var(--ink-700)', fontSize: 14, lineHeight: 1.65 }}>
                {renderedAchieve.desc || ct(lang, 'player.achieve.noDesc')}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill-tag is-ink">{achieveTypeLabel(renderedAchieve.type)}</span>
                {renderedAchieve.count > 1 && (
                  <span className="pill-tag num">×{renderedAchieve.count}</span>
                )}
                {toDateValue(renderedAchieve.time) && (
                  <span className="num" style={{ fontSize: 12.5, color: 'var(--ink-400)', marginInlineStart: 'auto' }}>
                    {ct(lang, 'player.achieve.unlockedAt')} {toDateValue(renderedAchieve.time)?.toLocaleDateString()}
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
                className="circle-pill"
                style={{ inlineSize: 32, blockSize: 32, boxShadow: 'none', background: 'var(--canvas)' }}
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
                style={{ inlineSize: '100%', borderRadius: 16 }}
                referrerPolicy="no-referrer"
              />
              {renderedLabel.count > 1 && (
                <div>
                  <span className="pill-tag is-ink num">×{renderedLabel.count}</span>
                </div>
              )}
            </div>
          </>
        )}
      </ClarityDialog>
    </>
  )
}

export default PlayerPage
