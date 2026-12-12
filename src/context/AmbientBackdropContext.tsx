import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type Context,
  type ReactNode,
} from 'react'

export type AmbientTone = 'brand' | 'event' | 'daily' | 'skin' | 'wiki'

export type PageAmbientSpec = {
  /** Optional content image (e.g. player banner, chart/song cover, event/skin cover) */
  imageUrl?: string
  /** Optional Malody mode index (0..9) mapped to Clarity's muted Mode palette */
  mode?: number
  /** Optional page semantic tone when no mode is active */
  tone?: AmbientTone
}

export type AmbientPaletteTriad = {
  c1: string
  c2: string
  c3: string
}

/**
 * Rec.709 perceptual luminance & chroma balancer for Clarity palette hex colors.
 * Projects every hue onto the same target perceptual lightness (Y_709 = targetY)
 * and caps peak chromatic deviation (especially blue channel contrast on white)
 * so blue, indigo, terracotta, sage, and ochre read with identical ultra-faint weight.
 */
function balanceBackdropHex(hex: string, targetY = 0.66, maxChroma = 0.17): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return hex
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255

  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  let dr = r - y
  let dg = g - y
  let db = b - y

  // Soft-cap peak chroma (blue hues otherwise have large |db| due to 0.0722 luma weight)
  const peak = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db))
  if (peak > maxChroma && peak > 0) {
    const scale = maxChroma / peak
    dr *= scale
    dg *= scale
    db *= scale
  }

  const toByte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255)
  const rr = toByte(targetY + dr)
  const gg = toByte(targetY + dg)
  const bb = toByte(targetY + db)
  return `#${rr.toString(16).padStart(2, '0')}${gg.toString(16).padStart(2, '0')}${bb.toString(16).padStart(2, '0')}`
}

function makeBalancedTriad(c1: string, c2: string, c3: string): AmbientPaletteTriad {
  return {
    c1: balanceBackdropHex(c1, 0.66, 0.16),
    c2: balanceBackdropHex(c2, 0.72, 0.14),
    c3: balanceBackdropHex(c3, 0.62, 0.16),
  }
}

/** Clarity Color Palette — Brand Glow & Mode Swatches (perceptually luminance-balanced) */
const BRAND_PALETTE = makeBalancedTriad('#84AEF6', '#AAC7F7', '#4A90E2')

const TONE_PALETTES: Record<AmbientTone, AmbientPaletteTriad> = {
  brand: BRAND_PALETTE,
  event: makeBalancedTriad('#4A90E2', '#84AEF6', '#4A5578'),
  daily: makeBalancedTriad('#84AEF6', '#AAC7F7', '#8A742E'),
  skin: makeBalancedTriad('#3E6A8A', '#84AEF6', '#3E7065'),
  wiki: makeBalancedTriad('#4A5578', '#AAC7F7', '#3E6A8A'),
}

const MODE_PALETTES: Record<number, AmbientPaletteTriad> = {
  0: makeBalancedTriad('#4A5578', '#84AEF6', '#3E6A8A'), // --mode-key
  1: makeBalancedTriad('#68557F', '#9E8BB8', '#4A5578'), // --mode-step
  2: makeBalancedTriad('#3E7065', '#6D9E93', '#3E6A8A'), // --mode-dj
  3: makeBalancedTriad('#8A6040', '#B58C6A', '#8A742E'), // --mode-catch
  4: makeBalancedTriad('#8A742E', '#B6A05A', '#7A742E'), // --mode-pad
  5: makeBalancedTriad('#8A4A4A', '#B57878', '#68557F'), // --mode-taiko
  6: makeBalancedTriad('#3E6A8A', '#729EC0', '#4A90E2'), // --mode-ring
  7: makeBalancedTriad('#5A7040', '#8BA072', '#3E7055'), // --mode-slide
  8: makeBalancedTriad('#7A742E', '#A8A158', '#5A7040'), // --mode-live
  9: makeBalancedTriad('#3E7055', '#70A287', '#3E7065'), // --mode-cube
}

export function resolveAmbientPalette(spec: PageAmbientSpec): AmbientPaletteTriad {
  if (typeof spec.mode === 'number' && spec.mode in MODE_PALETTES) {
    return MODE_PALETTES[spec.mode]
  }
  if (spec.tone && spec.tone in TONE_PALETTES) {
    return TONE_PALETTES[spec.tone]
  }
  return BRAND_PALETTE
}

type SetAmbientSpec = (next: PageAmbientSpec) => void

const AMBIENT_STATE_CTX_KEY = Symbol.for('malody.clarity.AmbientBackdropStateContext')
const AMBIENT_DISPATCH_CTX_KEY = Symbol.for('malody.clarity.AmbientBackdropDispatchContext')
const globalObj = globalThis as Record<symbol, unknown>

const AmbientStateContext: Context<PageAmbientSpec> =
  (globalObj[AMBIENT_STATE_CTX_KEY] as Context<PageAmbientSpec> | undefined) ??
  (() => {
    const ctx = createContext<PageAmbientSpec>({})
    globalObj[AMBIENT_STATE_CTX_KEY] = ctx
    return ctx
  })()

const AmbientDispatchContext: Context<SetAmbientSpec | null> =
  (globalObj[AMBIENT_DISPATCH_CTX_KEY] as Context<SetAmbientSpec | null> | undefined) ??
  (() => {
    const ctx = createContext<SetAmbientSpec | null>(null)
    globalObj[AMBIENT_DISPATCH_CTX_KEY] = ctx
    return ctx
  })()

export function AmbientBackdropProvider({ children }: { children: ReactNode }) {
  const [spec, setSpecState] = useState<PageAmbientSpec>({})

  const setSpec = useCallback<SetAmbientSpec>((next) => {
    setSpecState((prev) => {
      if (
        prev.imageUrl === next.imageUrl &&
        prev.mode === next.mode &&
        prev.tone === next.tone
      ) {
        return prev
      }
      return next
    })
  }, [])

  return (
    <AmbientDispatchContext.Provider value={setSpec}>
      <AmbientStateContext.Provider value={spec}>
        {children}
      </AmbientStateContext.Provider>
    </AmbientDispatchContext.Provider>
  )
}

export function useAmbientBackdropState(): PageAmbientSpec {
  return useContext(AmbientStateContext)
}

/**
 * Publish the current page's ambient color influence (content banner/cover image,
 * active mode, or semantic tone) to the global bottom geometric backdrop.
 * Uses a split dispatch context so publishing never re-renders the caller page.
 */
export function usePageAmbient(spec: PageAmbientSpec) {
  const setSpec = useContext(AmbientDispatchContext)
  const { imageUrl, mode, tone } = spec

  useEffect(() => {
    if (!setSpec) return
    setSpec({
      imageUrl: imageUrl?.trim() ? imageUrl.trim() : undefined,
      mode: typeof mode === 'number' && mode >= 0 ? mode : undefined,
      tone,
    })
  }, [setSpec, imageUrl, mode, tone])

  useEffect(() => {
    if (!setSpec) return
    return () => {
      setSpec({})
    }
  }, [setSpec])
}
