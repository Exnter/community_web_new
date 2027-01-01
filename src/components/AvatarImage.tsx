import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react'
import { avatarFallbackUrl, playerRingUrl } from '../utils/formatters'
import {
  getCachedPlayerRing,
  requestPlayerRing,
  seedPlayerRing,
  subscribePlayerRing,
} from '../hooks/usePlayerBanners'

type AvatarImageProps = ImgHTMLAttributes<HTMLImageElement> & {
  seed?: string | number
  /** Explicit ring id (`0` = none, `> 0` = ring id) when already known */
  ring?: number | null
  /** Player UID for automatic cached/viewport ring resolution */
  ringUid?: number
  /** Opt-in avatar ring display (leave false for tiny embedded creator/chip avatars) */
  showRing?: boolean
  /** Optional class applied to the outer ring wrapper when ring rendering is enabled */
  ringWrapClassName?: string
  /** Disable background viewport fetch (use cached/explicit ring only) */
  hydrateRing?: boolean
}

// Single shared IntersectionObserver for viewport-gated ring hydration across long lists
let sharedRingObserver: IntersectionObserver | null = null
const observedRingCallbacks = new WeakMap<Element, (visible: boolean) => void>()

const getSharedRingObserver = (): IntersectionObserver | null => {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return null
  if (!sharedRingObserver) {
    sharedRingObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const cb = observedRingCallbacks.get(entry.target)
          if (cb) cb(entry.isIntersecting)
        }
      },
      { rootMargin: '96px 0px', threshold: 0.01 },
    )
  }
  return sharedRingObserver
}

const normalizeExplicitRing = (ring: number | null | undefined): number | undefined => {
  if (ring === undefined || ring === null || typeof ring === 'boolean') return undefined
  const n = Number(ring)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const resolveUidProp = (ringUid: number | undefined, seed: string | number | undefined): number => {
  if (typeof ringUid === 'number' && Number.isSafeInteger(ringUid) && ringUid > 1) return ringUid
  if (typeof seed === 'number' && Number.isSafeInteger(seed) && seed > 1) return seed
  return 0
}

export function AvatarImage({
  seed,
  src,
  alt,
  onError,
  className = 'avatar-img',
  ring,
  ringUid,
  showRing = false,
  ringWrapClassName,
  hydrateRing = true,
  ...rest
}: AvatarImageProps) {
  const fallback = avatarFallbackUrl(alt || seed || src)
  const explicitRing = normalizeExplicitRing(ring)
  const ringEnabled = showRing || (explicitRing !== undefined && explicitRing > 0)
  const targetUid = ringEnabled ? resolveUidProp(ringUid, seed) : 0

  const [cachedRing, setCachedRing] = useState<number | undefined>(() =>
    ringEnabled && explicitRing === undefined && targetUid > 1
      ? getCachedPlayerRing(targetUid)
      : undefined,
  )
  const [ringBroken, setRingBroken] = useState(false)
  const wrapRef = useRef<HTMLSpanElement>(null)

  // Keep local state in sync when targetUid changes or explicit ring updates
  useEffect(() => {
    setRingBroken(false)
    if (!ringEnabled) return
    if (explicitRing !== undefined) {
      if (hydrateRing && targetUid > 1) {
        seedPlayerRing(targetUid, explicitRing)
      }
      return
    }
    if (targetUid <= 1) {
      setCachedRing(undefined)
      return
    }
    setCachedRing(getCachedPlayerRing(targetUid))
    return subscribePlayerRing(targetUid, () => {
      setCachedRing(getCachedPlayerRing(targetUid))
    })
  }, [explicitRing, hydrateRing, ringEnabled, targetUid])

  // Viewport-gated low-priority ring hydration when ring is not yet known
  useEffect(() => {
    if (!ringEnabled || !hydrateRing || explicitRing !== undefined || targetUid <= 1) return
    if (getCachedPlayerRing(targetUid) !== undefined) return

    const el = wrapRef.current
    const observer = getSharedRingObserver()
    if (!el || !observer) {
      return requestPlayerRing(targetUid)
    }

    let cancelFetch: (() => void) | null = null
    observedRingCallbacks.set(el, (visible) => {
      if (visible) {
        if (!cancelFetch && getCachedPlayerRing(targetUid) === undefined) {
          cancelFetch = requestPlayerRing(targetUid)
        }
      } else if (cancelFetch) {
        cancelFetch()
        cancelFetch = null
      }
    })
    observer.observe(el)

    return () => {
      observer.unobserve(el)
      observedRingCallbacks.delete(el)
      if (cancelFetch) {
        cancelFetch()
        cancelFetch = null
      }
    }
  }, [explicitRing, hydrateRing, ringEnabled, targetUid])

  const effectiveRing = explicitRing !== undefined ? explicitRing : (cachedRing ?? 0)
  const ringSrc = ringEnabled && effectiveRing > 0 ? playerRingUrl(effectiveRing) : undefined
  const showOverlay = Boolean(ringSrc && !ringBroken)

  const imgEl = (
    <img
      {...rest}
      alt={alt}
      className={className}
      src={src || fallback}
      referrerPolicy="no-referrer"
      onError={(event) => {
        const target = event.currentTarget
        if (target.dataset.avatarFallbackApplied !== 'true') {
          target.dataset.avatarFallbackApplied = 'true'
          target.onerror = null
          if (target.src !== fallback) {
            target.src = fallback
          }
        }
        onError?.(event)
      }}
    />
  )

  if (!ringEnabled) return imgEl

  const wrapClass = [
    'avatar-ring-wrap',
    showOverlay ? 'has-ring' : '',
    ringWrapClassName ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span ref={wrapRef} className={wrapClass}>
      {imgEl}
      {showOverlay && ringSrc && (
        <img
          src={ringSrc}
          alt=""
          aria-hidden="true"
          className="avatar-ring-overlay"
          referrerPolicy="no-referrer"
          onError={() => setRingBroken(true)}
        />
      )}
    </span>
  )
}

export default AvatarImage
