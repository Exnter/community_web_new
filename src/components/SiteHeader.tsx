import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { Link, useRouter } from '../context/RouterContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../i18n'
import { useTheme, type ThemePreference } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { fetchTalkInbox, fetchTalkNotify, fetchUnreadMsg, markUserMsgRead } from '../network/pageAccount'
import { formatTime, num } from '../utils/data'
import { avatarUidUrl } from '../utils/formatters'
import { isAssistant, isEditor, isOrgMember, isPublisher } from '../utils/auth'
import { ct, MODE_OPTIONS } from '../utils/clarityText'
import { vt } from '../utils/v3Text'
import { parsePositiveIntId, resolveSafeTopicLink } from '../utils/security'
import { stripMessageSnippet } from '../utils/snippet'
import { useFeatureFlag } from '../config/features'
import AvatarImage from './AvatarImage'
import BrandMark from './BrandMark'
import ClarityDialog, {
  getOpenDialogCount,
  subscribeOpenDialogCount,
} from './ClarityDialog'
import ModeIcon from './ModeIcon'
import OverlayScrollbar from './OverlayScrollbar'

type NavId = 'home' | 'charts' | 'rankings' | 'events' | 'daily' | 'skins' | 'wiki'
type QuickSearchTarget = 'wiki' | 'player' | 'charts'

type NotifyEntry = {
  id: string
  serverId?: string
  title: string
  meta: string
  snippet?: string
  href: string
  serverUnread?: boolean
}

type InboxEntry = {
  id: string
  peerId: number
  peerName: string
  timeStr: string
  preview?: string
  count: number
  href: string
}

const NOTIFY_READ_STORAGE = 'malody-notify-read-ids'
const THEME_OPTIONS: ThemePreference[] = ['light', 'dark', 'system']
const COMPACT_POPOVER_MEDIA_QUERY = '(max-width: 860px), (hover: none) and (pointer: coarse)'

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

const notifyStorageKey = (uid?: number) =>
  uid && uid > 1 ? `${NOTIFY_READ_STORAGE}:${uid}` : null

const readMarkedIds = (uid?: number): Set<string> => {
  const key = notifyStorageKey(uid)
  if (!key) return new Set()
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set()
  } catch {
    return new Set()
  }
}

const saveMarkedIds = (uid: number | undefined, ids: Set<string>) => {
  const key = notifyStorageKey(uid)
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids).slice(-80)))
  } catch {
    // ignore storage errors
  }
}

const getActiveNav = (pathname: string, search: string): NavId => {
  if (
    pathname.startsWith('/all_chart') ||
    pathname.startsWith('/page/all/chart') ||
    pathname.startsWith('/song/') ||
    pathname.startsWith('/chart/') ||
    /^\/score\/\d+/.test(pathname) ||
    pathname.startsWith('/page/download/') ||
    pathname.startsWith('/submit/') ||
    pathname.startsWith('/accounts/publish') ||
    pathname.startsWith('/upload/cover') ||
    (pathname === '/page/all' && new URLSearchParams(search).get('type') === 'song')
  ) {
    return 'charts'
  }
  if (
    pathname.startsWith('/page/all/player') ||
    pathname === '/all_player' ||
    pathname === '/rank' ||
    pathname.startsWith('/player/') ||
    pathname.startsWith('/accounts/') ||
    pathname.startsWith('/account/') ||
    pathname.startsWith('/talk/') ||
    pathname.startsWith('/page/userpage/') ||
    pathname.startsWith('/upload/avatar') ||
    pathname.startsWith('/upload/banner')
  ) {
    return 'rankings'
  }
  if (
    pathname.startsWith('/score/event') ||
    pathname.startsWith('/history')
  ) {
    return 'events'
  }
  if (
    pathname === '/daily' ||
    pathname.startsWith('/page/all/daily') ||
    pathname.startsWith('/page/all/quest')
  ) {
    return 'daily'
  }
  if (
    pathname.startsWith('/store/') ||
    pathname.startsWith('/skin/') ||
    pathname.startsWith('/code')
  ) {
    return 'skins'
  }
  if (
    pathname.startsWith('/wiki/') ||
    pathname.startsWith('/page/') ||
    pathname.startsWith('/visit/') ||
    pathname.startsWith('/search') ||
    pathname.startsWith('/upload/internal') ||
    pathname.startsWith('/emiri')
  ) {
    return 'wiki'
  }
  return 'home'
}

export function SiteHeader() {
  const { location, navigate } = useRouter()
  const { isLoggedIn, uid, userName, groups, openAuth, signOut } = useAuth()
  const { lang, setLang, t, locales } = useI18n()
  const { preference, setPreference } = useTheme()
  const { toast } = useToast()
  const showNotifyMarkAll = useFeatureFlag('notifyMarkAllRead')
  const showWikiCategories = useFeatureFlag('wikiCategories')
  const showDarkMode = useFeatureFlag('darkMode')

  const activeNav = useMemo(
    () => getActiveNav(location.pathname, location.search),
    [location.pathname, location.search],
  )
  const canPublish = useMemo(
    () => isLoggedIn && (isPublisher(groups) || isAssistant(groups)),
    [isLoggedIn, groups],
  )
  const canEditWiki = useMemo(() => isLoggedIn && isEditor(groups), [isLoggedIn, groups])
  const canManageOrg = useMemo(() => isLoggedIn && isOrgMember(groups), [isLoggedIn, groups])

  const [isStuck, setIsStuck] = useState(false)
  const [activeFlyout, setActiveFlyout] = useState<NavId | null>(null)
  const [flyoutLayerActive, setFlyoutLayerActive] = useState(false)
  const [flyoutHeight, setFlyoutHeight] = useState(0)
  const [headerHeight, setHeaderHeight] = useState(68)
  const [accountOpen, setAccountOpen] = useState(false)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [inboxLoading, setInboxLoading] = useState(false)
  const [inboxThreads, setInboxThreads] = useState<InboxEntry[]>([])
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifyLoading, setNotifyLoading] = useState(false)
  const [serverUnreadCount, setServerUnreadCount] = useState(0)
  const [notifications, setNotifications] = useState<NotifyEntry[]>([])
  const [readIds, setReadIds] = useState<Set<string>>(() =>
    showNotifyMarkAll ? readMarkedIds(uid) : new Set()
  )
  const readIdsRef = useRef(readIds)
  readIdsRef.current = readIds

  useEffect(() => {
    const next = showNotifyMarkAll && isLoggedIn ? readMarkedIds(uid) : new Set<string>()
    readIdsRef.current = next
    setReadIds(next)
  }, [uid, isLoggedIn, showNotifyMarkAll])
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchTarget, setSearchTarget] = useState<QuickSearchTarget>('wiki')
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [hasOpenDialog, setHasOpenDialog] = useState(() => getOpenDialogCount() > 0)
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_POPOVER_MEDIA_QUERY).matches
      : false
  )

  const headerRef = useRef<HTMLElement>(null)
  const blurDropRef = useRef<HTMLDivElement>(null)
  const headerTrackRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const gliderRef = useRef<HTMLSpanElement>(null)
  const hoverPillRef = useRef<HTMLSpanElement>(null)
  const flyoutStageRef = useRef<HTMLDivElement>(null)
  const accountWrapRef = useRef<HTMLDivElement>(null)
  const accountDropRef = useRef<HTMLDivElement>(null)
  const inboxWrapRef = useRef<HTMLDivElement>(null)
  const inboxDropRef = useRef<HTMLDivElement>(null)
  const inboxListRef = useRef<HTMLDivElement>(null)
  const notifyWrapRef = useRef<HTMLDivElement>(null)
  const notifyDropRef = useRef<HTMLDivElement>(null)
  const notifyListRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const suppressedNavRef = useRef<NavId | null>(null)
  const prevNavRef = useRef<NavId | null>(null)

  const navItems: Array<{ id: NavId; label: string; href: string }> = useMemo(
    () => [
      { id: 'home', label: t('nav.home'), href: '/' },
      { id: 'charts', label: t('nav.charts'), href: '/all_chart' },
      { id: 'rankings', label: t('nav.players'), href: '/page/all/player' },
      { id: 'events', label: t('nav.events'), href: '/score/event' },
      { id: 'daily', label: t('nav.daily'), href: '/page/all/daily' },
      { id: 'skins', label: t('nav.skins'), href: '/store/skin' },
      { id: 'wiki', label: ct(lang, 'nav.wiki'), href: '/wiki/2147' },
    ],
    [lang, t]
  )

  useEffect(() => {
    if (activeFlyout) {
      setFlyoutLayerActive(true)
      return
    }
    const timer = window.setTimeout(() => setFlyoutLayerActive(false), 290)
    return () => window.clearTimeout(timer)
  }, [activeFlyout])

  // Keep inbox, notification & account popovers centered under their trigger as closely as viewport margins allow
  useLayoutEffect(() => {
    if (!inboxOpen && !notifyOpen && !accountOpen) return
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
      if (inboxOpen) alignPopover(inboxWrapRef.current, inboxDropRef.current)
      if (notifyOpen) alignPopover(notifyWrapRef.current, notifyDropRef.current)
      if (accountOpen) alignPopover(accountWrapRef.current, accountDropRef.current)
    }
    sync()
    window.addEventListener('resize', sync, { passive: true })
    return () => window.removeEventListener('resize', sync)
  }, [inboxOpen, notifyOpen, accountOpen])

  // Lightweight 1-request unread indicator on login (V3 /account/msg/unread)
  useEffect(() => {
    if (!isLoggedIn || !uid) {
      setServerUnreadCount(0)
      setNotifications([])
      setInboxThreads([])
      setInboxOpen(false)
      setNotifyOpen(false)
      return
    }
    let cancelled = false
    fetchUnreadMsg()
      .then((res) => {
        if (cancelled) return
        const payload = (res as { data?: unknown } | null)?.data
        const count = Number(
          payload && typeof payload === 'object'
            ? (payload as { count?: unknown; total?: unknown }).count ??
                (payload as { total?: unknown }).total ??
                0
            : payload ?? 0
        )
        const resolved = Number.isFinite(count) && count > 0 ? count : 0
        setServerUnreadCount(resolved)
      })
      .catch(() => {
        // Ignore transient unread check failures
      })
    return () => {
      cancelled = true
    }
  }, [isLoggedIn, uid])

  // Load private message threads on demand when the inbox popover opens
  useEffect(() => {
    if (!inboxOpen || !isLoggedIn || !uid) return
    let cancelled = false

    setInboxLoading(true)
    fetchTalkInbox(1)
      .then((res) => {
        if (cancelled) return
        const d = ((res as { data?: unknown } | null)?.data ?? res ?? {}) as {
          items?: Array<{
            meta?: { count?: number | string; last_content?: string; content?: string }
            host_user?: { id?: number | string; username?: string }
            send_user?: { id?: number | string; username?: string }
            last_reply_str?: string
            last_reply?: number | string
            preview?: string
            last_content?: string
            last_msg?: string
            content?: string
            feedbackContent?: string
          }>
        }
        const rawItems = Array.isArray(d.items) ? d.items : []
        const entries: InboxEntry[] = rawItems.slice(0, 12).map((item, idx) => {
          const host = item.host_user ?? {}
          const send = item.send_user ?? {}
          const peer = num(send.id, 0) === uid && num(host.id, 0) > 0 ? host : send
          const peerId = num(peer.id, 0)
          const peerName = String(peer.username || 'Player')
          const hostId = parsePositiveIntId(host.id)
          const sendId = parsePositiveIntId(send.id)
          const href = hostId && sendId ? `/talk/user/${hostId}/${sendId}` : '/talk/user'
          // feedbackContent 是后端下发的原始正文（[FB1] 四行协议），
          // 单行摘要无法被 parseFeedbackPayload 解析，优先用它生成可读反馈摘要。
          const rawPreview =
            item.feedbackContent ||
            item.preview ||
            item.last_content ||
            item.last_msg ||
            item.content ||
            item.meta?.last_content ||
            item.meta?.content ||
            ''
          return {
            id: `v3-pm-${href}-${idx}`,
            peerId,
            peerName,
            timeStr: item.last_reply_str ?? formatTime(item.last_reply),
            preview: stripMessageSnippet(rawPreview, 110, lang),
            count: num(item.meta?.count, 0),
            href,
          }
        })
        setInboxThreads(entries)
      })
      .catch(() => {
        // Keep last loaded threads on transient error
      })
      .finally(() => {
        if (!cancelled) setInboxLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [inboxOpen, isLoggedIn, uid, lang])

  // Load notifications on demand when the bell popover opens
  useEffect(() => {
    if (!notifyOpen || !isLoggedIn || !uid) return
    let cancelled = false

    setNotifyLoading(true)
    fetchTalkNotify(1)
      .then((res) => {
        if (cancelled) return
        const d = ((res as { data?: unknown } | null)?.data ?? res ?? {}) as {
          items?: Array<{
            id?: string
            read?: boolean
            content?: string
            talk?: {
              user?: { id?: number | string; username?: string }
              topic?: { key?: string }
              content?: string
              raw?: string
              msg?: string
            }
          }>
        }
        const rawItems = Array.isArray(d.items) ? d.items : []
        const entries: NotifyEntry[] = rawItems.slice(0, 12).map((item, idx) => {
          const senderName = String(item.talk?.user?.username || 'Player')
          const topicKey = String(item.talk?.topic?.key || '')
          const { href, tagKey } = resolveSafeTopicLink(topicKey)
          const rawSnippet =
            item.talk?.content ?? item.talk?.raw ?? item.talk?.msg ?? item.content ?? ''
          return {
            id: `v3-ntf-${topicKey || idx}-${item.talk?.user?.id ?? idx}`,
            serverId: typeof item.id === 'string' ? item.id : undefined,
            title: vt(lang, 'bell.replied', { name: senderName }),
            meta: vt(lang, tagKey),
            snippet: stripMessageSnippet(rawSnippet, 110, lang),
            href,
            serverUnread: item.read === false,
          }
        })
        setNotifications(entries)
        const unreadFromList = entries.filter(
          (e) => e.serverUnread && (!showNotifyMarkAll || !readIdsRef.current.has(e.id))
        ).length
        setServerUnreadCount(unreadFromList)
      })
      .catch(() => {
        // Keep existing notifications on transient error
      })
      .finally(() => {
        if (!cancelled) setNotifyLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [notifyOpen, isLoggedIn, uid, lang, showNotifyMarkAll])

  const effectiveInboxThreads = inboxThreads
  const effectiveNotifications = notifications

  const unreadCount = useMemo(() => {
    if (effectiveNotifications.length > 0) {
      return effectiveNotifications.filter(
        (item) => item.serverUnread && (!showNotifyMarkAll || !readIds.has(item.id))
      ).length
    }
    return serverUnreadCount
  }, [effectiveNotifications, readIds, serverUnreadCount, showNotifyMarkAll])

  const markRead = (id: string) => {
    if (!showNotifyMarkAll) return
    // 服务端非破坏性已读（跨端同步），本地 readIds 作即时反馈。
    const serverId = notifications.find((n) => n.id === id)?.serverId
    if (serverId) void markUserMsgRead({ id: serverId }).catch(() => {})
    setReadIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      saveMarkedIds(uid, next)
      return next
    })
  }

  const markAllRead = () => {
    if (!showNotifyMarkAll) return
    void markUserMsgRead({ all: 1 }).catch(() => {})
    setReadIds((prev) => {
      const next = new Set(prev)
      effectiveNotifications.forEach((n) => next.add(n.id))
      saveMarkedIds(uid, next)
      return next
    })
    setServerUnreadCount(0)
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
      setInboxOpen(false)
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
    const shouldAnimate = prevNavRef.current !== null && prevNavRef.current !== activeNav
    prevNavRef.current = activeNav
    syncGlider(shouldAnimate)
  }, [activeNav, lang, syncGlider])

  useLayoutEffect(() => {
    if (!activeFlyout || !flyoutStageRef.current) {
      setFlyoutHeight(0)
      return
    }
    setFlyoutHeight(Math.ceil(flyoutStageRef.current.scrollHeight))
  }, [activeFlyout, lang, isLoggedIn, canPublish, canEditWiki, canManageOrg])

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
    setMobileMenuOpen(false)
    setAccountOpen(false)
    setInboxOpen(false)
    setNotifyOpen(false)
  }, [location.pathname, location.search])

  // Track compact/touch viewport for modal popover backdrop guard (never mounted on desktop mouse)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(COMPACT_POPOVER_MEDIA_QUERY)
    const sync = () => setIsCompactViewport(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Clear fixed bottom nav while any top-layer ClarityDialog (e.g. MobileWipNotice) is open
  useEffect(() => {
    setHasOpenDialog(getOpenDialogCount() > 0)
    return subscribeOpenDialogCount((count) => setHasOpenDialog(count > 0))
  }, [])

  // Hide mobile bottom nav on 1-to-1 private chat routes where composer pins to the bottom
  useEffect(() => {
    const root = document.documentElement
    const shouldHide = /^\/talk\/user\/\d+\/\d+/.test(location.pathname)
    root.classList.toggle('hide-mobile-nav', shouldHide)
    return () => {
      root.classList.remove('hide-mobile-nav')
    }
  }, [location.pathname])

  // Track on-screen virtual keyboard on mobile viewports so bottom chrome clears typing inputs
  useEffect(() => {
    if (typeof window === 'undefined') return
    const root = document.documentElement
    let blurTimer: number | null = null

    const isEditableFocused = () => {
      const el = document.activeElement
      if (!el) return false
      if (el instanceof HTMLTextAreaElement) return true
      if (el instanceof HTMLInputElement) {
        const inputType = el.type
        return (
          inputType !== 'checkbox' &&
          inputType !== 'radio' &&
          inputType !== 'range' &&
          inputType !== 'button' &&
          inputType !== 'submit' &&
          inputType !== 'file'
        )
      }
      return el instanceof HTMLElement && el.isContentEditable
    }

    const syncKb = () => {
      if (window.innerWidth > 860) {
        root.classList.remove('is-kb-open')
        return
      }
      const vv = window.visualViewport
      const kbOpen = Boolean(
        vv &&
        isEditableFocused() &&
        vv.height < window.innerHeight - 140
      )
      root.classList.toggle('is-kb-open', kbOpen)
    }

    const onFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        blurTimer = null
        syncKb()
      }, 60)
    }

    const vv = window.visualViewport
    vv?.addEventListener('resize', syncKb)
    window.addEventListener('resize', syncKb, { passive: true })
    document.addEventListener('focusin', syncKb)
    document.addEventListener('focusout', onFocusOut)
    syncKb()

    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer)
      vv?.removeEventListener('resize', syncKb)
      window.removeEventListener('resize', syncKb)
      document.removeEventListener('focusin', syncKb)
      document.removeEventListener('focusout', onFocusOut)
      root.classList.remove('is-kb-open')
    }
  }, [])

  const closeAllPopovers = useCallback(() => {
    setAccountOpen(false)
    setInboxOpen(false)
    setNotifyOpen(false)
  }, [])

  useEffect(() => {
    const onClickOutside = (ev: PointerEvent) => {
      const target = ev.target as Node
      if (accountOpen && accountWrapRef.current && !accountWrapRef.current.contains(target)) {
        setAccountOpen(false)
      }
      if (inboxOpen && inboxWrapRef.current && !inboxWrapRef.current.contains(target)) {
        setInboxOpen(false)
      }
      if (notifyOpen && notifyWrapRef.current && !notifyWrapRef.current.contains(target)) {
        setNotifyOpen(false)
      }
    }
    document.addEventListener('pointerdown', onClickOutside)
    return () => document.removeEventListener('pointerdown', onClickOutside)
  }, [accountOpen, inboxOpen, notifyOpen])

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (activeFlyout) closeFlyout()
        if (accountOpen) setAccountOpen(false)
        if (inboxOpen) setInboxOpen(false)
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
  }, [accountOpen, activeFlyout, closeFlyout, inboxOpen, notifyOpen, searchOpen])

  const focusSearchInput = useCallback(() => {
    searchInputRef.current?.focus()
  }, [])

  const goTo = (href: string) => {
    closeFlyout(activeFlyout)
    setAccountOpen(false)
    setInboxOpen(false)
    setNotifyOpen(false)
    setMobileMenuOpen(false)
    navigate(href)
  }

  const mobileMoreLabel = vt(lang, 'common.more')
  const mobileMoreActive =
    mobileMenuOpen || activeNav === 'events' || activeNav === 'skins' || activeNav === 'wiki'

  const handleMobileTabClick = (
    e: ReactMouseEvent<HTMLAnchorElement>,
    isCurrentRoot: boolean
  ) => {
    setMobileMenuOpen(false)
    if (isCurrentRoot && typeof window !== 'undefined' && window.scrollY > 40) {
      e.preventDefault()
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    }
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
        className={`site-header${isStuck ? ' is-stuck' : ''}${activeFlyout ? ' is-flyout-open' : ''}${flyoutLayerActive ? ' is-flyout-layer' : ''}${inboxOpen || notifyOpen || accountOpen ? ' is-dropdown-open' : ''}`}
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
            <BrandMark className="brand-logo" />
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
              className="circle-pill mobile-tablet-more-btn"
              aria-label={mobileMoreLabel}
              title={mobileMoreLabel}
              aria-expanded={mobileMenuOpen}
              aria-haspopup="dialog"
              onClick={() => {
                closeFlyout()
                closeAllPopovers()
                setMobileMenuOpen((v) => !v)
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
                <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
                <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
                <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
              </svg>
            </button>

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

            {isLoggedIn && uid && (
              <div className={`header-comms-pill${inboxOpen || notifyOpen ? ' is-active' : ''}`}>
                <div className="popover-anchor-wrap" ref={inboxWrapRef}>
                  <button
                    type="button"
                    className="comms-pill-btn"
                    aria-expanded={inboxOpen}
                    aria-label={vt(lang, 'pm.title')}
                    title={vt(lang, 'pm.title')}
                    onClick={() => {
                      closeFlyout()
                      setAccountOpen(false)
                      setNotifyOpen(false)
                      setInboxOpen((v) => !v)
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="5" width="18" height="14" rx="2.5" />
                      <path d="m4 7 8 6 8-6" />
                    </svg>
                  </button>

                    {inboxOpen && (
                      <div
                        ref={inboxDropRef}
                        className="clarity-dropdown is-notify"
                        role="dialog"
                        aria-label={vt(lang, 'pm.title')}
                      >
                        <div className="notify-pop-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 14 }}>{vt(lang, 'pm.title')}</strong>
                            {!inboxLoading && effectiveInboxThreads.length > 0 && (
                              <span className="pill-tag num">
                                {vt(lang, 'pm.threads', { count: effectiveInboxThreads.length })}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="notify-pop-list-wrap">
                          <div ref={inboxListRef} className="notify-pop-list">
                            {inboxLoading && effectiveInboxThreads.length === 0 ? (
                              <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-400)', padding: '18px 8px' }}>
                                {vt(lang, 'pm.loading')}
                              </p>
                            ) : effectiveInboxThreads.length === 0 ? (
                              <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-400)', padding: '18px 8px' }}>
                                {vt(lang, 'talk.inbox.empty')}
                              </p>
                            ) : (
                              effectiveInboxThreads.map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  className="notify-item pm-pop-item"
                                  onClick={() => {
                                    setInboxOpen(false)
                                    navigate(item.href)
                                  }}
                                >
                                  <AvatarImage
                                    src={avatarUidUrl(item.peerId)}
                                    seed={item.peerId || item.peerName}
                                    ringUid={item.peerId}
                                    showRing
                                    hydrateRing={inboxThreads.length > 0}
                                    alt={item.peerName}
                                    className="avatar-img"
                                    width={36}
                                    height={36}
                                  />
                                  <div className="pm-pop-body">
                                    <div className="pm-pop-top">
                                      <strong className="pm-pop-name">{item.peerName}</strong>
                                      <span className="pm-pop-time num">
                                        {item.timeStr}
                                        {item.count > 0 ? ` · ${item.count}` : ''}
                                      </span>
                                    </div>
                                    {item.preview && (
                                      <div className="pm-pop-snippet">{item.preview}</div>
                                    )}
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                          <OverlayScrollbar targetRef={inboxListRef} />
                        </div>

                        <div className="notify-pop-foot">
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => {
                              setInboxOpen(false)
                              navigate('/talk/user')
                            }}
                          >
                            {vt(lang, 'pm.allInbox')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <span className="comms-pill-divider" aria-hidden="true" />

                  <div className="popover-anchor-wrap" ref={notifyWrapRef}>
                    <button
                      type="button"
                      className="comms-pill-btn"
                      aria-expanded={notifyOpen}
                      aria-label={ct(lang, 'notify.title')}
                      title={ct(lang, 'notify.title')}
                      onClick={() => {
                        closeFlyout()
                        setAccountOpen(false)
                        setInboxOpen(false)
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
                          {/*
                            Enabled: `FEATURES.notifyMarkAllRead` now has upstream support via
                            `POST /account/msg/read` ({ all: 1 } / { id }). It is non-destructive
                            and keeps history, unlike `/account/msg/delete` on `/talk/user/notify`.
                          */}
                          {showNotifyMarkAll && unreadCount > 0 && (
                            <button
                              type="button"
                              className="btn-ghost notify-read-btn"
                              onClick={markAllRead}
                            >
                              {ct(lang, 'notify.markAll')}
                            </button>
                          )}
                        </div>

                        <div className="notify-pop-list-wrap">
                          <div ref={notifyListRef} className="notify-pop-list">
                            {notifyLoading && effectiveNotifications.length === 0 ? (
                              <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-400)', padding: '18px 8px' }}>
                                {vt(lang, 'bell.loading')}
                              </p>
                            ) : effectiveNotifications.length === 0 ? (
                              <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-400)', padding: '18px 8px' }}>
                                {vt(lang, 'bell.empty')}
                              </p>
                            ) : (
                              effectiveNotifications.map((item) => {
                                const isUnread =
                                  Boolean(item.serverUnread) &&
                                  (!showNotifyMarkAll || !readIds.has(item.id))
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
                                    <div className="notify-item-body">
                                      <div className="notify-item-head">
                                        <span className="notify-item-text">
                                          <strong>{item.title}</strong>
                                        </span>
                                        <span className="notify-item-tag">{item.meta}</span>
                                      </div>
                                      {item.snippet && (
                                        <div className="notify-item-snippet">{item.snippet}</div>
                                      )}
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
                              navigate('/talk/user/notify')
                            }}
                          >
                            {vt(lang, 'bell.allNotify')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

            {isLoggedIn && uid ? (
                <div className="popover-anchor-wrap" ref={accountWrapRef}>
                  <button
                    type="button"
                    className="user-pill"
                    aria-haspopup="menu"
                    aria-expanded={accountOpen}
                    onClick={() => {
                      closeFlyout()
                      setInboxOpen(false)
                      setNotifyOpen(false)
                      setAccountOpen((v) => !v)
                    }}
                  >
                    <AvatarImage
                      src={avatarUidUrl(uid)}
                      seed={uid}
                      ringUid={uid}
                      showRing
                      hydrateRing
                      alt={userName ?? ''}
                      width={32}
                      height={32}
                    />
                    <span className="user-pill-name">{userName}</span>
                  </button>

                  {accountOpen && (
                    <div ref={accountDropRef} className="clarity-dropdown" role="menu">
                      <div className="account-menu-head">
                        <AvatarImage
                          src={avatarUidUrl(uid)}
                          seed={uid}
                          ringUid={uid}
                          showRing
                          hydrateRing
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
                        <Link href={`/accounts/user/${uid}`} role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.profile')}
                        </Link>
                        <Link href="/accounts/config/profile" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.editProfile')}
                        </Link>
                        <Link href="/accounts/config/security" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.accountSettings')}
                        </Link>
                        <Link href="/accounts/friend" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.friends')}
                        </Link>
                        <Link href="/store/my" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.myItems')}
                        </Link>
                        <Link href="/accounts/invite" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {vt(lang, 'nav.invite')}
                        </Link>
                        <Link href="/code" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.code')}
                        </Link>
                        <Link href="/history" role="menuitem" onClick={() => setAccountOpen(false)}>
                          {ct(lang, 'menu.history')}
                        </Link>
                        {canManageOrg && (
                          <>
                            <hr />
                            <Link href="/score/event/edit" role="menuitem" onClick={() => setAccountOpen(false)}>
                              {ct(lang, 'menu.createEvent')}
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
                    <a
                      className="flyout-link-lg"
                      href="https://store.steampowered.com/app/1512940/Malody_V/"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => closeFlyout()}
                    >
                      {ct(lang, 'flyout.home.download')}
                    </a>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.home.highlights')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/all/daily')}>
                      {vt(lang, 'nav.daily')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/score/event?active=1')}>
                      {vt(lang, 'flyout.home.activeEvents')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?type=2')}>
                      {ct(lang, 'flyout.home.arrivals')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.home.community')}</div>
                    <a
                      className="flyout-link-sm"
                      href="https://discord.gg/unk9hgF"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => closeFlyout()}
                    >
                      {ct(lang, 'flyout.events.discord')}
                    </a>
                    <a
                      className="flyout-link-sm"
                      href="https://www.facebook.com/MalodyHome"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => closeFlyout()}
                    >
                      {ct(lang, 'flyout.events.facebook')}
                    </a>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/wiki/2147')}>
                      {ct(lang, 'flyout.home.wiki')}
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
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.charts.discover')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?sort=hot&order=desc')}>
                      {ct(lang, 'flyout.charts.hot')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?sort=level&order=desc')}>
                      {ct(lang, 'flyout.charts.level')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/all_chart?free=1')}>
                      {ct(lang, 'flyout.charts.free')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/submit/all')}>
                      {vt(lang, 'nav.submitAll')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/all?type=song')}>
                      {vt(lang, 'nav.songDirectory')}
                    </button>
                    {canPublish && (
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/accounts/publish')}>
                        {vt(lang, 'nav.publisher')}
                      </button>
                    )}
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
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.rank.community')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/search?type=player')}>
                      {ct(lang, 'flyout.rank.searchPlayer')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/accounts/limit')}>
                      {vt(lang, 'nav.limit')}
                    </button>
                    {isLoggedIn && uid && (
                      <>
                        <button type="button" className="flyout-link-sm" onClick={() => goTo('/accounts/friend')}>
                          {vt(lang, 'nav.friends')}
                        </button>
                        <button type="button" className="flyout-link-sm" onClick={() => goTo('/accounts/invite')}>
                          {vt(lang, 'nav.invite')}
                        </button>
                      </>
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
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.events.multiplayer')}</div>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/history')}>
                      {ct(lang, 'flyout.wiki.history')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'daily' && (
              <div className="nav-flyout-panel is-animating" key="flyout-daily">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'daily.flyout.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/page/all/daily')}>
                      {vt(lang, 'nav.daily')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/page/all/quest')}>
                      {vt(lang, 'nav.quest')}
                    </button>
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'daily.flyout.modes')}</div>
                    <div className="flyout-mode-grid">
                      {MODE_OPTIONS.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          className="flyout-mode-item"
                          onClick={() => goTo(`/page/all/daily?mode=${m.value}`)}
                        >
                          <ModeIcon mode={m.value} size={15} />
                          {t(m.key)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeFlyout === 'skins' && (
              <div className="nav-flyout-panel is-animating" key="flyout-skins">
                <div className="nav-flyout-grid">
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.store.eyebrow')}</div>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/store/skin')}>
                      {ct(lang, 'flyout.skins.all')}
                    </button>
                    <button type="button" className="flyout-link-lg" onClick={() => goTo('/store/all')}>
                      {vt(lang, 'nav.storeAll')}
                    </button>
                    {isLoggedIn && (
                      <button type="button" className="flyout-link-lg" onClick={() => goTo('/store/my')}>
                        {vt(lang, 'nav.myItems')}
                      </button>
                    )}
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
                    <div className="nav-flyout-eyebrow">{vt(lang, 'nav.storeExplore')}</div>
                    {isLoggedIn && (
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/store/skin/entry')}>
                        {vt(lang, 'nav.skinEntry')}
                      </button>
                    )}
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/code')}>
                      {ct(lang, 'flyout.wiki.code')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/wiki/1936')}>
                      {vt(lang, 'nav.skinGuide')}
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
                    {canEditWiki && (
                      <button type="button" className="flyout-link-lg" onClick={() => goTo('/wiki/create')}>
                        {ct(lang, 'flyout.wiki.create')}
                      </button>
                    )}
                  </div>
                  <div className="nav-flyout-col">
                    <div className="nav-flyout-eyebrow">{vt(lang, 'nav.wikiExplore')}</div>
                    {showWikiCategories && (
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/all/cate')}>
                        {vt(lang, 'nav.cate')}
                      </button>
                    )}
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/latest')}>
                      {vt(lang, 'nav.latest')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/all?type=wiki')}>
                      {vt(lang, 'nav.allPages')}
                    </button>
                    <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/special/tmpl')}>
                      {vt(lang, 'nav.tmplList')}
                    </button>
                  </div>
                  {canEditWiki && (
                    <div className="nav-flyout-col">
                      <div className="nav-flyout-eyebrow">{vt(lang, 'flyout.wiki.maintain')}</div>
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/page/change')}>
                        {vt(lang, 'nav.wikiChange')}
                      </button>
                      <button type="button" className="flyout-link-sm" onClick={() => goTo('/upload/internal')}>
                        {vt(lang, 'nav.uploadInternal')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile/Touch Header Popover Dismiss Backdrop (z-index: 164, directly behind .site-header.is-dropdown-open at 165) */}
      {isCompactViewport && (accountOpen || inboxOpen || notifyOpen) && (
        <div
          className="clarity-pop-backdrop"
          aria-hidden="true"
          onPointerDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (e.pointerType === 'touch') {
              swallowTouchGhostClick(e.clientX, e.clientY)
            }
            closeAllPopovers()
          }}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            closeAllPopovers()
          }}
        />
      )}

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
            className="circle-pill dlg-close-btn"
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

      {/* Mobile Floating Glass Bottom Tab Bar (<=860px only) */}
      <nav
        className="mobile-bottom-nav"
        aria-label={ct(lang, 'nav.ariaMain')}
        aria-hidden={hasOpenDialog || undefined}
        style={hasOpenDialog ? { display: 'none' } : undefined}
      >
        <Link
          href="/"
          className={`mobile-tab-item${activeNav === 'home' && !mobileMenuOpen ? ' is-active' : ''}`}
          aria-current={activeNav === 'home' ? 'page' : undefined}
          onClick={(e) => handleMobileTabClick(e, location.pathname === '/')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5.5 9.5V20h13V9.5" />
          </svg>
          <span>{t('nav.home')}</span>
        </Link>
        <Link
          href="/all_chart"
          className={`mobile-tab-item${activeNav === 'charts' && !mobileMenuOpen ? ' is-active' : ''}`}
          aria-current={activeNav === 'charts' ? 'page' : undefined}
          onClick={(e) =>
            handleMobileTabClick(
              e,
              location.pathname === '/all_chart' || location.pathname === '/page/all/chart'
            )
          }
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
          <span>{t('nav.charts')}</span>
        </Link>
        <Link
          href="/page/all/player"
          className={`mobile-tab-item${activeNav === 'rankings' && !mobileMenuOpen ? ' is-active' : ''}`}
          aria-current={activeNav === 'rankings' ? 'page' : undefined}
          onClick={(e) =>
            handleMobileTabClick(
              e,
              location.pathname === '/page/all/player' ||
                location.pathname === '/all_player' ||
                location.pathname === '/rank'
            )
          }
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 21h8" />
            <path d="M12 17v4" />
            <path d="M7 4h10v6a5 5 0 0 1-10 0V4Z" />
            <path d="M7 6H4v2a3 3 0 0 0 3 3" />
            <path d="M17 6h3v2a3 3 0 0 1-3 3" />
          </svg>
          <span>{t('nav.players')}</span>
        </Link>
        <Link
          href="/page/all/daily"
          className={`mobile-tab-item${activeNav === 'daily' && !mobileMenuOpen ? ' is-active' : ''}`}
          aria-current={activeNav === 'daily' ? 'page' : undefined}
          onClick={(e) =>
            handleMobileTabClick(
              e,
              location.pathname === '/page/all/daily' || location.pathname === '/daily'
            )
          }
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4.5" width="18" height="16.5" rx="3" />
            <path d="M8 2.5v4M16 2.5v4M3 10h18" />
          </svg>
          <span>{t('nav.daily')}</span>
        </Link>
        <button
          type="button"
          className={`mobile-tab-item${mobileMoreActive ? ' is-active' : ''}`}
          aria-expanded={mobileMenuOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setAccountOpen(false)
            setInboxOpen(false)
            setNotifyOpen(false)
            setMobileMenuOpen((v) => !v)
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
            <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
            <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
            <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
          </svg>
          <span>{mobileMoreLabel}</span>
        </button>
      </nav>

      {/* Mobile Full-Portal Clarity Navigation Sheet (restores all desktop flyout destinations) */}
      <ClarityDialog
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        className="mobile-nav-sheet"
        ariaLabel={mobileMoreLabel}
      >
        <div className="dlg-head">
          <h2>{ct(lang, 'footer.explore')}</h2>
          <button
            type="button"
            className="circle-pill dlg-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label={ct(lang, 'common.close')}
          >
            ✕
          </button>
        </div>

        <div className="dlg-body mobile-nav-sheet-body">
          {/* Secondary Primary Sections */}
          <div className="mobile-nav-primary-grid">
            <button
              type="button"
              className={`mobile-nav-tile${activeNav === 'events' ? ' is-active' : ''}`}
              onClick={() => goTo('/score/event')}
            >
              <strong>{t('nav.events')}</strong>
              <span>{ct(lang, 'flyout.events.active')}</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-tile${activeNav === 'skins' ? ' is-active' : ''}`}
              onClick={() => goTo('/store/skin')}
            >
              <strong>{t('nav.skins')}</strong>
              <span>{vt(lang, 'nav.storeAll')}</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-tile${activeNav === 'wiki' ? ' is-active' : ''}`}
              onClick={() => goTo('/wiki/2147')}
            >
              <strong>{ct(lang, 'nav.wiki')}</strong>
              <span>{ct(lang, 'flyout.wiki.home')}</span>
            </button>
          </div>

          {/* Mode Quick Jump Rail */}
          <div className="mobile-nav-group">
            <div className="mobile-nav-eyebrow">{ct(lang, 'flyout.charts.modes')}</div>
            <div className="mobile-nav-mode-grid">
              {MODE_OPTIONS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  className="mobile-nav-mode-pill"
                  onClick={() => goTo(`/all_chart?mode=${m.value}`)}
                >
                  <ModeIcon mode={m.value} size={14} />
                  <span>{t(m.key)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Charts & Rankings */}
          <div className="mobile-nav-group">
            <div className="mobile-nav-eyebrow">{ct(lang, 'flyout.charts.eyebrow')}</div>
            <div className="mobile-nav-links">
              <button type="button" onClick={() => goTo('/all_chart?type=2')}>{ct(lang, 'flyout.charts.stable')}</button>
              <button type="button" onClick={() => goTo('/all_chart?sort=hot&order=desc')}>{ct(lang, 'flyout.charts.hot')}</button>
              <button type="button" onClick={() => goTo('/submit/all')}>{vt(lang, 'nav.submitAll')}</button>
              <button type="button" onClick={() => goTo('/page/all?type=song')}>{vt(lang, 'nav.songDirectory')}</button>
              <button type="button" onClick={() => goTo('/page/all/quest')}>{vt(lang, 'nav.quest')}</button>
              <button type="button" onClick={() => goTo('/accounts/limit')}>{vt(lang, 'nav.limit')}</button>
              {canPublish && (
                <button type="button" onClick={() => goTo('/accounts/publish')}>{vt(lang, 'nav.publisher')}</button>
              )}
            </div>
          </div>

          {/* Community & Store */}
          <div className="mobile-nav-group">
            <div className="mobile-nav-eyebrow">{ct(lang, 'footer.community')}</div>
            <div className="mobile-nav-links">
              <button type="button" onClick={() => goTo('/history')}>{ct(lang, 'flyout.wiki.history')}</button>
              <button type="button" onClick={() => goTo('/store/all')}>{vt(lang, 'nav.storeAll')}</button>
              <button type="button" onClick={() => goTo('/code')}>{ct(lang, 'flyout.wiki.code')}</button>
              {isLoggedIn && (
                <>
                  <button type="button" onClick={() => goTo('/store/my')}>{vt(lang, 'nav.myItems')}</button>
                  <button type="button" onClick={() => goTo('/store/skin/entry')}>{vt(lang, 'nav.skinEntry')}</button>
                  <button type="button" onClick={() => goTo('/accounts/friend')}>{vt(lang, 'nav.friends')}</button>
                  <button type="button" onClick={() => goTo('/accounts/invite')}>{vt(lang, 'nav.invite')}</button>
                </>
              )}
            </div>
          </div>

          {/* Wiki & Tools */}
          <div className="mobile-nav-group">
            <div className="mobile-nav-eyebrow">{ct(lang, 'flyout.wiki.eyebrow')}</div>
            <div className="mobile-nav-links">
              <button type="button" onClick={() => goTo('/search?type=wiki')}>{ct(lang, 'flyout.wiki.search')}</button>
              {showWikiCategories && (
                <button type="button" onClick={() => goTo('/page/all/cate')}>{vt(lang, 'nav.cate')}</button>
              )}
              <button type="button" onClick={() => goTo('/page/latest')}>{vt(lang, 'nav.latest')}</button>
              <button type="button" onClick={() => goTo('/page/all?type=wiki')}>{vt(lang, 'nav.allPages')}</button>
              <button type="button" onClick={() => goTo('/page/special/tmpl')}>{vt(lang, 'nav.tmplList')}</button>
              {canEditWiki && (
                <>
                  <button type="button" onClick={() => goTo('/wiki/create')}>{ct(lang, 'flyout.wiki.create')}</button>
                  <button type="button" onClick={() => goTo('/page/change')}>{vt(lang, 'nav.wikiChange')}</button>
                  <button type="button" onClick={() => goTo('/upload/internal')}>{vt(lang, 'nav.uploadInternal')}</button>
                </>
              )}
              {canManageOrg && (
                <button type="button" onClick={() => goTo('/score/event/edit')}>{ct(lang, 'flyout.events.create')}</button>
              )}
            </div>
          </div>

          {/* Language & Theme Preferences Strip */}
          <div className="mobile-nav-prefs">
            <div className="mobile-nav-prefs-group" role="group" aria-label={t('footer.language')}>
              {locales.map(({ code, name }) => (
                <button
                  key={code}
                  type="button"
                  className={lang === code ? 'is-active' : undefined}
                  aria-pressed={lang === code}
                  onClick={() => setLang(code)}
                >
                  {name}
                </button>
              ))}
            </div>
            {showDarkMode && (
              <div className="mobile-nav-prefs-group" role="group" aria-label={t('footer.theme')}>
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={preference === opt ? 'is-active' : undefined}
                    aria-pressed={preference === opt}
                    onClick={() => setPreference(opt)}
                  >
                    {t(`theme.${opt}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </ClarityDialog>
    </>
  )
}

export default SiteHeader
