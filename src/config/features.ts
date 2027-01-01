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
   * Daily Challenge "Today's Overall Ranking" tab (`/page/all/daily`).
   *
   * - Upstream status: No `/ranking/daily` endpoint exists yet to return
   *   today's combined challenge scores across the active rotation pool.
   * - Required backend API:
   *     - `GET /ranking/daily` (or `/ranking/list?cid=<cid>&daily=1`)
   * - How to enable:
   *     Set `VITE_ENABLE_DAILY_OVERALL_RANK=1` or change default to `true` here,
   *     and wire `src/pages/wiki/AllDaily.tsx` `boardTab === 'today'` to `/ranking/daily`.
   */
  dailyOverallRank: readEnvFlag('VITE_ENABLE_DAILY_OVERALL_RANK'),

  /**
   * [DISABLED — 产品决定不做，样式已迁移至每张谱面留言板]
   * 每日课题临时留言板（`/page/all/daily`）。后端不实现 `/web/daily/lounge`，
   * 原每日留言板的样式与交互已迁移至每张谱面详情页的展开留言板（`/chart/:cid`）。
   */
  dailyLounge: false,

  /**
   * [DISABLED — 产品决定隐藏]
   * Wiki「分类目录」入口与对应页面（`/page/all/cate`、`/page/cate/:id`）。
   * 顶栏 Wiki flyout、移动端导航抽屉以及 WikiLatest / AllPage / clarity WikiPage
   * 中指向分类目录的按钮均由该开关隔离；App.tsx 里两条路由已移除。
   */
  wikiCategories: false,

  /**
   * [ENABLED — upstream `POST /account/msg/read` now exists]
   * Non-destructive "Mark all as read" action in the topbar notification
   * popover (`src/components/SiteHeader.tsx`).
   *
   * - Backend supports `{ all: 1 }` and `{ id: 'plugin_N' | 'notify_N' }`,
   *   flipping `read` non-destructively while keeping history intact.
   * - `SiteHeader.tsx` calls `markUserMsgRead` from `markAllRead` / `markRead`;
   *   local `readIds` stays as instant UI feedback / offline fallback.
   */
  notifyMarkAllRead: true,

  /**
   * [HIDDEN — awaiting upstream backend data]
   * 谱面详情「物件」规格格（`/chart/:cid` 顶栏规格）。
   *
   * - Upstream status: `/community/chart/info` 暂无可信的 `noteCount`，
   *   前端不再使用榜单判定众数推算；仅在后端返回真实 `noteCount` 且开启开关后展示。
   */
  noteCount: readEnvFlag('VITE_ENABLE_NOTE_COUNT'),

  /**
   * [HIDDEN — temporarily disabled UI theme mode]
   * Dark theme switching and dark mode resolution (`src/context/ThemeContext.tsx`).
   *
   * - How to enable:
   *     Set `VITE_ENABLE_DARK_MODE=1` or change default to `true` here.
   */
  darkMode: readEnvFlag('VITE_ENABLE_DARK_MODE'),

  /**
   * [ENABLED — upstream `GET /player/dan` now live]
   * Player profile Dan Certification module (`src/components/DanModes.tsx` & `DanProfile.tsx`).
   *
   * - Connected to live `GET /player/dan?touid=<uid>` and `/player/info` `showDanCertification`.
   */
  danCertification: true,

  /**
   * [HIDDEN — awaiting upstream backend profile-layout persistence]
   * Customizable player profile module ordering & visibility (`src/utils/profileLayout.ts`,
   * `src/components/ProfileModuleManager.tsx`, `PlayerEditPage.tsx` & `PlayerPage.tsx`).
   *
   * - Upstream status: `/player/info` does not yet persist `profileLayout` JSON across
   *   devices/visitors; on dev branches this flag is enabled via DEV overrides and stored
   *   in browser localStorage keyed by UID.
   * - Required backend contract:
   *     - `GET /player/info` returns optional `profileLayout?: { version: 1; modules: Array<{ id: string; visible: boolean }> }`
   *     - `POST /player/info` accepts optional `profileLayout` JSON string.
   * - How to enable:
   *     Set `VITE_ENABLE_PROFILE_MODULE_LAYOUT=1` or flip default to `true` here once
   *     backend persistence lands, and pass `info?.profileLayout` to `useProfileLayout`.
   */
  profileModuleLayout: readEnvFlag('VITE_ENABLE_PROFILE_MODULE_LAYOUT'),
} as const

export type FeatureFlagKey = keyof typeof FEATURES

/** Feature flag reader for React components. */
export function useFeatureFlag(key: FeatureFlagKey): boolean {
  return FEATURES[key]
}

/** Imperative feature flag reader. */
export function isFeatureEnabled(key: FeatureFlagKey): boolean {
  return FEATURES[key]
}
