/**
 * Central feature-flag registry for frontend capabilities awaiting upstream
 * backend API support (or temporarily disabled in the UI).
 *
 * All upstream-unsupported flags default to `false` so production builds never
 * expose local-only or non-persistent controls to end users.
 *
 * How to enable a feature after upstream backend support lands:
 *   1. Implement the corresponding backend contract documented below (and in
 *      the PR handoff document).
 *   2. Either flip the flag default to `true` in this file, or pass the
 *      corresponding `VITE_ENABLE_*=1` environment variable at build/dev time.
 *   3. Wire the component's local fallback handler (referenced in each flag's
 *      comment) to the live backend endpoint.
 */

const readEnvFlag = (key: string): boolean => {
  try {
    const env = (import.meta as { env?: Record<string, unknown> }).env
    const raw = env?.[key]
    return raw === '1' || raw === 'true' || raw === true
  } catch {
    return false
  }
}

export const FEATURES = {
  /**
   * [HIDDEN — awaiting upstream backend API]
   * Daily Challenge temporary message board (`/page/all/daily`).
   *
   * - Upstream status: No `/web/daily/lounge` endpoints exist yet; current
   *   frontend fallback persists posts only in client `sessionStorage`.
   * - Required backend APIs:
   *     - `GET  /web/daily/lounge`        (list today's posts + `resetAt`)
   *     - `POST /web/daily/lounge`        (create post, <=150 chars, optional `chartId`)
   *     - `POST /web/daily/lounge/like`   (toggle like)
   *     - `POST /web/daily/lounge/delete` (delete own/admin post)
   * - How to enable:
   *     Set `VITE_ENABLE_DAILY_LOUNGE=1` or change default to `true` here,
   *     and replace the `sessionStorage` helpers (`readSavedPosts`,
   *     `submitDraftMessage`, `toggleLike`, `handleDeleteLocalPost`) in
   *     `src/pages/wiki/AllDaily.tsx` with calls to `/web/daily/lounge*`.
   */
  dailyLounge: readEnvFlag('VITE_ENABLE_DAILY_LOUNGE'),

  /**
   * [HIDDEN — awaiting upstream backend API]
   * Non-destructive "Mark all as read" action in the topbar notification
   * popover (`src/components/SiteHeader.tsx`).
   *
   * - Upstream status: Upstream currently only exposes destructive
   *   `POST /account/msg/delete` (available on `/talk/user/notify`), with no
   *   non-destructive read-state API. Enabling without backend support would
   *   only mask unread badges in local `localStorage`.
   * - Required backend API:
   *     - `POST /account/msg/read` (`{ all: 1 }` or `{ id }`)
   * - How to enable:
   *     Set `VITE_ENABLE_NOTIFY_MARK_ALL_READ=1` or change default to `true`
   *     here, and call `POST /account/msg/read` inside `markAllRead` /
   *     `markRead` in `src/components/SiteHeader.tsx`.
   */
  notifyMarkAllRead: readEnvFlag('VITE_ENABLE_NOTIFY_MARK_ALL_READ'),

  /**
   * [HIDDEN — temporarily disabled UI theme mode]
   * Dark theme switching and dark mode resolution (`src/context/ThemeContext.tsx`).
   *
   * - How to enable:
   *     Set `VITE_ENABLE_DARK_MODE=1` or change default to `true` here.
   */
  darkMode: readEnvFlag('VITE_ENABLE_DARK_MODE'),
} as const
