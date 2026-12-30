export const AUTH_EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i

export type ParsedPasswordResetParams = {
  uid: string
  token: string
  valid: boolean
}

const safeDecode = (raw: string): string => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * Parse password-reset credentials from email links.
 * Supports:
 * 1. Canonical Malody format: `/accounts/password_reset/<uid>-<token>` (optional trailing slash; token may contain `-`)
 * 2. Two-segment fallback: `/accounts/password_reset/<uid>/<token>`
 * 3. Query fallback: `/accounts/password_reset?uid=<uid>&token=<token>`
 */
export function parsePasswordResetParams(
  pathname: string,
  search = '',
): ParsedPasswordResetParams {
  const decodedSegments = pathname
    .split('/')
    .filter(Boolean)
    .map((s) => safeDecode(s))
  const resetIdx = decodedSegments.findIndex(
    (seg, idx) =>
      idx > 0 &&
      decodedSegments[idx - 1].toLowerCase() === 'accounts' &&
      seg.toLowerCase() === 'password_reset',
  )
  if (resetIdx !== -1 && resetIdx + 1 < decodedSegments.length) {
    const tail = decodedSegments
      .slice(resetIdx + 1)
      .map((s) => s.trim())
      .filter(Boolean)
    if (tail.length >= 2) {
      const uid = tail[0]
      const token = tail.slice(1).join('/')
      return { uid, token, valid: Boolean(uid && token) }
    }
    const raw = tail[0] ?? ''
    const dash = raw.indexOf('-')
    if (dash > 0) {
      const uid = raw.slice(0, dash).trim()
      const token = raw.slice(dash + 1).trim()
      return { uid, token, valid: Boolean(uid && token) }
    }
  }

  if (search) {
    const q = new URLSearchParams(search)
    const uid = (q.get('uid') ?? '').trim()
    const token = (q.get('token') ?? q.get('key') ?? '').trim()
    if (uid || token) {
      return { uid, token, valid: Boolean(uid && token) }
    }
  }

  return { uid: '', token: '', valid: false }
}

export function isExpiredOrInvalidResetResponse(
  code: number,
  message?: string,
): boolean {
  if (code === -200) return true
  if (message && /(invalid|expired|token|link|失效|过期|過期|期限)/i.test(message)) {
    return true
  }
  return false
}
