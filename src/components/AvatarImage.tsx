import type { ImgHTMLAttributes } from 'react'
import { avatarFallbackUrl } from '../utils/formatters'

type AvatarImageProps = ImgHTMLAttributes<HTMLImageElement> & {
  seed?: string | number
}

export function AvatarImage({
  seed,
  src,
  alt,
  onError,
  className = 'avatar-img',
  ...rest
}: AvatarImageProps) {
  const fallback = avatarFallbackUrl(alt || seed || src)

  return (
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
}

export default AvatarImage
