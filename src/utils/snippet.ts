import { formatFeedbackSnippet, parseFeedbackPayload } from './feedbackPayload'
import { vt } from './v3Text'

/**
 * Strips Malody BBCode / Wiki markup and HTML tags to produce a crisp
 * single-line plain-text preview for inbox and notification lists.
 */
export function stripMessageSnippet(raw: unknown, maxLen = 110, lang?: string): string {
  if (raw === null || raw === undefined) return ''
  const text = String(raw)
  if (!text.trim()) return ''

  const parsedFeedback = parseFeedbackPayload(text)
  if (parsedFeedback) {
    const formatted = formatFeedbackSnippet(parsedFeedback, lang)
    if (formatted.length > maxLen) return `${formatted.slice(0, maxLen).trimEnd()}…`
    return formatted
  }

  let s = text.slice(0, 2000)
  const imgPlaceholder = vt(lang || 'zh-hans', 'common.imagePlaceholder')
  s = s
    .replace(/\[img:[^\]]*\]/gi, imgPlaceholder)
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
