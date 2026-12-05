/**
 * /api/score/operation 的返回码 → 前端提示文案 key。
 *
 * 后端权威来源：MaApi-go/internal/handler/webpage/score.go:OperateScore
 *   0      成功
 *  -1      delmy：本人该谱面没有 event=0 的成绩
 *  -2      delmy：store_player 里没有 item_id=2 的删成绩道具，或余量为 0
 *  -3      delmy：距上次删除未满 3 天
 *  -200    fail()：参数缺失 / 谱面不存在 / 非管理员 / 落库失败
 *  -1000   token 中间件：登录态失效
 *
 * 老站 Django 把 -2 写成 "You have no permission to delete score"，但后端查的是
 * PlayerBuyItems(item_id=2) 的道具余量，实际语义是「没有对应道具」。
 * 文案 key 的翻译由 scripts/build_locales.py 的 SCORE_DELETE_MESSAGES 注入。
 */

export const SCORE_OP_ERROR_KEYS: Readonly<Record<number, string>> = {
  [-1000]: 'Login expired, please sign in again.',
  [-200]: 'Delete failed',
  [-1]: 'No score to delete',
  [-2]: 'No delete-score item available',
  [-3]: 'You have deleted score this week',
}

export const SCORE_OP_FALLBACK_KEY = 'Delete failed'

/** 返回 undefined 表示成功；其余返回要展示的 i18n 文案 key。 */
export const scoreOperationErrorKey = (code: unknown): string | undefined => {
  if (code === 0) return undefined
  if (typeof code === 'number' && Number.isFinite(code)) {
    return SCORE_OP_ERROR_KEYS[code] ?? SCORE_OP_FALLBACK_KEY
  }
  // 非 JSON 响应 / 缺少 code / 未知码统一当失败处理
  return SCORE_OP_FALLBACK_KEY
}
