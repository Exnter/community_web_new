import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import { sanitizeHref } from '../utils/security'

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

const saveStoredStack = (entries: NavHistoryEntry[]) => {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

type NavHistoryContextValue = {
  stack: NavHistoryEntry[]
  previousEntry: NavHistoryEntry | null
  canGoBack: boolean
  backDepth: number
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
    const current = makeEntry(loc.pathname, loc.search, loc.hash)
    const stored = loadStoredStack()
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

  useEffect(() => {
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
      goBack,
    }
  }, [stack, goBack])

  return <NavHistoryContext.Provider value={value}>{children}</NavHistoryContext.Provider>
}

export function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pathname])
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
        nav(to, { replace: Boolean(opts?.replace) })
      },
      replace: (to: string) => {
        nav(to, { replace: true })
      },
      previousEntry: historyCtx?.previousEntry ?? null,
      canGoBack: historyCtx?.canGoBack ?? false,
      backDepth: historyCtx?.backDepth ?? 0,
      goBack: fallbackGoBack,
    }),
    [
      loc.pathname,
      loc.search,
      loc.hash,
      nav,
      historyCtx?.previousEntry,
      historyCtx?.canGoBack,
      historyCtx?.backDepth,
      fallbackGoBack,
    ]
  )
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string
}

export function Link({ href, onClick, target, rel, children, ...rest }: LinkProps) {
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
    onClick?.(e)
  }

  return (
    <RRLink to={safe.href} onClick={handleClick} target={target} rel={rel} {...rest}>
      {children}
    </RRLink>
  )
}
