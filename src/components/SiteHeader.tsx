import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../i18n'
import { useToast } from '../context/ToastContext'
import { fetchPlayerActivity, fetchStoreEvents } from '../network/api'
import { avatarUidUrl } from '../utils/formatters'
import { isEditor, isOrgMember } from '../utils/auth'
import { sanitizeHref } from '../utils/security'
import { ct, MODE_OPTIONS } from '../utils/clarityText'
import AvatarImage from './AvatarImage'
import ClarityDialog from './ClarityDialog'
import ModeIcon from './ModeIcon'
import OverlayScrollbar from './OverlayScrollbar'

type NavId = 'home' | 'charts' | 'rankings' | 'events' | 'skins' | 'wiki'
type QuickSearchTarget = 'wiki' | 'player' | 'charts'

type NotifyEntry = {
  id: string
  title: string
  meta: string
  href: string
}

const NOTIFY_READ_STORAGE = 'malody-notify-read-ids'

const readMarkedIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(NOTIFY_READ_STORAGE)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set()
  } catch {
    return new Set()
  }
}

const saveMarkedIds = (ids: Set<string>) => {
  try {
    localStorage.setItem(NOTIFY_READ_STORAGE, JSON.stringify(Array.from(ids).slice(-80)))
  } catch {
    // ignore storage errors
  }
}

const getActiveNav = (pathname: string): NavId => {
  if (
    pathname.startsWith('/all_chart') ||
    pathname.startsWith('/page/all/chart') ||
    pathname.startsWith('/song/') ||
    pathname.startsWith('/chart/')
  ) {
    return 'charts'
  }
  if (
    pathname.startsWith('/page/all/player') ||
    pathname === '/all_player' ||
    pathname.startsWith('/player/') ||
    pathname.startsWith('/accounts/') ||
    pathname.startsWith('/account/')
  ) {
    return 'rankings'
  }
  if (pathname.startsWith('/score/event')) {
    return 'events'
  }
  if (pathname.startsWith('/store/skin') || pathname.startsWith('/skin/')) {
    return 'skins'
  }
  if (
    pathname.startsWith('/wiki/') ||
    pathname.startsWith('/search') ||
    pathname.startsWith('/history') ||
    pathname.startsWith('/code') ||
    pathname.startsWith('/emiria')
  ) {
    return 'wiki'
  }
  return 'home'
}

export function SiteHeader() {
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid, userName, groups, openAuth, signOut } = useAuth()
  const { lang, t } = useI18n()
  const { toast } = useToast()

  const activeNav = useMemo(() => getActiveNav(location.pathname), [location.pathname])
  const canEditWiki = useMemo(() => isEditor(groups), [groups])
  const canManageOrg = useMemo(() => isOrgMember(groups), [groups])

  const [isStuck, setIsStuck] = useState(false)
  const [activeFlyout, setActiveFlyout] = useState<NavId | null>(null)
  const [flyoutHeight, setFlyoutHeight] = useState(0)
  const [headerHeight, setHeaderHeight] = useState(68)
  const [accountOpen, setAccountOpen] = useState(false)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotifyEntry[]>([])
  const [readIds, setReadIds] = useState<Set<string>>(readMarkedIds)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchTarget, setSearchTarget] = useState<QuickSearchTarget>('wiki')
  const [searchQuery, setSearchQuery] = useState('')

  const headerRef = useRef<HTMLElement>(null)
  const blurDropRef = useRef<HTMLDivElement>(null)
  const headerTrackRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const gliderRef = useRef<HTMLSpanElement>(null)
  const hoverPillRef = useRef<HTMLSpanElement>(null)
  const flyoutStageRef = useRef<HTMLDivElement>(null)
  const accountWrapRef = useRef<HTMLDivElement>(null)
  const accountDropRef = useRef<HTMLDivElement>(null)
  const notifyWrapRef = useRef<HTMLDivElement>(null)
  const notifyDropRef = useRef<HTMLDivElement>(null)
  const notifyListRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const suppressedNavRef = useRef<NavId | null>(null)

  const navItems: Array<{ id: NavId; label: string; href: string }> = useMemo(
    () => [
      { id: 'home', label: t('nav.home'), href: '/' },
      { id: 'charts', label: t('nav.charts'), href: '/all_chart' },
      { id: 'rankings', label: t('nav.players'), href: '/page/all/player' },
      { id: 'events', label: t('nav.events'), href: '/score/event' },
      { id: 'skins', label: t('nav.skins'), href: '/store/skin' },
      { id: 'wiki', label: ct(lang, 'nav.wiki'), href: '/wiki/2147' },
    ],
    [lang, t]
  )

  // Keep notification & account popovers centered under their trigger as closely as viewport margins allow
  useLayoutEffect(() => {
    if (!notifyOpen && !accountOpen) return
    const alignPopover = (wrap: HTMLDivElement | null, drop: HTMLDivElement | null) => {
      if (!wrap || !drop) return
      const anchor = wrap.getBoundingClientRect()
      const dropWidth = drop.offsetWidth
      const viewportW = document.documentElement.clientWidth
      const margin = 12
      const idealLeft = anchor.left + anchor.width / 2 - dropWidth / 2
      const clampedLeft = Math.max(margin, Math.min(idealLeft, viewportW - margin - dropWidth))
      drop.style.setProperty('--pop-left', `${Math.round(clampedLeft - anchor.left)}px`)
    }
    const sync = () => {
      if (notifyOpen) alignPopover(notifyWrapRef.current, notifyDropRef.current)
      if (accountOpen) alignPopover(accountWrapRef.current, accountDropRef.current)
    }
    sync()
    window.addEventListener('resize', sync, { passive: true })
    return () => window.removeEventListener('resize', sync)
  }, [notifyOpen, accountOpen])

  useEffect(() => {
    if (!isLoggedIn || !uid) {
      setNotifications([])
      setNotifyOpen(false)
      return
    }
    let cancelled = false
    const loadNotifications = async () => {
      const entries: NotifyEntry[] = []
      try {
        const [evRes, actRes] = await Promise.all([
          fetchStoreEvents({ active: 1, from: 0 }).catch(() => null),
          fetchPlayerActivity({ uid }).catch(() => null),
        ])
        if (cancelled) return

        if (evRes?.code === 0 && evRes.data) {
          evRes.data.slice(0, 3).forEach((ev) => {
            entries.push({
              id: `ev-${ev.eid}`,
              title: ev.name || t('events.name.untitled'),
              meta: `${ct(lang, 'notify.eventTag')}${ev.end ? ` · ~ ${ev.end}` : ''}`,
              href: ev.wiki ? `/wiki/${ev.wiki}` : `/score/event?eid=${ev.eid}`,
            })
          })
        }

        if (actRes?.code === 0 && actRes.data) {
          actRes.data.slice(0, 5).forEach((act, idx) => {
            const text = act.msg || act.text
            if (!text) return
            const timeStr = act.time ? new Date(act.time * 1000).toLocaleDateString() : ''
            const safeLink = sanitizeHref(act.link, { allowExternal: true, allowHash: false })
            entries.push({
              id: `act-${act.time ?? idx}-${text.slice(0, 16)}`,
              title: text,
              meta: `${ct(lang, 'notify.activityTag')}${timeStr ? ` · ${timeStr}` : ''}`,
              href: safeLink?.href ?? `/player/${uid}`,
            })
          })
        }

        setNotifications(entries)
      } catch (err) {
        console.error(err)
      }
    }

    loadNotifications()
    return () => {
      cancelled = true
    }
  }, [isLoggedIn, lang, t, uid])

  const unreadCount = useMemo(
    () => notifications.filter((item) => !readIds.has(item.id)).length,
    [notifications, readIds]
  )

  const markRead = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      saveMarkedIds(next)
      return next
    })
  }

  const markAllRead = () => {
    setReadIds((prev) => {
      const next = new Set(prev)
      notifications.forEach((n) => next.add(n.id))
      saveMarkedIds(next)
      return next
    })
    toast(ct(lang, 'notify.allRead'))
  }

  const clearFlyoutTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const syncHoverPill = useCallback((el: HTMLElement | null) => {
    const navEl = navRef.current
    const pillEl = hoverPillRef.current
    if (!navEl || !pillEl) return
    if (!el || el.getAttribute('aria-current') === 'page') {
      navEl.classList.remove('has-hover-pill')
      return
    }
    const navRect = navEl.getBoundingClientRect()
    const btnRect = el.getBoundingClientRect()
    if (!btnRect.width) return
    pillEl.style.transform = `translateX(${(btnRect.left - navRect.left).toFixed(2)}px)`
    pillEl.style.inlineSize = `${btnRect.width.toFixed(2)}px`
    navEl.classList.add('has-hover-pill')
  }, [])

  const syncGlider = useCallback((animate: boolean) => {
    const navEl = navRef.current
    const gliderEl = gliderRef.current
    if (!navEl || !gliderEl) return
    const activeEl = navEl.querySelector<HTMLElement>('[aria-current="page"]')
    if (!activeEl) return
    const navRect = navEl.getBoundingClientRect()
    const btnRect = activeEl.getBoundingClientRect()
    if (!btnRect.width) return
    navEl.classList.toggle('glider-css-anim', animate)
    gliderEl.style.transform = `translateX(${(btnRect.left - navRect.left).toFixed(2)}px)`
    gliderEl.style.inlineSize = `${btnRect.width.toFixed(2)}px`
    navEl.classList.add('has-glider')
  }, [])

  const closeFlyout = useCallback(
    (suppressItem: NavId | null = null) => {
      clearFlyoutTimers()
      suppressedNavRef.current = suppressItem
      setActiveFlyout(null)
      setFlyoutHeight(0)
      syncHoverPill(null)
    },
    [syncHoverPill]
  )

  const openFlyout = useCallback(
    (id: NavId) => {
      if (window.innerWidth <= 860 || suppressedNavRef.current === id) return
      suppressedNavRef.current = null
      clearFlyoutTimers()
      setAccountOpen(false)
      setNotifyOpen(false)
      if (headerTrackRef.current) {
        const nextHeight = Math.round(headerTrackRef.current.getBoundingClientRect().height)
        setHeaderHeight((prev) => (prev === nextHeight ? prev : nextHeight))
      }
      setActiveFlyout(id)
      const btn = navRef.current?.querySelector<HTMLElement>(`[data-flyout="${id}"]`) ?? null
      syncHoverPill(btn)
    },
    [syncHoverPill]
  )

  useEffect(() => {
    clearFlyoutTimers()
    setActiveFlyout(null)
    setFlyoutHeight(0)
    syncHoverPill(null)
  }, [location.pathname, location.search, syncHoverPill])

  useLayoutEffect(() => {
    syncGlider(true)
  }, [activeNav, lang, syncGlider])

  useLayoutEffect(() => {
    if (!activeFlyout || !flyoutStageRef.current) {
      setFlyoutHeight(0)
      return
    }
    setFlyoutHeight(Math.ceil(flyoutStageRef.current.scrollHeight))
  }, [activeFlyout, lang, canEditWiki, canManageOrg])

  const syncScrollProgress = useCallback(() => {
    const y = Math.max(0, window.scrollY || 0)
    const raw = Math.min(1, y / 220)
    const eased = raw * raw * (3 - 2 * raw)
    if (blurDropRef.current) {
      blurDropRef.current.style.setProperty('--header-blur-p', eased.toFixed(4))
    }
    setIsStuck(y > 40)
  }, [])

  useEffect(() => {
    syncScrollProgress()
    window.addEventListener('scroll', syncScrollProgress, { passive: true })
    window.addEventListener('resize', syncScrollProgress, { passive: true })
    return () => {
      window.removeEventListener('scroll', syncScrollProgress)
      window.removeEventListener('resize', syncScrollProgress)
    }
  }, [syncScrollProgress])

  useEffect(() => {
    syncScrollProgress()
  }, [location.pathname, location.search, syncScrollProgress])

  useEffect(() => {
    const onResize = () => {
      syncGlider(false)
      if (window.innerWidth <= 860) closeFlyout()
    }
    window.addEventListener('resize', onResize)
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => syncGlider(false))
    }
    return () => window.removeEventListener('resize', onResize)
  }, [closeFlyout, syncGlider])

  useEffect(() => {
    const onClickOutside = (ev: MouseEvent) => {
      const target = ev.target as Node
      if (accountOpen && accountWrapRef.current && !accountWrapRef.current.contains(target)) {
        setAccountOpen(false)
      }
      if (notifyOpen && notifyWrapRef.current && !notifyWrapRef.current.contains(target)) {
        setNotifyOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [accountOpen, notifyOpen])

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (activeFlyout) closeFlyout()
        if (accountOpen) setAccountOpen(false)
        if (notifyOpen) setNotifyOpen(false)
        return
      }
      if (
        ev.key === '/' &&
        !searchOpen &&
        !document.querySelector('dialog[open]:not([data-state="closing"])') &&
        !(ev.target instanceof HTMLInputElement) &&
        !(ev.target instanceof HTMLTextAreaElement) &&
        !(ev.target instanceof HTMLSelectElement)
      ) {
        ev.preventDefault()
        closeFlyout()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [accountOpen, activeFlyout, closeFlyout, notifyOpen, searchOpen])

  const focusSearchInput = useCallback(() => {
    searchInputRef.current?.focus()
  }, [])

  const goTo = (href: string) => {
    closeFlyout(activeFlyout)
    setAccountOpen(false)
    setNotifyOpen(false)
    navigate(href)
  }

  const handleQuickSearch = (e: FormEvent) => {
    e.preventDefault()
    const q = searchQuery.trim()
    setSearchOpen(false)
    if (searchTarget === 'charts') {
      navigate(q ? `/all_chart?word=${encodeURIComponent(q)}` : '/all_chart')
      return
    }
    const params = new URLSearchParams()
    params.set('type', searchTarget)
    if (q) params.set('keyword', q)
    navigate(`/search?${params.toString()}`)
  }

  return (
    <>
      <div
        ref={blurDropRef}
        className={`header-blur-drop${activeFlyout ? ' is-flyout-hidden' : ''}`}
        aria-hidden="true"
      >
        <span className="header-blur-layer is-b1" />
        <span className="header-blur-layer is-b2" />
        <span className="header-blur-layer is-b3" />
        <span className="header-blur-layer is-b4" />
        <span className="header-blur-layer is-b5" />
        <span className="header-blur-tint" />
      </div>

      <header
        ref={headerRef}
        className={`site-header${isStuck ? ' is-stuck' : ''}${activeFlyout ? ' is-flyout-open' : ''}`}
        onPointerEnter={() => {
          if (closeTimerRef.current !== null) {
            window.clearTimeout(closeTimerRef.current)
            closeTimerRef.current = null
          }
        }}
        onPointerLeave={(ev) => {
          if (ev.pointerType === 'touch') return
          suppressedNavRef.current = null
          clearFlyoutTimers()
          closeTimerRef.current = window.setTimeout(() => closeFlyout(), 145)
        }}
      >
        <div className="header-track" ref={headerTrackRef}>
          <Link
            href="/"
            className="brand-pill"
            aria-label="Malody V"
            onClick={() => closeFlyout()}
          >
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-mark" aria-hidden="true">M</span>
            <span className="brand-word">Malody</span>
          </Link>

          <nav className="portal-nav" aria-label={ct(lang, 'nav.ariaMain')} ref={navRef}>
            <span className="nav-hover-pill" ref={hoverPillRef} aria-hidden="true" />
            <span className="nav-glider" ref={gliderRef} aria-hidden="true" />
            <div className="portal-nav-items">
              {navItems.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  data-flyout={item.id}
                  aria-current={activeNav === item.id ? 'page' : undefined}
                  aria-expanded={activeFlyout === item.id}
                  onClick={() => closeFlyout(item.id)}
                  onPointerEnter={(ev) => {
                    if (ev.pointerType === 'touch' || window.innerWidth <= 860) return
                    if (suppressedNavRef.current === item.id) return
                    suppressedNavRef.current = null
                    clearFlyoutTimers()
                    if (activeFlyout) {
                      openFlyout(item.id)
                    } else {
                      openTimerRef.current = window.setTimeout(() => openFlyout(item.id), 65)
                    }
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'ArrowDown' && window.innerWidth > 860) {
                      ev.preventDefault()
                      openFlyout(item.id)
                    }
                  }}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </nav>

          <div className="header-right">
            <button
              type="button"
              className="circle-pill"
              aria-label={`${t('search.submit')} (/)`}
              title={`${t('search.submit')} (/)`}
              onClick={() => {
                closeFlyout()
                setSearchOpen(true)
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
              </svg>
            </button>

            {isLoggedIn && uid ? (
              <>
                <div className="popover-anchor-wrap" ref={notifyWrapRef}>
                  <button
                    type="button"
                    className="circle-pill"
                    aria-expanded={notifyOpen}
                    aria-label={ct(lang, 'notify.title')}
                    title={ct(lang, 'notify.title')}
                    onClick={() => {
                      closeFlyout()
                      setAccountOpen(false)
                      setNotifyOpen((v) => !v)
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {unreadCount > 0 && <span className="unread-dot" aria-hidden="true" />}
                  </button>

                  {notifyOpen && (
                    <div
                      ref={notifyDropRef}
                      className="clarity-dropdown is-notify"
                      role="dialog"
                      aria-label={ct(lang, 'notify.title')}
                    >
                      <div className="notify-pop-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 14 }}>{ct(lang, 'notify.title')}</strong>
                          <span className={`pill-tag num${unreadCount > 0 ? ' is-ink' : ''}`}>
                            {unreadCount > 0
                              ? ct(lang, 'notify.unread').replace('{{count}}', String(unreadCount))
                              : ct(lang, 'notify.allRead')}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn-ghost notify-read-btn"
                          disabled={unreadCount === 0}
                          onClick={markAllRead}
                        >
                          {ct(lang, 'notify.markAll')}
                        </button>
                      </div>

                      <div className="notify-pop-list-wrap">
                        <div ref={notifyListRef} className="notify-pop-list">
                          {notifications.length === 0 ? (
                            <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-400)', padding: '18px 8px' }}>
                              {ct(lang, 'notify.empty')}
                            </p>
                          ) : (
                            notifications.map((item) => {
                              const isUnread = !readIds.has(item.id)
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  className={`notify-item${isUnread ? ' is-unread' : ''}`}
                                  onClick={() => {
                                    markRead(item.id)
                                    setNotifyOpen(false)
                                    navigate(item.href)
                                  }}
                                >
                                  <div style={{ minInlineSize: 0 }}>
                                    <div className="notify-item-text">
                                      <strong>{item.title}</strong>
                                    </div>
                                    <div className="notify-item-meta">{item.meta}</div>
                                  </div>
                                  {isUnread && <span className="notify-unread-pip" aria-hidden="true" />}
                                </button>
                              )
                            })
                          )}
                        </div>
                        <OverlayScrollbar targetRef={notifyListRef} />
                      </div>

                      <div className="notify-pop-foot">
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => {
                            setNotifyOpen(false)
                            navigate('/score/event')
                          }}
                        >
                          {ct(lang, 'notify.viewEvents')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="popover-anchor-wrap" ref={accountWrapRef}>
                  <button
                    type="button"
                    className="user-pill"
                    aria-haspopup="menu"
                    aria-expanded={accountOpen}
                    onClick={() => {
                      closeFlyout()
                      setNotifyOpen(false)
                      setAccountOpen((v) => !v)
                    }}
                  >
                    <AvatarImage src={avatarUidUrl(uid)} seed={uid} alt={userName ?? ''} width={32} height={32} />
                    <span>{userName}</span>
                  </button>

                  {accountOpen && (
                    <div ref={accountDropRef} className="clarity-dropdown" role="menu">
                      <div className="account-menu-head">
                        <AvatarImage
                          src={avatarUidUrl(uid)}
                          seed={uid}
                          alt={userName ?? ''}
                          className="avatar-img avatar-md"
                          width={38}
                          height={38}
                        />
                        <div style={{ minInlineSize: 0 }}>
                          <strong style={{ display: 'block', fontSize: 14, lineHeight: 1.25 }}>
                            {userName}
                          </strong>
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>
                            UID {uid}
                          </span>
                        </div>
                      </div>

                      <div className="account-menu-list">
                        <Link href={`/player/${uid}`} role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.profile')}
                        </Link>
                        <Link href="/accounts/config/profile" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.editProfile')}
                        </Link>
                        <Link href="/code" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.code')}
                        </Link>
                        <Link href="/history" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.history')}
                        </Link>
                        {(canEditWiki || canManageOrg) && <hr />}
                        {canEditWiki && (
                          <Link href="/wiki/create" role="menuitem" onClick={() => setAccountOpen(false)}>
                            {ct(lang, 'menu.createWiki')}
                          </Link>
                        )}
                        {canManageOrg && (
                          <>
                            <Link href="/score/event/edit" role="menuitem" onClick={() => setAccountOpen(false)}>
                              {ct(lang, 'menu.createEvent')}
                            </Link>
                            <Link href="/emiria" role="menuitem" onClick={() => setAccountOpen(false)}>
                              {ct(lang, 'menu.emiria')}
                            </Link>
                          </>
                        )}
                        <hr />
                        <button
                          type="button"
                          role="menuitem"
                          className="is-logout"
                          onClick={() => {
                            setAccountOpen(false)
                            signOut()
                          }}
                        >
                          {t('topbar.signOut')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="header-auth-group">
                <button
                  type="button"
                  className="btn-white header-auth-btn"
                  onClick={() => {
                    closeFlyout()
                    openAuth('signin')
                  }}
                >
                  {t('topbar.signIn')}
                </button>
                <button
                  type="button"
                  className="btn-ink header-auth-btn"
                  onClick={() => {
                    closeFlyout()
                    openAuth('signup')
                  }}
                >
                  {t('topbar.signUp')}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Apple.com-Inspired Morphing Hover Flyout Curtain */}
        <div
          className={`nav-flyout-curtain${activeFlyout ? ' is-open' : ''}`}
          style={{
            ['--flyout-h' as string]: `${flyoutHeight}px`,
            ['--header-h' as string]: `${headerHeight}px`,
          }}
          aria-hidden={!activeFlyout}
        >
          <div className="nav-flyout-stage" ref={flyoutStageRef}>
            {activeFlyout === 'home' && (
              <div className="nav-flyout-panel is-animating" key="flyout-home">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.home.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/')}>
                      {ct(lang, 'flyout.home.overview')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/all_chart?type=2')}>
                      {ct(lang, 'flyout.home.arrivals')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/score/event')}>
                      {ct(lang, 'flyout.home.news')}
                    </button>
                    <a
                      className="flyout-link-lg"
                      href="https://store.steampowered.com/app/1512940/Malody_V/"
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => closeFlyout()}
                    >
                      {ct(lang, 'flyout.home.download')}
                    </a>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.home.tools')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/wiki/2147')}>
                      {ct(lang, 'flyout.home.wiki')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/code')}>
                      {ct(lang, 'flyout.home.code')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/history')}>
                      {ct(lang, 'flyout.home.history')}
                    </button>
                    <button
                      type="button"
                      className="flyout-link-sm"
                      onClick={() => {
                        closeFlyout()
                        setSearchOpen(true)
                      }}
                    >
                      {ct(lang, 'flyout.home.search')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.home.stats')}</div>
                    <button type="button" className="flyout-stat-link" onClick={() => goTo('/all_chart')}>
                      <strong className="num">9,300+</strong>
                      <span>{t('home.stats.songs.label')}</span>
                    </button>
                    <button type="button" className="flyout-stat-link" onClick={() => goTo('/page/all/player')}>
                      <strong className="num">210k+</strong>
                      <span>{t('home.stats.players.label')}</span>
                    </button>
                    <button type="button" className="flyout-stat-link" onClick={() => goTo('/wiki/2147')}>
                      <strong className="num">12,480+</strong>
                      <span>{t('home.stats.pages.label')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'charts' && (
              <div className="nav-flyout-panel is-animating" key="flyout-charts">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.charts.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/all_chart')}>
                      {ct(lang, 'flyout.charts.all')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/all_chart?type=2')}>
                      {ct(lang, 'flyout.charts.stable')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/all_chart?type=1')}>
                      {ct(lang, 'flyout.charts.beta')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/all_chart?type=0')}>
                      {ct(lang, 'flyout.charts.alpha')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.charts.modes')}</div>
                    <div className="flyout-mode-grid">
                      {MODE_OPTIONS.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          className="flyout-mode-item"
                          onClick={() => goTo(`/all_chart?mode=${m.value}`)}
                        >
                          <ModeIcon mode={m.value} size={15} />
                          {t(m.key)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.charts.extra')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?sort=hot&order=desc')}>
                      {ct(lang, 'flyout.charts.hot')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?sort=level&order=desc')}>
                      {ct(lang, 'flyout.charts.level')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?free=0')}>
                      {ct(lang, 'flyout.charts.normal')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?free=1')}>
                      {ct(lang, 'flyout.charts.free')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'rankings' && (
              <div className="nav-flyout-panel is-animating" key="flyout-rankings">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.rank.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/page/all/player?type=exp')}>
                      {ct(lang, 'flyout.rank.exp')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/page/all/player?type=mm')}>
                      {ct(lang, 'flyout.rank.mm')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.rank.modes')}</div>
                    <div className="flyout-mode-grid">
                      {MODE_OPTIONS.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          className="flyout-mode-item"
                          onClick={() => goTo(`/page/all/player?mode=${m.value}`)}
                        >
                          <ModeIcon mode={m.value} size={15} />
                          {t(m.key)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.rank.quick')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/search?type=player')}>
                      {ct(lang, 'flyout.rank.searchPlayer')}
                    </button>
                    {isLoggedIn && uid && (
                      <button type="button" className="flyout-link-sm" onClick={() => goTo(`/player/${uid}`)}>
                        {ct(lang, 'flyout.rank.myProfile')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'events' && (
              <div className="nav-flyout-panel is-animating" key="flyout-events">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.events.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/score/event?active=1')}>
                      {ct(lang, 'flyout.events.active')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/score/event?active=0')}>
                      {ct(lang, 'flyout.events.all')}
                    </button>
                    {canManageOrg && (
                      <button type="button" className="flyout-link-lg" onClick={() => goTo('/score/event/edit')}>
                        {ct(lang, 'flyout.events.create')}
                      </button>
                    )}
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.events.community')}</div>
                    <a className="flyout-link-sm" href="https://discord.gg/unk9hgF" target="_blank" rel="noreferrer" onClick={() => closeFlyout()}>
                      {ct(lang, 'flyout.events.discord')}
                    </a>
                    <a className="flyout-link-sm" href="https://www.facebook.com/MalodyHome" target="_blank" rel="noreferrer" onClick={() => closeFlyout()}>
                      {ct(lang, 'flyout.events.facebook')}
                    </a>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.wiki.utilities')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/history')}>
                      {ct(lang, 'flyout.wiki.history')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/code')}>
                      {ct(lang, 'flyout.wiki.code')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'skins' && (
              <div className="nav-flyout-panel is-animating" key="flyout-skins">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.skins.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/store/skin')}>
                      {ct(lang, 'flyout.skins.all')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.skins.modes')}</div>
                    <div className="flyout-mode-grid">
                      {MODE_OPTIONS.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          className="flyout-mode-item"
                          onClick={() => goTo(`/store/skin?mode=${m.value}`)}
                        >
                          <ModeIcon mode={m.value} size={15} />
                          {t(m.key)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.wiki.utilities')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/wiki/2147')}>
                      {ct(lang, 'flyout.home.wiki')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'wiki' && (
              <div className="nav-flyout-panel is-animating" key="flyout-wiki">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.wiki.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/wiki/2147')}>
                      {ct(lang, 'flyout.wiki.home')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/search?type=wiki')}>
                      {ct(lang, 'flyout.wiki.search')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/wiki/create')}>
                      {ct(lang, 'flyout.wiki.create')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.wiki.utilities')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/code')}>
                      {ct(lang, 'flyout.wiki.code')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/history')}>
                      {ct(lang, 'flyout.wiki.history')}
                    </button>
                    {canManageOrg && (
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/emiria')}>
                        {ct(lang, 'flyout.wiki.emiria')}
                      </button>
                    )}
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{ct(lang, 'flyout.events.community')}</div>
                    <a className="flyout-link-sm" href="https://discord.gg/unk9hgF" target="_blank" rel="noreferrer" onClick={() => closeFlyout()}>
                      {ct(lang, 'flyout.events.discord')}
                    </a>
                    <a className="flyout-link-sm" href="https://www.facebook.com/MalodyHome" target="_blank" rel="noreferrer" onClick={() => closeFlyout()}>
                      {ct(lang, 'flyout.events.facebook')}
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Soft Page Blur Scrim Behind Open Flyout */}
      <div
        className={`nav-flyout-scrim${activeFlyout ? ' is-open' : ''}`}
        aria-hidden="true"
        onClick={() => closeFlyout()}
        onPointerEnter={(ev) => {
          if (ev.pointerType === 'touch' || !activeFlyout) return
          clearFlyoutTimers()
          closeTimerRef.current = window.setTimeout(() => closeFlyout(), 95)
        }}
      />

      {/* Quick Search Native Dialog (Shortcut: /) */}
      <ClarityDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onAfterOpen={focusSearchInput}
        ariaLabelledBy="quick-search-title"
      >
        <div className="dlg-head">
          <h2 id="quick-search-title">{ct(lang, 'search.modal.title')}</h2>
          <button
            type="button"
            className="circle-pill"
            style={{
              inlineSize: 32,
              blockSize: 32,
              boxShadow: 'none',
              background: 'var(--canvas)',
            }}
            onClick={() => setSearchOpen(false)}
            aria-label={ct(lang, 'common.close')}
          >
            ✕
          </button>
        </div>
        <form onSubmit={handleQuickSearch}>
          <div className="dlg-body">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['wiki', ct(lang, 'search.modal.wiki')],
                  ['player', ct(lang, 'search.modal.player')],
                  ['charts', ct(lang, 'search.modal.charts')],
                ] as Array<[QuickSearchTarget, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="chip"
                  aria-pressed={searchTarget === key}
                  onClick={() => setSearchTarget(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              ref={searchInputRef}
              className="dlg-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={ct(lang, 'search.modal.placeholder')}
            />
          </div>
          <div className="dlg-foot">
            <button type="button" className="btn-white btn-sm" onClick={() => setSearchOpen(false)}>
              {ct(lang, 'common.cancel')}
            </button>
            <button type="submit" className="btn-ink btn-sm">
              {ct(lang, 'search.modal.go')}
            </button>
          </div>
        </form>
      </ClarityDialog>
    </>
  )
}

export default SiteHeader
