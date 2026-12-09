import type { ReactNode } from 'react'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="sky-atmosphere" aria-hidden="true" />
      <SiteHeader />
      <main className="portal-main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </>
  )
}

export default PageShell
