import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { sanitizeHref } from '../utils/security'

export type RouteLocation = {
  pathname: string
  search: string
  hash: string
  key: number
}

type NavigateOptions = {
  replace?: boolean
  transition?: boolean
}

type RouterContextValue = {
  location: RouteLocation
  navigate: (to: string, options?: NavigateOptions) => void
}

const RouterContext = createContext<RouterContextValue | undefined>(undefined)

const readLocation = (key = 0): RouteLocation => ({
  pathname: window.location.pathname || '/',
  search: window.location.search || '',
  hash: window.location.hash || '',
  key,
})

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<RouteLocation>(() => readLocation(0))

  useEffect(() => {
    const onPopState = () => {
      setLocation((prev) => readLocation(prev.key + 1))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((to: string, options?: NavigateOptions) => {
    if (!to) return
    const safe = sanitizeHref(to, { allowExternal: true, allowHash: true, allowMailto: false })
    if (!safe) return

    if (safe.isExternal) {
      window.open(safe.href, '_blank', 'noopener,noreferrer')
      return
    }

    let url: URL
    try {
      url = new URL(safe.href, window.location.origin)
      if (url.origin !== window.location.origin) return
    } catch {
      return
    }
    const targetFull = `${url.pathname}${url.search}${url.hash}`
    const currentFull = `${window.location.pathname}${window.location.search}${window.location.hash}`

    if (targetFull === currentFull) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    const commit = () => {
      if (options?.replace) {
        window.history.replaceState(null, '', targetFull)
      } else {
        window.history.pushState(null, '', targetFull)
      }
      setLocation((prev) => readLocation(prev.key + 1))
      if (!url.hash) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
      }
    }

    const useTransition = options?.transition !== false
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> }
    }

    if (useTransition && typeof doc.startViewTransition === 'function' && !prefersReducedMotion()) {
      const root = document.documentElement
      root.classList.add('is-vt')
      try {
        const vt = doc.startViewTransition(() => {
          commit()
        })
        vt.finished.finally(() => {
          root.classList.remove('is-vt')
        })
      } catch {
        root.classList.remove('is-vt')
        commit()
      }
    } else {
      commit()
    }
  }, [])

  const value = useMemo(() => ({ location, navigate }), [location, navigate])
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
}

export const useRouter = () => {
  const ctx = useContext(RouterContext)
  if (!ctx) throw new Error('useRouter must be used within RouterProvider')
  return ctx
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  replace?: boolean
}

export function Link({ href, replace, onClick, target, rel, ...rest }: LinkProps) {
  const { navigate } = useRouter()
  const safe = sanitizeHref(href, { allowExternal: true, allowHash: true, allowMailto: true })
  const safeHref = safe?.href ?? '#'
  const resolvedTarget = safe?.isExternal ? (target ?? '_blank') : target
  const resolvedRel = safe?.isExternal || resolvedTarget === '_blank'
    ? (rel ?? 'noopener noreferrer')
    : rel

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented) return
    if (!safe) {
      event.preventDefault()
      return
    }
    if (resolvedTarget && resolvedTarget !== '_self') return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return
    }
    if (safe.isExternal) {
      return
    }
    event.preventDefault()
    navigate(safe.href, { replace })
  }

  return (
    <a
      href={safeHref}
      target={resolvedTarget}
      rel={resolvedRel}
      onClick={handleClick}
      {...rest}
    />
  )
}
