import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  resolveAmbientPalette,
  useAmbientBackdropState,
  type AmbientTone,
} from '../context/AmbientBackdropContext'
import { useAmbientColorSupport } from '../utils/ambientSupport'

type RotatedParaSpec = {
  /** Top 45-degree peak x in 1920x680 viewBox (includes horizontal bleed for parallax) */
  cx: number
  /** Top 45-degree peak y (smaller = rises higher from bottom edge y=680) */
  peakY: number
  /** Down-right (+45 deg) side length */
  a: number
  /** Down-left (-45 deg) side length (a !== b yields an elongated 45-degree parallelogram) */
  b: number
  /** Local polygon opacity inside the layer */
  opacity: number
  /** Optional luminous white crystal highlight facet (light theme freshness, zero dirt) */
  highlight?: boolean
}

const VB_W = 1920
const VB_H = 1080

// Every polygon has ONLY exact +45 deg and -45 deg edges inside a full-height 1920x1080 viewBox,
// with all peaks positioned in the lower half (y >= 560) so NO peak can ever be clipped horizontally
// by the container top on any aspect ratio (16:10, 16:9, 21:9 ultrawide, 4K).
// Layer 1 (Far): Monumental overlapping 45-degree parallelograms across the bottom horizon
const FAR_PARAS: RotatedParaSpec[] = [
  { cx: 40, peakY: 560, a: 620, b: 340, opacity: 0.42 },
  { cx: 360, peakY: 630, a: 320, b: 560, opacity: 0.34 },
  { cx: 690, peakY: 690, a: 540, b: 280, opacity: 0.28 },
  { cx: 1020, peakY: 710, a: 280, b: 520, opacity: 0.26 },
  { cx: 1340, peakY: 640, a: 560, b: 310, opacity: 0.34 },
  { cx: 1680, peakY: 570, a: 350, b: 600, opacity: 0.4 },
  { cx: 1960, peakY: 590, a: 520, b: 360, opacity: 0.38 },
]

// Layer 2 (Mid): Large overlapping 45-degree parallelograms creating crystalline facet intersections
const MID_PARAS: RotatedParaSpec[] = [
  { cx: -60, peakY: 610, a: 520, b: 240, opacity: 0.5 },
  { cx: 210, peakY: 685, a: 230, b: 480, opacity: 0.44 },
  { cx: 470, peakY: 745, a: 440, b: 210, opacity: 0.36 },
  { cx: 740, peakY: 790, a: 210, b: 420, opacity: 0.32 },
  { cx: 980, peakY: 805, a: 430, b: 220, opacity: 0.3 },
  { cx: 1210, peakY: 755, a: 220, b: 460, opacity: 0.38 },
  { cx: 1490, peakY: 680, a: 480, b: 230, opacity: 0.44 },
  { cx: 1770, peakY: 620, a: 250, b: 520, opacity: 0.48 },
  // Subtle luminous white glass highlights (prevents any dingy gray build-up on light canvas)
  { cx: 310, peakY: 750, a: 360, b: 175, opacity: 0.32, highlight: true },
  { cx: 1120, peakY: 775, a: 185, b: 380, opacity: 0.28, highlight: true },
  { cx: 1610, peakY: 730, a: 350, b: 175, opacity: 0.32, highlight: true },
]

// Layer 3 (Near): Crisp foreground 45-degree parallelogram blades with deepest parallax
const NEAR_PARAS: RotatedParaSpec[] = [
  { cx: 95, peakY: 710, a: 410, b: 175, opacity: 0.56 },
  { cx: 390, peakY: 785, a: 170, b: 390, opacity: 0.44 },
  { cx: 660, peakY: 835, a: 360, b: 165, opacity: 0.36 },
  { cx: 950, peakY: 855, a: 165, b: 350, opacity: 0.34 },
  { cx: 1270, peakY: 815, a: 380, b: 175, opacity: 0.42 },
  { cx: 1550, peakY: 745, a: 180, b: 420, opacity: 0.5 },
  { cx: 1840, peakY: 695, a: 400, b: 185, opacity: 0.54 },
  { cx: 610, peakY: 870, a: 150, b: 320, opacity: 0.34, highlight: true },
  { cx: 1410, peakY: 840, a: 320, b: 155, opacity: 0.34, highlight: true },
]

function rotatedParaPoints({ cx, peakY, a, b }: RotatedParaSpec): string {
  // Top -> Right (+45 deg) -> Bottom (-45 deg) -> Left (+45 deg) -> Top (-45 deg)
  const x1 = cx
  const y1 = peakY
  const x2 = cx + a
  const y2 = peakY + a
  const x3 = cx + a - b
  const y3 = peakY + a + b
  const x4 = cx - b
  const y4 = peakY + b
  return `${x1},${y1} ${x2},${y2} ${x3},${y3} ${x4},${y4}`
}

const FAR_POLYS = FAR_PARAS.map((p) => ({
  points: rotatedParaPoints(p),
  opacity: p.opacity,
  highlight: Boolean(p.highlight),
}))
const MID_POLYS = MID_PARAS.map((p) => ({
  points: rotatedParaPoints(p),
  opacity: p.opacity,
  highlight: Boolean(p.highlight),
}))
const NEAR_POLYS = NEAR_PARAS.map((p) => ({
  points: rotatedParaPoints(p),
  opacity: p.opacity,
  highlight: Boolean(p.highlight),
}))

function inferRouteTone(pathname: string): AmbientTone {
  if (pathname.startsWith('/score/event') || pathname.startsWith('/page/event')) return 'event'
  if (pathname.startsWith('/page/all/daily') || pathname.startsWith('/page/all/quest')) return 'daily'
  if (pathname.startsWith('/skin')) return 'skin'
  if (pathname.startsWith('/wiki') || pathname.startsWith('/page/tmpl') || pathname.startsWith('/page/cate')) {
    return 'wiki'
  }
  return 'brand'
}

export function AmbientGeoBackdrop() {
  const { pathname } = useLocation()
  const pageSpec = useAmbientBackdropState()
  const ambientColorSupported = useAmbientColorSupport(true)

  const farRef = useRef<SVGSVGElement>(null)
  const midRef = useRef<SVGSVGElement>(null)
  const nearRef = useRef<SVGSVGElement>(null)

  const [loadedImage, setLoadedImage] = useState<string | undefined>(undefined)
  const [imageReady, setImageReady] = useState(false)

  const effectiveTone = pageSpec.tone ?? inferRouteTone(pathname)
  const palette = useMemo(
    () => resolveAmbientPalette({ mode: pageSpec.mode, tone: effectiveTone }),
    [pageSpec.mode, effectiveTone],
  )

  const targetImage = ambientColorSupported ? pageSpec.imageUrl : undefined

  // Smoothly crossfade single static content-image wash on route/banner transitions
  useEffect(() => {
    if (!targetImage) {
      setImageReady(false)
      const timer = window.setTimeout(() => {
        setLoadedImage(undefined)
      }, 650)
      return () => window.clearTimeout(timer)
    }
    if (targetImage === loadedImage) {
      setImageReady(true)
      return
    }
    setLoadedImage(targetImage)
    setImageReady(false)
  }, [targetImage, loadedImage])

  // Pure GPU-compositor transform-only full-screen parallax (zero repaints, zero masks)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return

    const st = {
      rafId: null as number | null,
      lastTs: 0,
      tx: 0,
      ty: 0,
      fx: 0,
      fy: 0,
      mx: 0,
      my: 0,
      nx: 0,
      ny: 0,
    }

    const applyTransforms = () => {
      if (farRef.current) {
        farRef.current.style.transform = `translate3d(${(st.fx * -18).toFixed(2)}px, ${(st.fy * -9).toFixed(2)}px, 0)`
      }
      if (midRef.current) {
        midRef.current.style.transform = `translate3d(${(st.mx * -38).toFixed(2)}px, ${(st.my * -18).toFixed(2)}px, 0)`
      }
      if (nearRef.current) {
        nearRef.current.style.transform = `translate3d(${(st.nx * -60).toFixed(2)}px, ${(st.ny * -26).toFixed(2)}px, 0)`
      }
    }

    const startLoop = () => {
      if (st.rafId !== null) return
      st.lastTs = performance.now()
      const step = (now: number) => {
        const dt = Math.min(Math.max((now - st.lastTs) / 1000, 0.001), 0.05)
        st.lastTs = now
        const aFar = 1 - Math.exp(-dt * 0.9)
        const aMid = 1 - Math.exp(-dt * 1.25)
        const aNear = 1 - Math.exp(-dt * 1.65)

        st.fx += (st.tx - st.fx) * aFar
        st.fy += (st.ty - st.fy) * aFar
        st.mx += (st.tx - st.mx) * aMid
        st.my += (st.ty - st.my) * aMid
        st.nx += (st.tx - st.nx) * aNear
        st.ny += (st.ty - st.ny) * aNear

        applyTransforms()

        const settled =
          Math.abs(st.tx - st.fx) < 0.0008 &&
          Math.abs(st.ty - st.fy) < 0.0008 &&
          Math.abs(st.tx - st.mx) < 0.0008 &&
          Math.abs(st.ty - st.my) < 0.0008 &&
          Math.abs(st.tx - st.nx) < 0.0008 &&
          Math.abs(st.ty - st.ny) < 0.0008
        if (settled) {
          st.fx = st.mx = st.nx = st.tx
          st.fy = st.my = st.ny = st.ty
          applyTransforms()
          st.rafId = null
          return
        }
        st.rafId = window.requestAnimationFrame(step)
      }
      st.rafId = window.requestAnimationFrame(step)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const w = window.innerWidth || 1
      const h = window.innerHeight || 1
      st.tx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1))
      st.ty = Math.max(-1, Math.min(1, (e.clientY / h) * 2 - 1))
      startLoop()
    }

    const onPointerLeaveWindow = () => {
      st.tx = 0
      st.ty = 0
      startLoop()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeaveWindow, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeaveWindow)
      if (st.rafId !== null) {
        window.cancelAnimationFrame(st.rafId)
        st.rafId = null
      }
    }
  }, [])

  const hasImageTint = Boolean(ambientColorSupported && loadedImage && imageReady)

  return (
    <div
      className={`ambient-geo-backdrop${hasImageTint ? ' has-image-tint' : ''}`}
      aria-hidden="true"
      style={
        {
          '--geo-c1': palette.c1,
          '--geo-c2': palette.c2,
          '--geo-c3': palette.c3,
        } as React.CSSProperties
      }
    >
      {/* Single STATIC Rec.709 canvas-white-point anchored banner wash (only mounted when SVG filter support is verified) */}
      {ambientColorSupported && loadedImage && (
        <div className={`ambient-geo-banner-wash${hasImageTint ? ' is-ready' : ''}`}>
          <img
            src={loadedImage}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setImageReady(true)}
            onError={() => {
              setImageReady(false)
              setLoadedImage(undefined)
            }}
          />
        </div>
      )}

      {/* 3 pure-vector GPU-promoted 45-degree overlapping parallelogram layers (ZERO horizontal edges) */}
      <svg
        ref={farRef}
        className="ambient-geo-layer is-far"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="xMidYMax slice"
        focusable="false"
      >
        <defs>
          <linearGradient id="geo-grad-far" gradientUnits="userSpaceOnUse" x1="0" y1={VB_H} x2="260" y2="510">
            <stop offset="0%" stopColor="var(--geo-fill-far)" stopOpacity="0.062" />
            <stop offset="55%" stopColor="var(--geo-fill-mid)" stopOpacity="0.036" />
            <stop offset="100%" stopColor="var(--geo-fill-far)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {FAR_POLYS.map((poly, idx) => (
          <polygon
            key={idx}
            points={poly.points}
            fill="url(#geo-grad-far)"
            fillOpacity={poly.opacity}
          />
        ))}
      </svg>

      <svg
        ref={midRef}
        className="ambient-geo-layer is-mid"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="xMidYMax slice"
        focusable="false"
      >
        <defs>
          <linearGradient id="geo-grad-mid" gradientUnits="userSpaceOnUse" x1="180" y1={VB_H} x2="0" y2="550">
            <stop offset="0%" stopColor="var(--geo-fill-mid)" stopOpacity="0.054" />
            <stop offset="55%" stopColor="var(--geo-fill-near)" stopOpacity="0.032" />
            <stop offset="100%" stopColor="var(--geo-fill-mid)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="geo-hi-mid" gradientUnits="userSpaceOnUse" x1="140" y1={VB_H} x2="0" y2="610">
            <stop offset="0%" stopColor="var(--geo-hi)" stopOpacity="1" />
            <stop offset="65%" stopColor="var(--geo-hi)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--geo-hi)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {MID_POLYS.map((poly, idx) => (
          <polygon
            key={idx}
            points={poly.points}
            fill={poly.highlight ? 'url(#geo-hi-mid)' : 'url(#geo-grad-mid)'}
            fillOpacity={poly.opacity}
          />
        ))}
      </svg>

      <svg
        ref={nearRef}
        className="ambient-geo-layer is-near"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="xMidYMax slice"
        focusable="false"
      >
        <defs>
          <linearGradient id="geo-grad-near" gradientUnits="userSpaceOnUse" x1="0" y1={VB_H} x2="220" y2="610">
            <stop offset="0%" stopColor="var(--geo-fill-near)" stopOpacity="0.044" />
            <stop offset="55%" stopColor="var(--geo-fill-mid)" stopOpacity="0.026" />
            <stop offset="100%" stopColor="var(--geo-fill-near)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="geo-hi-near" gradientUnits="userSpaceOnUse" x1="0" y1={VB_H} x2="180" y2="660">
            <stop offset="0%" stopColor="var(--geo-hi)" stopOpacity="1" />
            <stop offset="65%" stopColor="var(--geo-hi)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--geo-hi)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {NEAR_POLYS.map((poly, idx) => (
          <polygon
            key={idx}
            points={poly.points}
            fill={poly.highlight ? 'url(#geo-hi-near)' : 'url(#geo-grad-near)'}
            fillOpacity={poly.opacity}
          />
        ))}
      </svg>
    </div>
  )
}

export default AmbientGeoBackdrop
