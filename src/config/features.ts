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
   * [DISABLED — 产品决定不做，永久隐藏]
   * 每日课题临时留言板（`/page/all/daily`）。`/web/daily/lounge`
   * (GET / POST / like / delete) 不实现，Phase 2 后端清单已移除该项。
   *
   * 保留 `false` 只是为了把 `AllDaily.tsx` 里那段本地 sessionStorage 原型
   * 代码隔离在不可达分支中；不提供环境变量覆盖，避免误开后让用户以为
   * 留言能跨玩家同步。若将来真要做，需先定存储与频控/禁言/课题池校验方案，
   * 再用真实接口替换本地 handler，而不是只翻这个开关。
   */
  dailyLounge: false,

  /**
   * [DISABLED — 产品决定隐藏]
   * Wiki「分类目录」入口与对应页面（`/page/all/cate`、`/page/cate/:id`）。
   * 顶栏 Wiki flyout 里的「分类目录」以及 WikiLatest / AllPage / clarity WikiPage
   * 中指向分类目录的按钮均由该开关隔离；App.tsx 里两条路由已移除，访问会落到
   * `/page/*` 的 Abandoned 废弃页。重新启用需同时恢复入口与路由，不能只翻开关。
   */
  wikiCategories: false,

  /**
   * [ENABLED — upstream `POST /account/msg/read` now exists]
   * Non-destructive "Mark all as read" action in the topbar notification
   * popover (`src/components/SiteHeader.tsx`).
   *
   * - Backend supports `{ all: 1 }` and `{ id: 'plugin_N' | 'notify_N' }`
   *   (the stable namespaced ids returned by `/talk/notify`), and only flips
   *   `read` for the caller's own rows, keeping history intact.
   * - `SiteHeader.tsx` calls it from `markAllRead` / `markRead`; the local
   *   `readIds` set stays as instant UI feedback / offline fallback.
   * - `VITE_ENABLE_NOTIFY_MARK_ALL_READ=1` is no longer required; flip this
   *   default back to `false` to hide the control again.
   */
  notifyMarkAllRead: true,

  /**
   * [HIDDEN — awaiting upstream backend data]
   * 谱面详情「物件」规格格（`/chart/:cid` 顶栏规格）。
   *
   * - Upstream status: `/community/chart/info` 暂无可信的 `noteCount`，
   *   `temp_data_chart` / `run_data_chart` 都没有物件数；前端原有的「榜单判定
   *   众数推算」只是猜测值，不应展示给终端用户，因此该规格格默认整体隐藏。
   * - How to enable: 后端落库真实物件数并在 `/community/chart/info` 返回
   *   `noteCount` 后，把默认值改为 `true`（或注入 `VITE_ENABLE_NOTE_COUNT=1`）。
   *   仅在原生字段有效时显示，不再回退到推算。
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
} as const
