import { EMPTY_COVER_PLACEHOLDER, sanitizeExternalUrl } from './security'

const hasControlChars = (str: string): boolean => {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

const buildAvatarFallbackSvg = (seed?: string | number) => {
  const raw = seed === undefined || seed === null ? '' : String(seed).trim()
  const palette = ['#E8ECF2', '#E5EBF5', '#EBE9F3', '#E7EEF0', '#ECEEF2', '#E6EAF0']
  let hash = 0
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0
  }
  const bg = palette[Math.abs(hash) % palette.length]
  const letter = raw && !/^\d+$/.test(raw) ? raw.slice(0, 1).toUpperCase() : ''

  const inner = letter
    ? `<text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#6F7480" font-family="Inter,system-ui,sans-serif" font-size="26" font-weight="600">${letter.replace(/[<>&"']/g, '')}</text>`
    : `<circle cx="32" cy="25" r="9" fill="#9CA1AD"/><path d="M16 51c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="#9CA1AD"/>`

  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${bg}"/>${inner}</svg>`
  )}`
}

const isUntrustedScheme = (raw: string) => /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)

const avatarSizeSuffix = (size: number) =>
  size <= 128 ? '!avatar128' : '!avatar'

const withAvatarSuffix = (url: string, size: number): string => {
  if (/!avatar(64|128)?(\?|$)/.test(url)) return url
  const suffix = avatarSizeSuffix(size)
  const pos = url.indexOf('?time=')
  return pos === -1 ? url + suffix : url.slice(0, pos) + suffix + url.slice(pos)
}

export const coverUrl = (cover?: string): string => {
  const raw = cover?.trim()
  if (!raw || hasControlChars(raw)) return EMPTY_COVER_PLACEHOLDER
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('//')) {
    return sanitizeExternalUrl(raw, { allowProtocolRelative: true }) ?? EMPTY_COVER_PLACEHOLDER
  }
  if (isUntrustedScheme(raw)) return EMPTY_COVER_PLACEHOLDER
  const clean = raw.replace(/^\/+/, '')
  return `https://cni.mugzone.net/${clean}`
}

export const avatarFallbackUrl = (seed?: string | number) => buildAvatarFallbackSvg(seed)

export const avatarUrl = (avatar?: string, seed?: string | number, size = 64) => {
  const raw = avatar?.trim()
  if (!raw || hasControlChars(raw)) return avatarFallbackUrl(seed)
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return sanitizeExternalUrl(raw) ?? avatarFallbackUrl(seed)
  }
  if (raw.startsWith('//')) {
    const normalized =
      raw.startsWith('//cni.machart.top/avatar/') || raw.startsWith('//cdn1.machart.top/avatar/')
        ? `https://cni.mugzone.net/avatar/${raw.split('/avatar/')[1] ?? ''}`
        : `https:${raw}`
    return sanitizeExternalUrl(withAvatarSuffix(normalized, size)) ?? avatarFallbackUrl(seed)
  }
  if (isUntrustedScheme(raw)) return avatarFallbackUrl(seed)
  if (raw.startsWith('/')) return withAvatarSuffix(`https://cni.mugzone.net${raw}`, size)
  const qIdx = raw.indexOf('?')
  const pathPart = qIdx >= 0 ? raw.slice(0, qIdx) : raw
  const queryPart = qIdx >= 0 ? raw.slice(qIdx) : ''
  const suffix = pathPart.includes('!') ? '' : avatarSizeSuffix(size)
  return `https://cni.mugzone.net/avatar/${pathPart}${suffix}${queryPart}`
}

export const avatarUidUrl = (avatar?: number, size = 64) => {
  if (!avatar || !Number.isSafeInteger(avatar) || avatar <= 0) return avatarFallbackUrl(avatar)
  return `https://cni.mugzone.net/avatar/${avatar}${avatarSizeSuffix(size)}`
}

const stripLegacyBannerSuffix = (pathWithQuery: string): string => {
  const sepIdx = pathWithQuery.search(/[?#]/)
  const pathPart = sepIdx >= 0 ? pathWithQuery.slice(0, sepIdx) : pathWithQuery
  const tailPart = sepIdx >= 0 ? pathWithQuery.slice(sepIdx) : ''
  // cni.mugzone.net serves banners at /banner/<uid> (and !small), returning 404 XML for legacy !banner
  const cleanedPath = pathPart.replace(/!banner$/i, '')
  return `${cleanedPath}${tailPart}`
}

const normalizeBannerCdnUrl = (rawUrl: string): string | undefined => {
  const safe = sanitizeExternalUrl(rawUrl)
  if (!safe) return undefined
  try {
    const parsed = new URL(safe)
    const host = parsed.hostname.toLowerCase()
    if (host === 'cni.machart.top' || host === 'cdn1.machart.top' || host === 'cni.mugzone.net') {
      const cleanedPath = parsed.pathname.replace(/!banner$/i, '')
      return `https://cni.mugzone.net${cleanedPath}${parsed.search}${parsed.hash}`
    }
    return safe
  } catch {
    return safe
  }
}

export const playerBannerUrl = (banner?: string) => {
  const raw = banner?.trim()
  if (!raw || hasControlChars(raw)) return undefined
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return normalizeBannerCdnUrl(raw)
  }
  if (raw.startsWith('//')) {
    return normalizeBannerCdnUrl(`https:${raw}`)
  }
  if (isUntrustedScheme(raw)) return undefined
  const normalized = raw.startsWith('/') ? raw : `/${raw}`
  return `https://cni.mugzone.net${stripLegacyBannerSuffix(normalized)}`
}

export const achieveCoverUrl = (cover?: string) => {
  const raw = cover?.trim()
  if (!raw || hasControlChars(raw)) return EMPTY_COVER_PLACEHOLDER
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('//')) {
    return sanitizeExternalUrl(raw, { allowProtocolRelative: true }) ?? EMPTY_COVER_PLACEHOLDER
  }
  if (isUntrustedScheme(raw)) return EMPTY_COVER_PLACEHOLDER
  const clean = raw.replace(/^\/+/, '')
  return `https://cni.mugzone.net/${clean}`
}

export const playerLabelUrl = (item: number | string) =>
  `https://cni.mugzone.net/static/img/plabel/${encodeURIComponent(String(item))}`

export const playerRingUrl = (ring?: number | string | null): string | undefined => {
  if (ring === undefined || ring === null || typeof ring === 'boolean' || ring === '') return undefined
  const n = Number(ring)
  if (!Number.isSafeInteger(n) || n <= 0) return undefined
  return `https://cni.mugzone.net/static/img/ring/${n}`
}

export const modeMap: Record<number, string> = {
  0: 'Key',
  3: 'Catch',
  4: 'Pad',
  5: 'Taiko',
  6: 'Ring',
  7: 'Slide',
  8: 'Live',
  9: 'Cube',
}

export const modeLabel = (mode?: number) => {
  if (mode === undefined || mode === null) return 'Mode'
  return modeMap[mode] ?? `Mode ${mode}`
}

export const modeLabelsFromMask = (mask?: number) => {
  if (mask === undefined || mask === null) return []
  const labels: string[] = []
  Object.entries(modeMap).forEach(([key, label]) => {
    const mode = Number(key)
    if ((mask & (1 << mode)) !== 0) labels.push(label)
  })
  return labels
}

export const chartTypeBadge = (type?: number) => {
  if (type === 0) return { label: 'Alpha', className: 'pill-tag type-alpha' }
  if (type === 1) return { label: 'Beta', className: 'pill-tag type-beta' }
  if (type === 2) return { label: 'Stable', className: 'pill-tag type-stable' }
  return undefined
}
