import { useState } from 'react'
import { coverUrl } from '../utils/formatters'
import { EMPTY_COVER_PLACEHOLDER } from '../utils/security'

type BgSourceLike = {
  bg?: string
  bgImage?: string
  bg_image?: string
  background?: string
}

/**
 * Resolve a dedicated BG image URL when the backend supplies one; returns
 * undefined when absent so `<BeatmapCardBg>` falls back cleanly to the cover.
 */
export const pickBeatmapBgUrl = (source?: BgSourceLike | null): string | undefined => {
  if (!source) return undefined
  const raw = source.bg ?? source.bgImage ?? source.bg_image ?? source.background
  if (!raw || !raw.trim()) return undefined
  const resolved = coverUrl(raw)
  return resolved !== EMPTY_COVER_PLACEHOLDER ? resolved : undefined
}

type BeatmapCardBgProps = {
  bg?: string
  cover?: string
}

/**
 * Very faint right-to-left feathered background texture for `.bm-card`.
 * Prefers dedicated BG image if provided, falls back to cover, and stays
 * completely stationary on card hover (no independent scale/zoom).
 */
export function BeatmapCardBg({ bg, cover }: BeatmapCardBgProps) {
  const [failedBg, setFailedBg] = useState<string | null>(null)
  const [failedCover, setFailedCover] = useState<string | null>(null)

  const primary =
    bg && bg !== EMPTY_COVER_PLACEHOLDER && failedBg !== bg ? bg : undefined
  const fallback =
    cover && cover !== EMPTY_COVER_PLACEHOLDER && failedCover !== cover
      ? cover
      : undefined
  const src = primary ?? fallback

  if (!src) return null

  return (
    <div className="bm-card-bg" aria-hidden="true">
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (primary && src === primary) setFailedBg(primary)
          else if (fallback) setFailedCover(fallback)
        }}
      />
    </div>
  )
}

export default BeatmapCardBg
