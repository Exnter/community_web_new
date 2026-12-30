import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type Context,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  Link as RRLink,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import { normalizeDecodedPathname, sanitizeHref } from '../utils/security'

export type RouterLocation = {
  pathname: string
  search: string
  hash: string
}

export type NavHistoryEntry = {
  href: string
  pathname: string
  search: string
  identity: string
}

/** Maximum number of back-navigation steps tracked per tab. */
export const MAX_BACK_STEPS = 10
const MAX_HISTORY_LEN = MAX_BACK_STEPS + 1
const STORAGE_KEY = 'malody:nav-history:v1'

/**
 * Query parameters that identify a distinct resource sharing the same pathname
 * (e.g. `/score/event?eid=1` vs `/score/event?eid=2`, `/wiki?id=10` vs `/wiki?id=20`).
 * Pure filter/tab/pagination query changes update the current entry in-place so
 * they preserve state on return without consuming back-history slots.
 */
const IDENTITY_QUERY_KEYS = [
  'id',
  'cid',
  'sid',
  'eid',
  'uid',
  'tid',
  'mid',
  'name',
  'key',
  'cate',
] as const

const normalizePathname = (pathname: string): string => {
  if (!pathname || pathname === '/') return '/'
  const trimmed = pathname.replace(/\/+$/, '')
  return trimmed || '/'
}

export function computeRouteIdentity(pathname: string, search: string): string {
  const normPath = normalizePathname(pathname)
  if (!search || search === '?') return normPath
  try {
    const params = new URLSearchParams(search)
    const parts: string[] = []
    for (const k of IDENTITY_QUERY_KEYS) {
      const val = params.get(k)
      if (val !== null && val !== '') {
        parts.push(`${k}=${val}`)
      }
    }
    return parts.length > 0 ? `${normPath}?${parts.join('&')}` : normPath
  } catch {
    return normPath
  }
}

const makeEntry = (pathname: string, search: string, hash: string): NavHistoryEntry => {
  const safePath = pathname || '/'
  const safeSearch = search || ''
  const safeHash = hash || ''
  return {
    href: `${safePath}${safeSearch}${safeHash}`,
    pathname: normalizePathname(safePath),
    search: safeSearch,
    identity: computeRouteIdentity(safePath, safeSearch),
  }
}

const trimStack = (entries: NavHistoryEntry[]): NavHistoryEntry[] =>
  entries.length > MAX_HISTORY_LEN ? entries.slice(entries.length - MAX_HISTORY_LEN) : entries

const loadStoredStack = (): NavHistoryEntry[] => {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw || raw.length > 32_768) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const valid: NavHistoryEntry[] = []
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.href === 'string' &&
        typeof item.pathname === 'string' &&
        typeof item.identity === 'string'
      ) {
        const safe = sanitizeHref(item.href, { allowExternal: false, allowHash: true })
        if (!safe || !safe.href.startsWith('/')) continue
        const parsedUrl = new URL(safe.href, 'https://malody.invalid')
        const normPath = normalizePathname(parsedUrl.pathname)
        const searchStr = parsedUrl.search || ''
        valid.push({
          href: safe.href,
          pathname: normPath,
          search: searchStr,
          identity: computeRouteIdentity(normPath, searchStr),
        })
      }
    }
    return trimStack(valid)
  } catch {
    return []
  }
}

const SENSITIVE_HISTORY_PREFIXES = [
  '/accounts/password_reset',
  '/accounts/activate',
  '/accounts/confirm_email',
]

const isSensitiveTokenPath = (pathname: string): boolean => {
  const lower = normalizeDecodedPathname(pathname)
  return SENSITIVE_HISTORY_PREFIXES.some(
    (p) => lower === p || lower.startsWith(`${p}/`),
  )
}

const saveStoredStack = (entries: NavHistoryEntry[]) => {
  if (typeof window === 'undefined') return
  try {
    const safeEntries = entries.filter((e) => !isSensitiveTokenPath(e.pathname))
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(safeEntries))
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const MAX_SCROLL_ENTRIES = 48
const routeScrollMap = new Map<string, number>()

const makeScrollKey = (pathname: string, search: string): string =>
  `${normalizePathname(pathname)}${search || ''}`

const saveRouteScroll = (key: string, y: number) => {
  if (!key || !Number.isFinite(y)) return
  const clamped = Math.max(0, Math.round(y))
  if (routeScrollMap.has(key)) {
    routeScrollMap.delete(key)
  } else if (routeScrollMap.size >= MAX_SCROLL_ENTRIES) {
    const oldest = routeScrollMap.keys().next().value
    if (oldest !== undefined) routeScrollMap.delete(oldest)
  }
  routeScrollMap.set(key, clamped)
}

const readRouteScroll = (key: string): number | undefined => routeScrollMap.get(key)

type NavHistoryContextValue = {
  stack: NavHistoryEntry[]
  previousEntry: NavHistoryEntry | null
  canGoBack: boolean
  backDepth: number
  isRestoringBack: boolean
  restoreScrollY: number | null
  saveCurrentScroll: () => void
  markRestoringScroll: (active: boolean) => void
  goBack: (fallback?: string) => void
}

const NAV_HISTORY_CTX_KEY = Symbol.for('malody.clarity.NavHistoryContext')
const globalCtxBag = globalThis as Record<symbol, Context<NavHistoryContextValue | null> | undefined>
const NavHistoryContext: Context<NavHistoryContextValue | null> =
  globalCtxBag[NAV_HISTORY_CTX_KEY] ??
  (globalCtxBag[NAV_HISTORY_CTX_KEY] = createContext<NavHistoryContextValue | null>(null))

export function RouterProvider({ children }: { children: ReactNode }) {
  const loc = useLocation()
  const nav = useNavigate()
  const navigationType = useNavigationType()

  const [stack, setStack] = useState<NavHistoryEntry[]>(() => {
    const stored = loadStoredStack().filter((e) => !isSensitiveTokenPath(e.pathname))
    if (isSensitiveTokenPath(loc.pathname)) {
      return stored
    }
    const current = makeEntry(loc.pathname, loc.search, loc.hash)
    if (stored.length === 0) {
      const initial = [current]
      saveStoredStack(initial)
      return initial
    }
    const top = stored[stored.length - 1]
    if (top.identity === current.identity) {
      const next = [...stored.slice(0, -1), current]
      saveStoredStack(next)
      return next
    }
    const next = trimStack([...stored, current])
    saveStoredStack(next)
    return next
  })

  const stackRef = useRef<NavHistoryEntry[]>(stack)
  stackRef.current = stack
  const pendingBackTargetRef = useRef<string | null>(null)
  const activeScrollKeyRef = useRef<string>(makeScrollKey(loc.pathname, loc.search))
  const isProgrammaticScrollRef = useRef<boolean>(false)

  // Synchronously classify whether the current navigation (`loc.key`) is a Back/POP
  // return so child pages can restore cached list snapshots on their very first render.
  const navIntentRef = useRef<{
    locKey: string
    isBack: boolean
    restoreY: number | null
  }>({
    locKey: loc.key,
    isBack: false,
    restoreY: null,
  })

  const currentHref = `${loc.pathname || '/'}${loc.search || ''}${loc.hash || ''}`
  const currentScrollKey = makeScrollKey(loc.pathname, loc.search)

  if (navIntentRef.current.locKey !== loc.key) {
    const isGoBackMatch =
      pendingBackTargetRef.current !== null &&
      (pendingBackTargetRef.current === currentHref ||
        makeScrollKey(
          new URL(pendingBackTargetRef.current, 'https://malody.invalid').pathname,
          new URL(pendingBackTargetRef.current, 'https://malody.invalid').search,
        ) === currentScrollKey)
    const savedY = readRouteScroll(currentScrollKey)
    const isPopBack = navigationType === 'POP' && savedY !== undefined
    const isBack = isGoBackMatch || isPopBack
    navIntentRef.current = {
      locKey: loc.key,
      isBack,
      restoreY: isBack ? (savedY ?? 0) : null,
    }
  }

  const isRestoringBack = navIntentRef.current.isBack
  const restoreScrollY = navIntentRef.current.restoreY

  // Ensure browser's native scrollRestoration does not fight SPA restoration.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if ('scrollRestoration' in window.history) {
      try {
        window.history.scrollRestoration = 'manual'
      } catch {
        // Ignore restricted history environments
      }
    }
  }, [])

  // Track live scroll position for the active route so leaving via any link,
  // navigate(), or browser Back/Forward preserves the exact scrollY.
  useEffect(() => {
    activeScrollKeyRef.current = currentScrollKey
  }, [currentScrollKey])

  useEffect(() => {
    if (typeof window === 'undefined') return
    let rafId: number | null = null
    const handleScroll = () => {
      if (isProgrammaticScrollRef.current) return
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        if (isProgrammaticScrollRef.current) return
        saveRouteScroll(activeScrollKeyRef.current, window.scrollY)
      })
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [])

  const saveCurrentScroll = useCallback(() => {
    if (typeof window === 'undefined' || isProgrammaticScrollRef.current) return
    saveRouteScroll(activeScrollKeyRef.current, window.scrollY)
  }, [])

  const markRestoringScroll = useCallback((active: boolean) => {
    isProgrammaticScrollRef.current = active
  }, [])

  useEffect(() => {
    if (isSensitiveTokenPath(loc.pathname)) {
      pendingBackTargetRef.current = null
      return
    }
    const current = makeEntry(loc.pathname, loc.search, loc.hash)
    const prev = stackRef.current

    // Pop initiated by our own goBack() -> stack already popped, just sync href
    if (pendingBackTargetRef.current !== null && pendingBackTargetRef.current === current.href) {
      pendingBackTargetRef.current = null
      const top = prev[prev.length - 1]
      if (top && top.href !== current.href && top.identity === current.identity) {
        const next = [...prev.slice(0, -1), current]
        stackRef.current = next
        setStack(next)
        saveStoredStack(next)
      }
      return
    }
    pendingBackTargetRef.current = null

    if (prev.length === 0) {
      const next = [current]
      stackRef.current = next
      setStack(next)
      saveStoredStack(next)
      return
    }

    const top = prev[prev.length - 1]
    if (top.href === current.href) {
      return
    }

    // Browser native Back/Forward (POP): sync stack to matched ancestor if present
    if (navigationType === 'POP') {
      let matchIdx = -1
      for (let i = prev.length - 2; i >= 0; i -= 1) {
        if (prev[i].href === current.href || prev[i].identity === current.identity) {
          matchIdx = i
          break
        }
      }
      if (matchIdx >= 0) {
        const next = [...prev.slice(0, matchIdx), current]
        stackRef.current = next
        setStack(next)
        saveStoredStack(next)
        return
      }
    }

    // REPLACE or same-page filter/pagination/tab change: update top entry in place
    if (navigationType === 'REPLACE' || top.identity === current.identity) {
      const next = [...prev.slice(0, -1), current]
      stackRef.current = next
      setStack(next)
      saveStoredStack(next)
      return
    }

    // Normal forward navigation: push and cap at MAX_BACK_STEPS (10 steps back)
    const next = trimStack([...prev, current])
    stackRef.current = next
    setStack(next)
    saveStoredStack(next)
  }, [loc.pathname, loc.search, loc.hash, navigationType])

  const goBack = useCallback(
    (fallback = '/') => {
      if (typeof window !== 'undefined' && !isProgrammaticScrollRef.current) {
        saveRouteScroll(activeScrollKeyRef.current, window.scrollY)
      }
      const safeFallback =
        sanitizeHref(fallback, { allowExternal: false, allowHash: true })?.href ?? '/'
      const currentStack = stackRef.current
      if (currentStack.length > 1) {
        const target = currentStack[currentStack.length - 2]
        const safeTarget = sanitizeHref(target.href, { allowExternal: false, allowHash: true })
        if (safeTarget && safeTarget.href.startsWith('/')) {
          const nextStack = currentStack.slice(0, -1)
          stackRef.current = nextStack
          setStack(nextStack)
          saveStoredStack(nextStack)
          pendingBackTargetRef.current = safeTarget.href
          nav(safeTarget.href)
          return
        }
      }
      // No tracked history left (direct landing or reached 10-step limit): go to semantic fallback
      nav(safeFallback, { replace: true })
    },
    [nav]
  )

  const value = useMemo<NavHistoryContextValue>(() => {
    const previousEntry = stack.length > 1 ? stack[stack.length - 2] : null
    return {
      stack,
      previousEntry,
      canGoBack: previousEntry !== null,
      backDepth: Math.max(0, stack.length - 1),
      isRestoringBack,
      restoreScrollY,
      saveCurrentScroll,
      markRestoringScroll,
      goBack,
    }
  }, [
    stack,
    isRestoringBack,
    restoreScrollY,
    saveCurrentScroll,
    markRestoringScroll,
    goBack,
  ])

  return (
    <NavHistoryContext.Provider value={value}>
      {children}
      <RouteScrollManager />
    </NavHistoryContext.Provider>
  )
}

function RouteScrollManager() {
  const loc = useLocation()
  const historyCtx = useContext(NavHistoryContext)
  const prevPathRef = useRef<string>(loc.pathname)
  const prevKeyRef = useRef<string>(loc.key)

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return
    const pathChanged = prevPathRef.current !== loc.pathname
    const keyChanged = prevKeyRef.current !== loc.key
    prevPathRef.current = loc.pathname
    prevKeyRef.current = loc.key
    if (!keyChanged && !pathChanged) return

    const isBack = Boolean(historyCtx?.isRestoringBack)
    const targetY = historyCtx?.restoreScrollY

    if (!isBack) {
      historyCtx?.markRestoringScroll(false)
      if (pathChanged && !loc.hash) {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
      return
    }

    if (targetY === null || targetY === undefined || targetY <= 0) {
      historyCtx?.markRestoringScroll(false)
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }

    // Immediate frame-0 restore (lands pixel-exact immediately for cached lists!)
    historyCtx?.markRestoringScroll(true)
    window.scrollTo({ top: targetY, behavior: 'auto' })

    const isReached = () => {
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      return maxY >= targetY - 2 && Math.abs(window.scrollY - targetY) <= 2
    }

    if (isReached()) {
      const releaseId = window.requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' })
        historyCtx?.markRestoringScroll(false)
      })
      return () => {
        window.cancelAnimationFrame(releaseId)
        historyCtx?.markRestoringScroll(false)
      }
    }

    // Async page still growing (e.g. ChartPage / SongPage / PlayerPage / WikiPage):
    // re-apply as layout height expands, cancelling immediately on manual user input.
    let cancelled = false
    let settleTimer: number | null = null
    let rafId: number | null = null
    const deadline = performance.now() + 2400

    const finish = () => {
      if (cancelled) return
      cancelled = true
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer)
        settleTimer = null
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      ro?.disconnect()
      window.removeEventListener('wheel', cancelOnUser)
      window.removeEventListener('touchstart', cancelOnUser)
      window.removeEventListener('pointerdown', cancelOnUser)
      window.removeEventListener('keydown', cancelOnKey)
      historyCtx?.markRestoringScroll(false)
    }

    const cancelOnUser = () => finish()
    const cancelOnKey = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        finish()
      }
    }

    const applyTarget = () => {
      if (cancelled) return
      window.scrollTo({ top: targetY, behavior: 'auto' })
      if (isReached()) {
        if (settleTimer !== null) window.clearTimeout(settleTimer)
        settleTimer = window.setTimeout(finish, 180)
      } else if (performance.now() >= deadline) {
        finish()
      }
    }

    const scheduleApply = () => {
      if (cancelled || rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        applyTarget()
      })
    }

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => scheduleApply())
        : null
    ro?.observe(document.documentElement)

    window.addEventListener('wheel', cancelOnUser, { passive: true })
    window.addEventListener('touchstart', cancelOnUser, { passive: true })
    window.addEventListener('pointerdown', cancelOnUser, { passive: true })
    window.addEventListener('keydown', cancelOnKey)

    const hardStopTimer = window.setTimeout(finish, 2500)
    scheduleApply()

    return () => {
      window.clearTimeout(hardStopTimer)
      finish()
    }
  }, [loc.key, loc.pathname, loc.hash, historyCtx])

  return null
}

/**
 * Legacy export kept for `main.tsx` compatibility; scroll management now runs
 * inside `RouterProvider` (`RouteScrollManager`) so it has full `NavHistoryContext`.
 */
export function ScrollToTop() {
  return null
}

export function useRouter() {
  const loc = useLocation()
  const nav = useNavigate()
  const historyCtx = useContext(NavHistoryContext)

  const fallbackGoBack = useCallback(
    (fallback = '/') => {
      if (historyCtx) {
        historyCtx.goBack(fallback)
        return
      }
      nav(fallback || '/')
    },
    [historyCtx, nav]
  )

  return useMemo(
    () => ({
      location: {
        pathname: loc.pathname || '/',
        search: loc.search || '',
        hash: loc.hash || '',
      } as RouterLocation,
      navigate: (to: string, opts?: { replace?: boolean; transition?: boolean }) => {
        historyCtx?.saveCurrentScroll()
        nav(to, { replace: Boolean(opts?.replace) })
      },
      replace: (to: string) => {
        historyCtx?.saveCurrentScroll()
        nav(to, { replace: true })
      },
      previousEntry: historyCtx?.previousEntry ?? null,
      canGoBack: historyCtx?.canGoBack ?? false,
      backDepth: historyCtx?.backDepth ?? 0,
      isRestoringBack: historyCtx?.isRestoringBack ?? false,
      goBack: fallbackGoBack,
    }),
    [
      loc.pathname,
      loc.search,
      loc.hash,
      nav,
      historyCtx,
      fallbackGoBack,
    ]
  )
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string
}

export function Link({ href, onClick, target, rel, children, ...rest }: LinkProps) {
  const historyCtx = useContext(NavHistoryContext)
  const safe = sanitizeHref(href, { allowExternal: true, allowHash: true, allowMailto: true })

  if (!safe) {
    return (
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault()
          onClick?.(e)
        }}
        {...rest}
      >
        {children}
      </a>
    )
  }

  if (safe.href.startsWith('#') || safe.isExternal || target === '_blank') {
    const safeRel =
      target === '_blank' || safe.isExternal
        ? rel
          ? Array.from(new Set([...rel.split(/\s+/).filter(Boolean), 'noopener', 'noreferrer'])).join(' ')
          : 'noopener noreferrer'
        : rel
    return (
      <a href={safe.href} onClick={onClick} target={target} rel={safeRel} {...rest}>
        {children}
      </a>
    )
  }

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      historyCtx?.saveCurrentScroll()
    }
    onClick?.(e)
  }

  return (
    <RRLink to={safe.href} onClick={handleClick} target={target} rel={rel} {...rest}>
      {children}
    </RRLink>
  )
}
