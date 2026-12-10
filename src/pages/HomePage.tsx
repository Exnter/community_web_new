import { useEffect, useMemo, useState } from 'react'
import {
  fetchBasicInfo,
  fetchStoreEvents,
  fetchStoreList,
  type RespStoreEventItem,
} from '../network/api'
import { useI18n } from '../i18n'
import { Link } from '../context/RouterContext'
import { coverUrl, modeLabel, modeLabelsFromMask } from '../utils/formatters'
import { buildEventStatus, parseEventDate } from '../utils/events'
import { sanitizeHref } from '../utils/security'
import { ct } from '../utils/clarityText'
import type { MapItem, NewsItem } from '../types/content'
import ModeIcon from '../components/ModeIcon'
import { BeatmapSkeletonGrid, CardSkeletonGrid3 } from '../components/Skeletons'

type VisualNewsCard = {
  key: string
  title: string
  link: string
  image: string
  pill: string
  meta: string
  badge?: string
  summary?: string
}

const normalizeTitle = (str?: string) =>
  (str ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '')

const formatNewsDate = (ts?: number) => {
  if (!ts) return ''
  const date = new Date(ts < 1_000_000_000_000 ? ts * 1000 : ts)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString()
}

const formatEventDate = (val?: string | number) => {
  const d = parseEventDate(val)
  return d ? d.toLocaleDateString() : ''
}

const FALLBACK_ART_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E8EEF7"/><stop offset="100%" stop-color="#F0F2F6"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="320" cy="180" r="44" fill="none" stroke="#C5C9D2" stroke-width="4"/><circle cx="320" cy="180" r="8" fill="#9CA1AD"/></svg>'
)}`

export function HomePage() {
  const { lang, t } = useI18n()

  const [rawNews, setRawNews] = useState<NewsItem[]>([])
  const [bannerUrl, setBannerUrl] = useState<string | undefined>()
  const [events, setEvents] = useState<RespStoreEventItem[]>([])
  const [loadingNews, setLoadingNews] = useState(true)
  const [activeLeadIdx, setActiveLeadIdx] = useState(0)
  const [showAllTextNews, setShowAllTextNews] = useState(false)

  const [arrivalItems, setArrivalItems] = useState<MapItem[]>([])
  const [loadingArrivals, setLoadingArrivals] = useState(true)

  const wikiEntry = useMemo<NewsItem>(
    () => ({
      title: t('wiki.testEntry.title'),
      link: '/wiki/2147',
      tag: t('tag.wiki'),
      desc: t('wiki.testEntry.desc'),
    }),
    [t]
  )

  useEffect(() => {
    let cancelled = false

    const loadNewsAndEvents = async () => {
      setLoadingNews(true)
      try {
        const [basicRes, eventsRes] = await Promise.all([
          fetchBasicInfo().catch(() => null),
          fetchStoreEvents({ active: 0, from: 0 }).catch(() => null),
        ])
        if (cancelled) return

        if (basicRes?.code === 0) {
          const mapped: NewsItem[] = (basicRes.news ?? []).map((item) => {
            const safeLink = sanitizeHref(item.link, { allowExternal: true, allowHash: true })
            return {
              title: item.title ?? '',
              link: safeLink?.href ?? '#',
              tag: 'news',
              desc: item.desc,
              time: item.time,
            }
          })
          setRawNews(mapped)
          const firstBanner = basicRes.banner?.find((b) => Boolean(b?.trim()))
          setBannerUrl(firstBanner?.trim())
        } else {
          setRawNews([])
          setBannerUrl(undefined)
        }

        if (eventsRes?.code === 0 && eventsRes.data) {
          setEvents(eventsRes.data)
        } else {
          setEvents([])
        }
      } finally {
        if (!cancelled) setLoadingNews(false)
      }
    }

    const loadArrivals = async () => {
      setLoadingArrivals(true)
      try {
        const res = await fetchStoreList({ from: 0, free: 0 })
        if (cancelled) return
        if (res.code === 0 && res.data) {
          const mapped: MapItem[] = res.data.slice(0, 12).map((item) => {
            const labels = modeLabelsFromMask(item.mode)
            const modeText = labels.length
              ? `${labels.slice(0, 4).join(' / ')}${labels.length > 4 ? ' ...' : ''}`
              : modeLabel(item.mode)
            return {
              title: item.title,
              artist: item.artist,
              mode: modeText,
              modes: labels.length ? labels.slice(0, 3) : [modeLabel(item.mode)],
              cover: coverUrl(item.cover),
              link: `/song/${item.sid}`,
              tags: item.tags,
            }
          })
          setArrivalItems(mapped)
        } else {
          setArrivalItems([])
        }
      } catch (err) {
        console.error(err)
        if (!cancelled) setArrivalItems([])
      } finally {
        if (!cancelled) setLoadingArrivals(false)
      }
    }

    loadNewsAndEvents()
    loadArrivals()
    return () => {
      cancelled = true
    }
  }, [])

  // Build rich visual cards (Lead + 6 visual event/news cards) + remaining compact news items
  const { leadSlides, visualCards, textNews } = useMemo(() => {
    const usedEventIds = new Set<number>()
    const usedLinks = new Set<string>()
    const featuredLeads: VisualNewsCard[] = []
    const gridVisuals: VisualNewsCard[] = []
    const remainingText: NewsItem[] = []

    const findMatchingEvent = (item: NewsItem): RespStoreEventItem | undefined => {
      const wikiMatch = item.link.match(/\/wiki\/(\d+)/)
      const wikiId = wikiMatch ? Number(wikiMatch[1]) : undefined
      if (wikiId) {
        const byWiki = events.find((ev) => ev.wiki === wikiId)
        if (byWiki) return byWiki
      }
      const norm = normalizeTitle(item.title)
      if (!norm) return undefined
      return events.find((ev) => {
        const evNorm = normalizeTitle(ev.name)
        return evNorm && (evNorm === norm || evNorm.includes(norm) || norm.includes(evNorm))
      })
    }

    // 1. Prioritize active events as wide Lead slides (with real event covers)
    const activeEvents = events.filter((ev) => ev.active)
    const orderedEvents = [
      ...activeEvents,
      ...events.filter((ev) => !ev.active),
    ]

    activeEvents.slice(0, 3).forEach((ev) => {
      const matchingNews = rawNews.find((n) => {
        const wm = n.link.match(/\/wiki\/(\d+)/)
        if (wm && ev.wiki && Number(wm[1]) === ev.wiki) return true
        return normalizeTitle(n.title) === normalizeTitle(ev.name)
      })
      const link = matchingNews?.link || (ev.wiki ? `/wiki/${ev.wiki}` : `/score/event?eid=${ev.eid}`)
      const startStr = formatEventDate(ev.start)
      const endStr = formatEventDate(ev.end)
      const status = buildEventStatus(ev.start, ev.end)

      featuredLeads.push({
        key: `lead-ev-${ev.eid}`,
        title: ev.name || matchingNews?.title || t('events.name.untitled'),
        link,
        image: coverUrl(ev.cover),
        pill: startStr && endStr ? `${startStr} — ${endStr}` : t(`events.status.${status}`),
        badge: t(`events.status.${status}`),
        meta: ct(lang, 'home.news.featured'),
        summary: t('events.highlight.desc'),
      })
      usedEventIds.add(ev.eid)
      usedLinks.add(link)
    })

    // Fallback lead if no active events exist: use top recent event or news with image/banner
    if (featuredLeads.length === 0 && orderedEvents[0]) {
      const ev = orderedEvents[0]
      const link = ev.wiki ? `/wiki/${ev.wiki}` : `/score/event?eid=${ev.eid}`
      const status = buildEventStatus(ev.start, ev.end)
      featuredLeads.push({
        key: `lead-ev-${ev.eid}`,
        title: ev.name || t('events.name.untitled'),
        link,
        image: coverUrl(ev.cover),
        pill: t(`events.status.${status}`),
        badge: ct(lang, 'home.news.event'),
        meta: `${formatEventDate(ev.start)} — ${formatEventDate(ev.end)}`,
        summary: t('events.highlight.desc'),
      })
      usedEventIds.add(ev.eid)
      usedLinks.add(link)
    }

    // 2. Build 3-column visual cards: first enrich official news that match an event / http cover / banner,
    //    then fill up to 6 visual cards with recent events (real artwork!)
    rawNews.forEach((item, idx) => {
      if (usedLinks.has(item.link)) return
      const directImg = item.desc?.trim().startsWith('http') ? item.desc.trim() : undefined
      const matchedEv = findMatchingEvent(item)

      if (gridVisuals.length < 6 && (directImg || matchedEv || (item.link === '/wiki/2147' && bannerUrl))) {
        const img = directImg || (matchedEv ? coverUrl(matchedEv.cover) : bannerUrl!)
        const dateStr = formatNewsDate(item.time)
        const evRange = matchedEv
          ? `${formatEventDate(matchedEv.start)} — ${formatEventDate(matchedEv.end)}`
          : ''
        gridVisuals.push({
          key: `news-vis-${idx}-${item.link}`,
          title: item.title || ct(lang, 'home.news.untitled'),
          link: item.link,
          image: img,
          pill: dateStr || (matchedEv ? t(`events.status.${buildEventStatus(matchedEv.start, matchedEv.end)}`) : t('tag.news')),
          meta: matchedEv ? `${ct(lang, 'home.news.event')} · ${evRange}` : t('home.section.news'),
        })
        usedLinks.add(item.link)
        if (matchedEv) usedEventIds.add(matchedEv.eid)
      } else {
        remainingText.push(item)
      }
    })

    // Fill visual grid up to 6 cards (2 crisp rows of 3) with remaining events that have real covers
    for (const ev of orderedEvents) {
      if (gridVisuals.length >= 6) break
      if (usedEventIds.has(ev.eid)) continue
      const link = ev.wiki ? `/wiki/${ev.wiki}` : `/score/event?eid=${ev.eid}`
      if (usedLinks.has(link)) continue
      const status = buildEventStatus(ev.start, ev.end)
      const startStr = formatEventDate(ev.start)
      const endStr = formatEventDate(ev.end)
      gridVisuals.push({
        key: `ev-vis-${ev.eid}`,
        title: ev.name || t('events.name.untitled'),
        link,
        image: coverUrl(ev.cover),
        pill: t(`events.status.${status}`),
        meta: startStr && endStr ? `${startStr} — ${endStr}` : ct(lang, 'home.news.event'),
      })
      usedEventIds.add(ev.eid)
      usedLinks.add(link)
    }

    // Ensure Wiki guide entry is always present if not already shown
    if (!usedLinks.has('/wiki/2147') && !remainingText.some((n) => n.link === '/wiki/2147')) {
      remainingText.unshift(wikiEntry)
    }

    return {
      leadSlides: featuredLeads,
      visualCards: gridVisuals,
      textNews: remainingText,
    }
  }, [bannerUrl, events, lang, rawNews, t, wikiEntry])

  useEffect(() => {
    setActiveLeadIdx(0)
  }, [leadSlides.length])

  useEffect(() => {
    if (leadSlides.length < 2) return
    const timer = window.setInterval(() => {
      setActiveLeadIdx((prev) => (prev + 1) % leadSlides.length)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [leadSlides.length])

  const currentLead = leadSlides[activeLeadIdx]
  const visibleArrivals = arrivalItems.slice(0, 6)
  const visibleTextNews = showAllTextNews ? textNews : textNews.slice(0, 4)

  return (
    <>
      {/* Open Typographic Clarity Hero — No Box, No Clutter */}
      <section className="home-hero" aria-label="Malody V">
        <h1>
          {t('home.hero.title')}{' '}
          <span style={{ color: 'var(--ink-500)', fontWeight: 700 }}>
            {t('home.hero.subtitle')}
          </span>
        </h1>
        <p>{t('home.hero.desc')}</p>
        <div className="home-hero-actions">
          <a
            href="https://store.steampowered.com/app/1512940/Malody_V/"
            target="_blank"
            rel="noreferrer"
            className="btn-ink"
          >
            ↓ {t('home.hero.cta.primary')}
          </a>
          <Link href="/all_chart" className="btn-white">
            {t('nav.charts')} →
          </Link>
          <Link href="/wiki/2147" className="btn-ghost" style={{ paddingInline: 8 }}>
            {t('home.hero.cta.secondary')}
          </Link>
        </div>
        <div className="hero-whisper-meta num">
          <span>
            <b>12,480+</b> {t('home.stats.pages.label')}
          </span>
          <span>
            <b>9,300+</b> {t('home.stats.songs.label')}
          </span>
          <span>
            <b>210k+</b> {t('home.stats.players.label')}
          </span>
        </div>
      </section>

      {/* New Arrivals Section */}
      <section className="section-block" aria-label={t('home.section.newArrival')}>
        <div className="section-bar">
          <h2>{t('home.section.newArrival')}</h2>
          <Link href="/all_chart?type=2" className="btn-ghost">
            {t('home.section.more')}
          </Link>
        </div>

        {loadingArrivals ? (
          <BeatmapSkeletonGrid count={6} />
        ) : visibleArrivals.length === 0 ? (
          <div className="empty-state">
            <p>{t('home.empty.arrival')}</p>
          </div>
        ) : (
          <div className="beatmap-grid stagger-list">
            {visibleArrivals.map((item, idx) => (
              <Link
                key={`${item.link}-${idx}`}
                href={item.link}
                className="bm-card stagger-item"
              >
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
                    {(item.modes && item.modes.length > 0 ? item.modes : [item.mode]).map((m) => (
                      <span key={m} className="pill-tag">
                        <ModeIcon mode={m} size={12} />
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* News, Events & Help Section (1 Wide Lead + 3-Col Visual Event Cards + Compact Announcements) */}
      <section className="section-block" aria-label={t('home.section.news')}>
        <div className="section-bar">
          <h2>{t('home.section.news')}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {leadSlides.length > 1 && (
              <div
                className="news-dot-row"
                role="tablist"
                aria-label={ct(lang, 'home.news.slidesAria')}
              >
                {leadSlides.map((slide, idx) => (
                  <button
                    key={slide.key}
                    type="button"
                    className={`news-dot${idx === activeLeadIdx ? ' is-active' : ''}`}
                    aria-label={ct(lang, 'home.news.slideN').replace('{{index}}', String(idx + 1))}
                    aria-selected={idx === activeLeadIdx}
                    onClick={() => setActiveLeadIdx(idx)}
                  />
                ))}
              </div>
            )}
            <Link href="/score/event" className="btn-ghost">
              {t('nav.events')} →
            </Link>
          </div>
        </div>

        {loadingNews ? (
          <CardSkeletonGrid3 count={3} />
        ) : (
          <>
            {currentLead && (
              <Link href={currentLead.link} className="news-lead">
                <div className="news-lead-media">
                  <img
                    src={currentLead.image}
                    alt={currentLead.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null
                      e.currentTarget.src = FALLBACK_ART_SVG
                    }}
                  />
                  <span className="media-date-pill num">{currentLead.pill}</span>
                </div>
                <div className="news-lead-body">
                  <div>
                    {currentLead.badge && (
                      <span className="pill-tag is-ink" style={{ marginBlockEnd: 10 }}>
                        {currentLead.badge}
                      </span>
                    )}
                    <h3>{currentLead.title}</h3>
                    {currentLead.summary && <p>{currentLead.summary}</p>}
                  </div>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-400)' }}>
                    {currentLead.meta} · {t('home.section.more')}
                  </span>
                </div>
              </Link>
            )}

            {visualCards.length > 0 && (
              <div className="news-grid-3 stagger-list">
                {visualCards.map((card) => (
                  <Link key={card.key} href={card.link} className="news-card stagger-item">
                    <div className="news-card-media">
                      <img
                        src={card.image}
                        alt={card.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.onerror = null
                          e.currentTarget.src = FALLBACK_ART_SVG
                        }}
                      />
                      <span className="media-date-pill num">{card.pill}</span>
                    </div>
                    <div className="news-card-body">
                      <strong>{card.title}</strong>
                      <span className="news-card-author num">{card.meta}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {visibleTextNews.length > 0 && (
              <div className="news-compact-list">
                {visibleTextNews.map((item, idx) => {
                  const dateText = formatNewsDate(item.time)
                  return (
                    <Link
                      key={`${item.link}-${idx}`}
                      href={item.link}
                      className="news-row-card"
                    >
                      <div style={{ minInlineSize: 0 }}>
                        <div className="news-row-title">
                          {item.title || ct(lang, 'home.news.untitled')}
                        </div>
                        {item.desc && !item.desc.trim().startsWith('http') && (
                          <div className="news-row-desc">{item.desc}</div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 'none' }}>
                        {item.tag && (
                          <span className="pill-tag">
                            {item.tag === 'news' ? t('tag.news') : item.tag}
                          </span>
                        )}
                        {dateText && (
                          <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                            {dateText}
                          </span>
                        )}
                        <span style={{ color: 'var(--ink-400)' }} aria-hidden="true">›</span>
                      </div>
                    </Link>
                  )
                })}
              </div>
            )}

            {textNews.length > 4 && (
              <div className="load-more-bar">
                <button
                  type="button"
                  className="btn-white btn-sm"
                  onClick={() => setShowAllTextNews((v) => !v)}
                >
                  {showAllTextNews
                    ? ct(lang, 'home.news.lessToggle')
                    : ct(lang, 'home.news.moreToggle')}
                </button>
              </div>
            )}

            {!currentLead && visualCards.length === 0 && visibleTextNews.length === 0 && (
              <div className="empty-state">
                <p>{t('home.empty.news')}</p>
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}

export default HomePage
