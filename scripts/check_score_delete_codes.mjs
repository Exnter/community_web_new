/**
 * 逐码校验「移除成绩 / 清榜」的返回码映射、多语文案与请求链路。
 * 运行：node scripts/check_score_delete_codes.mjs（任意 cwd 均可）
 *
 * 后端权威来源：MaApi-go/internal/handler/webpage/score.go:OperateScore
 * 老站口径：maweb-django/web/score/views.py:operation（-2 = PlayerBuyItems(item_id=2) 不足）
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = new URL('../', import.meta.url)

const loadModule = async (relative) => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(relative, root))],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'silent',
  })
  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const m = await loadModule('src/pages/score/scoreMessages.ts')
const { translations } = await loadModule('src/locales.ts')

let checked = 0
const check = (label, actual, expected) => {
  assert.equal(actual, expected, label)
  checked += 1
}

// 1. 后端常量：三个业务码的含义必须与前端映射一致
check('-1 没有可删成绩', m.SCORE_OP_ERROR_KEYS[-1], 'No score to delete')
check('-2 没有对应道具', m.SCORE_OP_ERROR_KEYS[-2], 'No delete-score item available')
check('-3 三天冷却', m.SCORE_OP_ERROR_KEYS[-3], 'You have deleted score this week')
check('-200 通用失败', m.SCORE_OP_ERROR_KEYS[-200], m.SCORE_OP_FALLBACK_KEY)
check('-1000 登录过期', m.SCORE_OP_ERROR_KEYS[-1000], 'Login expired, please sign in again.')
check('映射表条目数', Object.keys(m.SCORE_OP_ERROR_KEYS).length, 5)

// 2. scoreOperationErrorKey：成功 / 已知码 / 未知码 / 畸形响应
check('成功码 0', m.scoreOperationErrorKey(0), undefined)
for (const code of [-1, -2, -3, -200, -1000]) {
  check(`返回 ${code}`, m.scoreOperationErrorKey(code), m.SCORE_OP_ERROR_KEYS[code])
}
for (const bad of [-999, 1, undefined, null, Number.NaN, 'oops']) {
  check(`异常码 ${String(bad)}`, m.scoreOperationErrorKey(bad), m.SCORE_OP_FALLBACK_KEY)
}

// 3. 根因护栏：业务码必须能原样回到页面，且页面按码提示而不是写死 "Delete failed"
const pageContent = await readFile(new URL('src/network/pageContent.ts', root), 'utf8')
const scorePage = await readFile(new URL('src/pages/score/ScorePage.tsx', root), 'utf8')
assert.match(pageContent, /operateScore[\s\S]{0,220}allowBizError:\s*true/,
  'operateScore 必须带 allowBizError，否则 postForm 会把负码抛成 BizError')
checked += 1
assert.ok(scorePage.includes('scoreOperationErrorKey'), 'ScorePage 未使用返回码映射')
checked += 1
assert.ok(!scorePage.includes('You have no permission to delete score'),
  '-2 的旧「没有权限」文案仍残留在 ScorePage')
checked += 1
assert.ok(/showNotify\(i18nT\(key\)/.test(scorePage), '提示未走 i18n，中文用户会看到英文')
checked += 1

// 4. 后端这三个码确实对应「没成绩 / 没道具 / 冷却」，防止后端改码后前端静默失配
const backend = await readFile(
  new URL('../../MaApi-go/internal/handler/webpage/score.go', import.meta.url), 'utf8')
assert.match(backend, /"code":\s*-1,\s*"message":\s*"no score to delete"/)
assert.match(backend, /"code":\s*-2,\s*"message":\s*"delete item not available"/)
assert.match(backend, /"code":\s*-3,\s*"message":\s*"delete too frequently"/)
checked += 3

// 5. 所有会展示的文案 key 必须有简中/繁中/日翻译；en 允许缺（t() 回退到英文 key）
const keys = new Set([...Object.values(m.SCORE_OP_ERROR_KEYS), m.SCORE_OP_FALLBACK_KEY])
for (const lang of ['zh-hans', 'zh-hant', 'ja']) {
  for (const key of keys) {
    assert.ok(translations[lang]?.[key], `${lang} 缺少文案: ${key}`)
    checked += 1
  }
}
check('简中 -2 文案', translations['zh-hans'][m.SCORE_OP_ERROR_KEYS[-2]], '没有对应道具')

console.log(`✓ 移除成绩返回码/链路断言 ${checked} 条通过；文案 ${keys.size} 个 key × 3 语言齐全`)
