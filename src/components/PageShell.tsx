import { createContext, useContext, useLayoutEffect, type Context, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'
import AmbientGeoBackdrop from './AmbientGeoBackdrop'
import MobileWipNotice from './MobileWipNotice'
import FeedbackFab from './FeedbackFab'
import { AmbientBackdropProvider } from '../context/AmbientBackdropContext'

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
  const { pathname, search } = useLocation()

  useLayoutEffect(() => {
    if (alreadyInsideShell) return
    document.title = 'Malody V · Community'
    // Firefox Bug 652991: after SPA history.pushState navigation (or in external CSS),
    // bare url(#id) filter fragments can lose resolution in Gecko. Sync to live docBase#id
    // in Firefox only so Chrome/Safari keep zero-churn bare #id references.
    const isFirefox =
      typeof navigator !== 'undefined' &&
      (/Firefox\//i.test(navigator.userAgent) ||
        (typeof CSS !== 'undefined' && CSS.supports('-moz-appearance', 'none')))
    if (!isFirefox) return
    const root = document.documentElement
    const docBase = `${pathname}${search}`
    root.style.setProperty('--flt-bm-bg-eq', `url("${docBase}#clarity-bm-bg-eq")`)
    root.style.setProperty('--flt-pop-tint-eq', `url("${docBase}#clarity-pop-tint-eq")`)
    root.style.setProperty('--flt-pop-tint-eq-dark', `url("${docBase}#clarity-pop-tint-eq-dark")`)
    root.style.setProperty('--flt-geo-tint-eq', `url("${docBase}#clarity-geo-tint-eq")`)
    root.style.setProperty('--flt-geo-tint-eq-dark', `url("${docBase}#clarity-geo-tint-eq-dark")`)
  }, [alreadyInsideShell, pathname, search])

  if (alreadyInsideShell) {
    return <>{children}</>
  }

  return (
    <PageShellPresenceContext.Provider value={true}>
      <AmbientBackdropProvider>
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          focusable="false"
          style={{
            position: 'absolute',
            width: 0,
            height: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
        <defs>
          {/* Single-Scale Retinex luminance equalization for .bm-card-bg:
              subtracts blurred local luminance while preserving RGB hue so
              dark and bright covers render with uniform subtle presence.
              Inverts localLuma first so arithmetic feComposite keeps A_out === 1.0
              (prevents premultiplied-alpha mismatch in Firefox/Gecko vs Chromium/Skia). */}
          <filter
            id="clarity-bm-bg-eq"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feColorMatrix in="SourceGraphic" type="saturate" values="0" result="luma" />
            <feGaussianBlur in="luma" stdDeviation="10" edgeMode="duplicate" result="localLuma" />
            <feComponentTransfer in="localLuma" result="invLuma">
              <feFuncR type="linear" slope="-1" intercept="1" />
              <feFuncG type="linear" slope="-1" intercept="1" />
              <feFuncB type="linear" slope="-1" intercept="1" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feComposite
              in="SourceGraphic"
              in2="invLuma"
              operator="arithmetic"
              k1="0"
              k2="0.84"
              k3="0.58"
              k4="-0.16"
              result="equalized"
            />
            <feComponentTransfer in="equalized">
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
          </filter>
          {/* Perceptual Rec.709 iso-luminance color-averaging filters for beatmap hover popover tint.
              Spatially averages the cover via Gaussian blur, lifts dark hues gently (gamma 0.72),
              then projects every pixel's pure zero-luminance chroma (C - Y_709) onto a constant
              perceived lightness plane (Y0 = 0.958 light / 0.165 dark) so deep blue, dark crimson,
              bright pink, and gold all look equally airy to the human eye (zero CORS needed). */}
          <filter
            id="clarity-pop-tint-eq"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="22" edgeMode="duplicate" result="avg" />
            <feComponentTransfer in="avg" result="lifted">
              <feFuncR type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feColorMatrix
              in="lifted"
              type="matrix"
              values="0.1969 -0.1788 -0.0181 0 0.958
                      -0.0532 0.0712 -0.0180 0 0.958
                      -0.0532 -0.1788 0.2320 0 0.958
                      0 0 0 1 0"
            />
          </filter>
          <filter
            id="clarity-pop-tint-eq-dark"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="22" edgeMode="duplicate" result="avg" />
            <feComponentTransfer in="avg" result="lifted">
              <feFuncR type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent="0.72" offset="0" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feColorMatrix
              in="lifted"
              type="matrix"
              values="0.1732 -0.1573 -0.0159 0 0.165
                      -0.0468 0.0627 -0.0159 0 0.165
                      -0.0468 -0.1573 0.2041 0 0.165
                      0 0 0 1 0"
            />
          </filter>
          {/* Lightweight single-pass Rec.709 iso-luminance color-averaging filters for the static
              bottom banner horizon wash (stdDeviation=14, rasterized once on image load, zero motion).
              Anchored to exact --canvas cool white-point (#F5F6F8 = 0.961,0.965,0.973 light;
              #0E1014 = 0.055,0.063,0.078 dark) so neutral/black banner regions stay 100% spotless
              with zero yellow-gray smudge while chromatic banner hues emerge cleanly. */}
          <filter
            id="clarity-geo-tint-eq"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="14" edgeMode="duplicate" result="avg" />
            <feComponentTransfer in="avg" result="lifted">
              <feFuncR type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feColorMatrix
              in="lifted"
              type="matrix"
              values="0.1575 -0.1430 -0.0145 0 0.961
                      -0.0425 0.0570 -0.0145 0 0.965
                      -0.0425 -0.1430 0.1855 0 0.973
                      0 0 0 1 0"
            />
          </filter>
          <filter
            id="clarity-geo-tint-eq-dark"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="14" edgeMode="duplicate" result="avg" />
            <feComponentTransfer in="avg" result="lifted">
              <feFuncR type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent="0.74" offset="0" />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
            <feColorMatrix
              in="lifted"
              type="matrix"
              values="0.1417 -0.1287 -0.0130 0 0.088
                      -0.0383 0.0513 -0.0130 0 0.096
                      -0.0383 -0.1287 0.1670 0 0.114
                      0 0 0 1 0"
            />
          </filter>
        </defs>
      </svg>
      <div className="sky-atmosphere" aria-hidden="true" />
      <AmbientGeoBackdrop />
      <SiteHeader />
      <main className="portal-main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
      <MobileWipNotice />
      <FeedbackFab />
      </AmbientBackdropProvider>
    </PageShellPresenceContext.Provider>
  )
}

export default PageShell
