/**
 * Strips Malody BBCode / Wiki markup and HTML tags to produce a crisp
 * single-line plain-text preview for inbox and notification lists.
 */
export function stripMessageSnippet(raw: unknown, maxLen = 110): string {
  if (raw === null || raw === undefined) return ''
  let s = String(raw).slice(0, 2000)
  if (!s.trim()) return ''
  s = s
    .replace(/\[img:[^\]]*\]/gi, '[图片]')
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/gi, '$1')
    .replace(/\[https?:\/\/([^\]]+)\]/gi, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/\/\/([^/\n]+)\/\//g, '$1')
    .replace(/^[*#>-]+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (s.length > maxLen) return `${s.slice(0, maxLen).trimEnd()}…`
  return s
}
