import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'

export type AmbientColorSupportEnv = {
  hasWindow: boolean
  hasDocument: boolean
  supportsCssFilterUrl: boolean
  supportsCssMaskImage: boolean
  supportsSvgFilterPrimitives: boolean
  hasFilterDefsInDom: boolean
  computedFilterAccepted: boolean
  isReducedTransparencyOrForcedColors: boolean
  isFineDesktopViewport: boolean
  isWebKitEngine: boolean
}

export const DESKTOP_AMBIENT_MEDIA_QUERY =
  '(hover: hover) and (pointer: fine) and (min-width: 769px)'
const REDUCED_TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)'
const FORCED_COLORS_QUERY = '(forced-colors: active)'

/**
 * Pure capability decision for Rec.709 SVG iso-luminance cover ambient color
 * (`.ambient-geo-banner-wash` and `.bm-pop-tint`).
 *
 * Returns `true` ONLY when the device and browser cleanly support SVG `filter: url(#...)`
 * on HTML `<img>` elements together with CSS `mask-image`. On any unsupported mobile,
 * tablet (including iPadOS), WebKit/Safari, or legacy/restricted PC browser, returns
 * `false` so cover ambient color is disabled outright instead of showing muddy or
 * unfiltered cover textures.
 */
export function evaluateAmbientColorSupport(env: AmbientColorSupportEnv): boolean {
  if (!env.hasWindow || !env.hasDocument) return false
  if (env.isReducedTransparencyOrForcedColors) return false
  if (!env.isFineDesktopViewport) return false
  if (env.isWebKitEngine) return false
  if (!env.supportsCssFilterUrl) return false
  if (!env.supportsCssMaskImage) return false
  if (!env.supportsSvgFilterPrimitives) return false
  if (!env.hasFilterDefsInDom) return false
  if (!env.computedFilterAccepted) return false
  return true
}

export function detectWebKitEngine(params: {
  userAgent: string
  vendor?: string
  supportsWebkitTouchCallout: boolean
  isFirefox?: boolean
}): boolean {
  if (params.isFirefox) return false
  if (params.supportsWebkitTouchCallout) return true
  if (params.vendor === 'Apple Computer, Inc.') return true
  const ua = params.userAgent
  // Catch desktop/embedded AppleWebKit (Safari, WKWebView, GNOME Web) while excluding Blink & Gecko
  if (/AppleWebKit\//i.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Android|Firefox\//i.test(ua)) {
    return true
  }
  return false
}

function probeComputedSvgFilterSupport(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  const root = document.documentElement
  if (
    !root ||
    typeof root.appendChild !== 'function' ||
    typeof document.createElement !== 'function' ||
    typeof window.getComputedStyle !== 'function'
  ) {
    return false
  }
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.position = 'fixed'
  probe.style.pointerEvents = 'none'
  probe.style.opacity = '0'
  probe.style.width = '1px'
  probe.style.height = '1px'
  probe.style.filter = 'url("#clarity-geo-tint-eq")'
  root.appendChild(probe)
  try {
    const computed = window.getComputedStyle(probe).filter
    return typeof computed === 'string' && computed !== '' && computed !== 'none' && computed.includes('url(')
  } catch {
    return false
  } finally {
    probe.remove()
  }
}

let cachedStaticCapabilities:
  | {
      supportsCssFilterUrl: boolean
      supportsCssMaskImage: boolean
      supportsSvgFilterPrimitives: boolean
      isWebKitEngine: boolean
    }
  | undefined

function readStaticCapabilities() {
  if (cachedStaticCapabilities) return cachedStaticCapabilities
  const cssSupports =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? (prop: string, val: string) => {
          try {
            return CSS.supports(prop, val)
          } catch {
            return false
          }
        }
      : () => false

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  const vendor = typeof navigator !== 'undefined' ? navigator.vendor || '' : ''
  const isFirefox = /Firefox\//i.test(ua) || cssSupports('-moz-appearance', 'none')

  cachedStaticCapabilities = {
    supportsCssFilterUrl: cssSupports('filter', 'url(#clarity-geo-tint-eq)'),
    supportsCssMaskImage:
      cssSupports('mask-image', 'linear-gradient(to top, #000, transparent)') ||
      cssSupports('-webkit-mask-image', 'linear-gradient(to top, #000, transparent)'),
    supportsSvgFilterPrimitives:
      typeof SVGSVGElement !== 'undefined' &&
      typeof SVGFilterElement !== 'undefined' &&
      typeof SVGFEGaussianBlurElement !== 'undefined' &&
      typeof SVGFEComponentTransferElement !== 'undefined' &&
      typeof SVGFEColorMatrixElement !== 'undefined',
    isWebKitEngine: detectWebKitEngine({
      userAgent: ua,
      vendor,
      supportsWebkitTouchCallout: cssSupports('-webkit-touch-callout', 'none'),
      isFirefox,
    }),
  }
  return cachedStaticCapabilities
}

let cachedComputedFilterResult: boolean | undefined

export function detectAmbientColorSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  const statics = readStaticCapabilities()
  const hasFilterDefsInDom =
    typeof document.getElementById === 'function' &&
    document.getElementById('clarity-geo-tint-eq') !== null &&
    document.getElementById('clarity-pop-tint-eq') !== null

  if (cachedComputedFilterResult === undefined && hasFilterDefsInDom) {
    cachedComputedFilterResult = probeComputedSvgFilterSupport()
  }

  const mm = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : undefined
  const isFineDesktopViewport = mm ? mm(DESKTOP_AMBIENT_MEDIA_QUERY).matches : false
  const isReducedTransparencyOrForcedColors = mm
    ? mm(REDUCED_TRANSPARENCY_QUERY).matches || mm(FORCED_COLORS_QUERY).matches
    : false

  return evaluateAmbientColorSupport({
    hasWindow: true,
    hasDocument: true,
    supportsCssFilterUrl: statics.supportsCssFilterUrl,
    supportsCssMaskImage: statics.supportsCssMaskImage,
    supportsSvgFilterPrimitives: statics.supportsSvgFilterPrimitives,
    hasFilterDefsInDom,
    computedFilterAccepted: cachedComputedFilterResult === true,
    isReducedTransparencyOrForcedColors,
    isFineDesktopViewport,
    isWebKitEngine: statics.isWebKitEngine,
  })
}

let currentSupported = false
const subscribers = new Set<() => void>()
let teardownMediaListeners: (() => void) | null = null

function refreshAmbientColorSupport(syncRoot = false): boolean {
  const next = detectAmbientColorSupport()
  if (syncRoot && typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.ambientColor = next ? 'on' : 'off'
  }
  if (next !== currentSupported) {
    currentSupported = next
    subscribers.forEach((fn) => fn())
  }
  return currentSupported
}

function subscribeAmbientSupport(listener: () => void): () => void {
  subscribers.add(listener)
  if (!teardownMediaListeners && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const queries = [
      window.matchMedia(DESKTOP_AMBIENT_MEDIA_QUERY),
      window.matchMedia(REDUCED_TRANSPARENCY_QUERY),
      window.matchMedia(FORCED_COLORS_QUERY),
    ]
    const onChange = () => {
      refreshAmbientColorSupport(true)
    }
    const cleanups = queries.map((mq) => {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange)
        return () => mq.removeEventListener('change', onChange)
      }
      mq.addListener(onChange)
      return () => mq.removeListener(onChange)
    })
    teardownMediaListeners = () => {
      cleanups.forEach((fn) => fn())
      teardownMediaListeners = null
    }
  }
  return () => {
    subscribers.delete(listener)
    if (subscribers.size === 0 && teardownMediaListeners) {
      teardownMediaListeners()
    }
  }
}

const getSnapshot = () => currentSupported
const getServerSnapshot = () => false
const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof document.getElementById === 'function'
    ? useLayoutEffect
    : useEffect

export function useAmbientColorSupport(syncRootAttribute = false): boolean {
  const supported = useSyncExternalStore(subscribeAmbientSupport, getSnapshot, getServerSnapshot)

  useIsomorphicLayoutEffect(() => {
    refreshAmbientColorSupport(syncRootAttribute)
  }, [syncRootAttribute])

  return supported
}
