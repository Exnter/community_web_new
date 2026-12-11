import { createContext, useContext, useLayoutEffect, type Context, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'

// Persist context identity across Vite HMR reloads so nested <PageShell>
// inside lazy-loaded V3 pages never renders a duplicate SiteHeader / SiteFooter.
const SHELL_CTX_KEY = Symbol.for('malody.clarity.PageShellPresenceContext')
const shellGlobal = globalThis as Record<symbol, unknown>
const PageShellPresenceContext: Context<boolean> =
  (shellGlobal[SHELL_CTX_KEY] as Context<boolean> | undefined) ??
  (() => {
    const ctx = createContext(false)
    shellGlobal[SHELL_CTX_KEY] = ctx
    return ctx
  })()

export function PageShell({ children }: { children: ReactNode }) {
  const alreadyInsideShell = useContext(PageShellPresenceContext)
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    if (alreadyInsideShell) return
    document.title = 'Malody V · Community'
  }, [alreadyInsideShell, pathname])

  if (alreadyInsideShell) {
    return <>{children}</>
  }

  return (
    <PageShellPresenceContext.Provider value={true}>
      <div className="sky-atmosphere" aria-hidden="true" />
      <SiteHeader />
      <main className="portal-main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </PageShellPresenceContext.Provider>
  )
}

export default PageShell
