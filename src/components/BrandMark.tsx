import { staticUrl } from '../lib/urls'

/**
 * Malody V brand mark served from `/static/img/malody-logo.svg`.
 * Rendered via isolated SVG image so internal gradients, masks, clip paths,
 * and blur filters remain cleanly scoped across SPA navigations.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src={staticUrl('img/malody-logo.svg')}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      className={className}
    />
  )
}

export default BrandMark
