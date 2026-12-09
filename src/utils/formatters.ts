const EMPTY_COVER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#F0F2F6"/><circle cx="80" cy="80" r="24" fill="none" stroke="#C5C9D2" stroke-width="5"/><circle cx="80" cy="80" r="6" fill="#9CA1AD"/></svg>'
)}`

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

export const coverUrl = (cover?: string) => {
  if (!cover) return EMPTY_COVER_SVG
  if (cover.startsWith('http://') || cover.startsWith('https://') || cover.startsWith('data:')) {
    return cover
  }
  if (cover.startsWith('//')) return cover
  const clean = cover.replace(/^\/+/, '')
  return `//cni.mugzone.net/${clean}`
}

export const avatarFallbackUrl = (seed?: string | number) => buildAvatarFallbackSvg(seed)

export const avatarUrl = (avatar?: string, seed?: string | number) => {
  if (!avatar) return avatarFallbackUrl(seed)
  if (avatar.startsWith('http://') || avatar.startsWith('https://') || avatar.startsWith('data:')) {
    return avatar
  }
  if (avatar.startsWith('//')) return avatar
  if (avatar.startsWith('/')) return `//cni.machart.top${avatar}`
  return `//cni.machart.top/avatar/${avatar}!avatar64`
}

export const avatarUidUrl = (avatar?: number) => {
  if (!avatar) return avatarFallbackUrl(avatar)
  return `//cni.machart.top/avatar/${avatar}!avatar64`
}

export const playerBannerUrl = (banner?: string) => {
  const raw = banner?.trim()
  if (!raw) return undefined
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    return raw
  }
  if (raw.startsWith('//')) return `http:${raw}`
  const normalized = raw.startsWith('/') ? raw : `/${raw}`
  return `http://cni.machart.top${normalized}`
}

export const achieveCoverUrl = (cover?: string) => {
  const raw = cover?.trim()
  if (!raw) return EMPTY_COVER_SVG
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    return raw
  }
  if (raw.startsWith('//')) return raw
  const clean = raw.replace(/^\/+/, '')
  return `https://cni.mugzone.net/${clean}`
}

export const playerLabelUrl = (item: number | string) =>
  `https://cni.mugzone.net/static/img/plabel/${item}`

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
  if (type === 0) return { label: 'Alpha', className: 'pill type-alpha' }
  if (type === 1) return { label: 'Beta', className: 'pill type-beta' }
  if (type === 2) return { label: 'Stable', className: 'pill type-stable' }
  return undefined
}
