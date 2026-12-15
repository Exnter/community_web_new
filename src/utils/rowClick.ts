import type { MouseEvent } from 'react'

/**
 * Fallback click handler for full-row clickable cards/tables that contain
 * nested interactive elements (e.g. links, buttons, hoverable MOD/grade tooltips).
 *
 * - Native `<a>` / `<button>` clicks are left untouched so inner links (like a
 *   chart creator link, event expand button, or the row's own overlay hitarea `<a>`)
 *   perform standard browser navigation/actions.
 * - Text drag selections are preserved without triggering navigation.
 * - Ctrl/Meta/Shift + click opens the destination in a new tab.
 */
export function handleInteractiveRowClick(
  ev: MouseEvent<HTMLElement>,
  href: string,
  navigate: (to: string) => void,
) {
  if (ev.defaultPrevented || ev.button !== 0) return
  const target = ev.target as HTMLElement | null
  if (
    target?.closest(
      'a, button, input, select, textarea, [role="button"], [data-stop-row-click], .grade-cell[role="button"]'
    )
  ) {
    return
  }
  const selection = typeof window !== 'undefined' ? window.getSelection()?.toString() : ''
  if (selection && selection.trim().length > 0) return

  if (ev.metaKey || ev.ctrlKey || ev.shiftKey) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  navigate(href)
}
