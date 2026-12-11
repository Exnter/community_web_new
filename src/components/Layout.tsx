import { useEffect, type ReactNode } from 'react'
import { PageShell } from './PageShell'

export type ShellProps = {
  variant?: 'two-col' | 'wide' | 'simple'
  title?: string
  css?: string[]
  page?: string
  contCls?: string
  chead?: ReactNode
  sidebar?: ReactNode
  ad?: ReactNode
  footerExtra?: ReactNode
  simpleFrame?: boolean
  children: ReactNode
}

const SITE_TITLE = 'Malody V · Community'

export function Shell({
  variant = 'two-col',
  title,
  page,
  contCls = '',
  chead,
  sidebar,
  children,
}: ShellProps) {
  useEffect(() => {
    document.title = title ? `${title} · Malody V` : SITE_TITLE
  }, [title])

  const hasSidebar = variant === 'two-col' && Boolean(sidebar)

  return (
    <PageShell>
      <div
        className={`v3-clarity-page${page ? ` v3-page-${page}` : ''}${variant === 'simple' ? ' is-simple' : ''}`}
      >
        {chead && <div className="v3-clarity-chead">{chead}</div>}
        <div className={`v3-clarity-layout${hasSidebar ? ' has-sidebar' : ''}`}>
          <div className={`v3-clarity-content${contCls ? ` ${contCls}` : ''}`}>
            {children}
          </div>
          {hasSidebar && <aside className="v3-clarity-sidebar">{sidebar}</aside>}
        </div>
      </div>
    </PageShell>
  )
}

export function DefaultSidebar({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <div className="v3-clarity-sidebar-box">{children}</div>
}
