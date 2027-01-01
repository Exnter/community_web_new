import type { Locale } from '../i18nTypes'

type Bucket = 'zh-hans' | 'zh-hant' | 'en' | 'ja'
type FourLocale = Record<Bucket, string>

const toBucket = (lang: Locale | string): Bucket => {
  const lower = String(lang || '').toLowerCase()
  if (lower === 'ja' || lower === 'ja-jp') return 'ja'
  if (lower === 'zh-hant' || lower === 'tc' || lower === 'zh-tw' || lower === 'zh-hk') {
    return 'zh-hant'
  }
  if (lower === 'zh-hans' || lower === 'sc' || lower === 'zh-cn' || lower === 'zh') {
    return 'zh-hans'
  }
  return 'en'
}

const normKey = (raw?: string | null): string =>
  String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

/* ==========================================================================
 * 1. Store Items (/api/store/items -> /store/all, /store/my)
 * ========================================================================== */

type StoreItemLocalized = {
  name: FourLocale
  detail: FourLocale
}

const STORE_ITEM_BY_ID: Record<number, StoreItemLocalized> = {
  1: {
    name: {
      'zh-hans': '自定义个人横幅',
      'zh-hant': '自訂個人橫幅',
      en: 'Custom banner',
      ja: 'カスタムバナー',
    },
    detail: {
      'zh-hans': '自定义个人主页背景，有效期 1 个月',
      'zh-hant': '自訂個人主頁背景，有效期 1 個月',
      en: 'Customize your userpage background for 1 month',
      ja: 'プロフィール背景を 1 か月間カスタマイズできます',
    },
  },
  2: {
    name: {
      'zh-hans': '移除成绩',
      'zh-hant': '移除成績',
      en: 'Remove score',
      ja: 'スコアを消去',
    },
    detail: {
      'zh-hans': '删除你的一条历史成绩（每 7 天限用 1 次）',
      'zh-hant': '刪除你的一筆歷史成績（每 7 天限用 1 次）',
      en: 'Remove one of your scores (once per 7 days)',
      ja: '自分のスコア記録を 1 件削除できます（7 日に 1 回まで）',
    },
  },
  3: {
    name: {
      'zh-hans': '改名卡',
      'zh-hant': '改名卡',
      en: 'Change name',
      ja: '名前変更カード',
    },
    detail: {
      'zh-hans': '修改你的用户名（每半年 / 180 天限用 1 次）',
      'zh-hant': '修改你的使用者名稱（每半年 / 180 天限用 1 次）',
      en: 'Change your username once per half year (180 days)',
      ja: 'ユーザー名を変更できます（半年／180 日に 1 回まで）',
    },
  },
  6: {
    name: {
      'zh-hans': '谱面上传位',
      'zh-hant': '譜面上傳位',
      en: 'Chart slot',
      ja: '譜面スロット',
    },
    detail: {
      'zh-hans': '增加 1 个未上架谱面上传槽位',
      'zh-hant': '增加 1 個未上架譜面上傳欄位',
      en: 'Add one more chart slot',
      ja: '未公開譜面のアップロード枠を 1 つ追加します',
    },
  },
}

const STORE_NAME_TO_ID: Record<string, number> = {
  'custom banner': 1,
  'remove score': 2,
  'change name': 3,
  'chart slot': 6,
}

export function localizeStoreItem(
  lang: Locale | string,
  item: { id?: number | string; name?: string | null; detail?: string | null },
): { name: string; detail: string } {
  const bucket = toBucket(lang)
  const rawName = String(item.name ?? '').trim()
  const rawDetail = String(item.detail ?? '').trim()
  const idNum = Number(item.id)
  const matchedId =
    Number.isInteger(idNum) && STORE_ITEM_BY_ID[idNum]
      ? idNum
      : STORE_NAME_TO_ID[normKey(rawName)]

  const entry = matchedId ? STORE_ITEM_BY_ID[matchedId] : undefined
  if (!entry) {
    return { name: rawName, detail: rawDetail }
  }
  return {
    name: entry.name[bucket] || rawName,
    detail: entry.detail[bucket] || rawDetail,
  }
}

/* ==========================================================================
 * 2. Quests (/api/web/quest/wt -> /page/all/quest)
 * ========================================================================== */

type QuestLocalized = {
  name: FourLocale
  require: FourLocale
}

const QUEST_BY_ID: Record<number, QuestLocalized> = {
  1: {
    name: {
      'zh-hans': '每日练习',
      'zh-hant': '每日練習',
      en: 'Daily practice',
      ja: 'デイリー練習',
    },
    require: {
      'zh-hans': '游玩 5 张谱面',
      'zh-hant': '遊玩 5 張譜面',
      en: 'Play 5 charts',
      ja: '譜面を 5 回プレイ',
    },
  },
  2: {
    name: {
      'zh-hans': '进阶每日练习',
      'zh-hant': '進階每日練習',
      en: 'Daily practice plus',
      ja: 'デイリー練習＋',
    },
    require: {
      'zh-hans': '获得 5 次高于 M3 的成绩',
      'zh-hant': '獲得 5 次高於 M3 的成績',
      en: 'Get 5 scores better than M3',
      ja: 'M3 より上のスコアを 5 回獲得',
    },
  },
  3: {
    name: {
      'zh-hans': '连击大师',
      'zh-hant': '連擊大師',
      en: 'Always full combo',
      ja: 'フルコンボ職人',
    },
    require: {
      'zh-hans': '获得 10 次 Full Combo 成绩',
      'zh-hant': '獲得 10 次 Full Combo 成績',
      en: 'Get 10 full combo scores',
      ja: 'フルコンボを 10 回達成',
    },
  },
  4: {
    name: {
      'zh-hans': '完美演奏！',
      'zh-hant': '完美演奏！',
      en: 'Perfect!',
      ja: 'パーフェクト！',
    },
    require: {
      'zh-hans': '在 Judge C（Climber）及以上判定获得 5 次 M5 成绩',
      'zh-hant': '在 Judge C（Climber）以上判定獲得 5 次 M5 成績',
      en: 'Get 5 M5 scores, Judge >= Climber',
      ja: '判定 Climber 以上で M5 スコアを 5 回獲得',
    },
  },
  5: {
    name: {
      'zh-hans': '超长连击',
      'zh-hant': '超長連擊',
      en: 'Long combos',
      ja: 'ロングコンボ',
    },
    require: {
      'zh-hans': '游玩 5 张谱面，且每张最大连击均 ≥ 400',
      'zh-hant': '遊玩 5 張譜面，且每張最大連擊均 ≥ 400',
      en: 'Play 5 charts, max combo >= 400 for each chart',
      ja: '最大コンボ 400 以上で譜面を 5 回プレイ',
    },
  },
  6: {
    name: {
      'zh-hans': '持之以恒',
      'zh-hant': '持之以恆',
      en: 'Keep going',
      ja: '継続は力なり',
    },
    require: {
      'zh-hans': '一周内游玩 50 张谱面',
      'zh-hant': '一週內遊玩 50 張譜面',
      en: 'Play 50 charts in one week',
      ja: '1 週間で譜面を 50 回プレイ',
    },
  },
  9: {
    name: {
      'zh-hans': '连击冲刺',
      'zh-hant': '連擊衝刺',
      en: 'Rush hour',
      ja: 'ラッシュアワー',
    },
    require: {
      'zh-hans': '提交成绩并累计获得 5000 连击（Combo）',
      'zh-hant': '提交成績並累計獲得 5000 連擊（Combo）',
      en: "Submit scores, and collect up to 5000 Combo's",
      ja: 'スコアを送信し、累計 5000 コンボを達成',
    },
  },
  11: {
    name: {
      'zh-hans': '收藏家',
      'zh-hant': '收藏家',
      en: 'Collector',
      ja: 'コレクター',
    },
    require: {
      'zh-hans': '提交成绩并累计获得 6000 个 Best 判定',
      'zh-hant': '提交成績並累計獲得 6000 個 Best 判定',
      en: "Submit scores, and collect up to 6000 Best's",
      ja: 'スコアを送信し、Best 判定を累計 6000 回獲得',
    },
  },
  14: {
    name: {
      'zh-hans': '独到品味',
      'zh-hant': '獨到品味',
      en: 'Good taste',
      ja: 'いいセンス',
    },
    require: {
      'zh-hans': '游玩 1 张未上架（Unstable）谱面',
      'zh-hant': '遊玩 1 張未上架（Unstable）譜面',
      en: 'Play one unstable chart',
      ja: 'Unstable 譜面を 1 回プレイ',
    },
  },
  15: {
    name: {
      'zh-hans': '铁杆粉丝',
      'zh-hant': '鐵粉支持',
      en: 'Die-hard fan',
      ja: '熱心なファン',
    },
    require: {
      'zh-hans': '累计向谱面打赏满 1000 金币',
      'zh-hant': '累計向譜面贊助滿 1000 金幣',
      en: 'Donate up to 1000 gold on charts',
      ja: '譜面に累計 1000 ゴールド寄付',
    },
  },
  16: {
    name: {
      'zh-hans': '新作发布',
      'zh-hant': '新作發布',
      en: 'New work',
      ja: '新作投稿',
    },
    require: {
      'zh-hans': '上传 1 张谱面',
      'zh-hant': '上傳 1 張譜面',
      en: 'Upload one chart',
      ja: '譜面を 1 つアップロード',
    },
  },
  17: {
    name: {
      'zh-hans': '佳作上架',
      'zh-hant': '佳作上架',
      en: 'Masterpiece',
      ja: 'マスターピース',
    },
    require: {
      'zh-hans': '将 1 张谱面上架为 Stable',
      'zh-hant': '將 1 張譜面上架為 Stable',
      en: 'Stable one chart',
      ja: '譜面を 1 つ Stable 化',
    },
  },
  18: {
    name: {
      'zh-hans': '更进一步',
      'zh-hant': '更進一步',
      en: 'Even better',
      ja: '自己ベスト更新',
    },
    require: {
      'zh-hans': '刷新任意谱面的个人最高分',
      'zh-hant': '刷新任意譜面的個人最高分',
      en: 'Submit new highest score of any charts',
      ja: 'いずれかの譜面で自己ベストを更新',
    },
  },
}

const QUEST_NAME_TO_ID: Record<string, number> = Object.fromEntries(
  Object.entries(QUEST_BY_ID).map(([id, q]) => [normKey(q.name.en), Number(id)]),
)

const QUEST_REQUIRE_TO_ID: Record<string, number> = Object.fromEntries(
  Object.entries(QUEST_BY_ID).map(([id, q]) => [normKey(q.require.en), Number(id)]),
)

export function localizeQuestPeriod(lang: Locale | string, period?: number): string {
  if (!period || !Number.isFinite(period) || period <= 0) return ''
  const bucket = toBucket(lang)
  const days = Math.round(period)
  if (bucket === 'en') return `${days}d`
  if (bucket === 'ja') return `${days}日`
  return `${days} 天`
}

export function localizeQuestAward(lang: Locale | string, rawAward?: string | null): string {
  const trimmed = String(rawAward ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .map((part) => {
    const expMatch = part.match(/^(\d+)\s*exp\.?$/i)
    if (expMatch) {
      const n = expMatch[1]
      if (bucket === 'ja') return `${n} EXP`
      return bucket === 'zh-hant' ? `${n} 經驗` : `${n} 经验`
    }
    const goldMatch = part.match(/^(\d+)\s*gold\.?$/i)
    if (goldMatch) {
      const n = goldMatch[1]
      if (bucket === 'ja') return `${n} ゴールド`
      return bucket === 'zh-hant' ? `${n} 金幣` : `${n} 金币`
    }
    const puzzleMatch = part.match(/^unique\s+puzzle\s+piece\s*\*\s*(\d+)$/i)
    if (puzzleMatch) {
      const n = puzzleMatch[1]
      if (bucket === 'ja') return `限定パズルピース × ${n}`
      return bucket === 'zh-hant' ? `專屬拼圖碎片 × ${n}` : `专属拼图碎片 × ${n}`
    }
    return part
  })

  return parts.join(bucket === 'ja' ? '・' : '，')
}

export function localizeQuest(
  lang: Locale | string,
  quest: {
    id?: number | string
    name?: string | null
    require?: string | null
    award?: string | null
    period?: number
  },
): { name: string; require: string; award: string; periodLabel: string } {
  const bucket = toBucket(lang)
  const rawName = String(quest.name ?? '').trim()
  const rawRequire = String(quest.require ?? '').trim()
  const idNum = Number(quest.id)

  const byId = Number.isInteger(idNum) ? QUEST_BY_ID[idNum] : undefined
  const byName = QUEST_NAME_TO_ID[normKey(rawName)]
    ? QUEST_BY_ID[QUEST_NAME_TO_ID[normKey(rawName)]]
    : undefined
  const byReq = QUEST_REQUIRE_TO_ID[normKey(rawRequire)]
    ? QUEST_BY_ID[QUEST_REQUIRE_TO_ID[normKey(rawRequire)]]
    : undefined

  // Prefer ID match when raw text is empty or matches the known English template;
  // avoids clobbering custom/localized mock strings while always localizing live English API rows.
  const nameMatchesId = !rawName || normKey(rawName) === normKey(byId?.name.en)
  const reqMatchesId = !rawRequire || normKey(rawRequire) === normKey(byId?.require.en)

  const resolvedName = (byId && nameMatchesId ? byId.name[bucket] : byName?.name[bucket]) || rawName
  const resolvedRequire =
    (byId && reqMatchesId ? byId.require[bucket] : byReq?.require[bucket]) || rawRequire

  return {
    name: resolvedName,
    require: resolvedRequire,
    award: localizeQuestAward(lang, quest.award),
    periodLabel: localizeQuestPeriod(lang, quest.period),
  }
}

/* ==========================================================================
 * 3. Standard Achievements (/api/account/achieve/list -> PlayerPage)
 * ========================================================================== */

const MODE_DISPLAY_MAP: Record<string, string> = {
  key: 'Key',
  catch: 'Catch',
  pad: 'Pad',
  taiko: 'Taiko',
  ring: 'Ring',
  slide: 'Slide',
  live: 'Live',
  cube: 'Cube',
}

const ACHIEVE_NAME_MAP: Record<string, FourLocale> = {
  'the elders': {
    'zh-hans': '创世元老',
    'zh-hant': '創世元老',
    en: 'The elders',
    ja: '古参プレイヤー',
  },
  hundred: {
    'zh-hans': '百战不殆',
    'zh-hant': '百戰不殆',
    en: 'Hundred',
    ja: '百戦錬磨',
  },
  'rush keys': {
    'zh-hans': '疾风指尖',
    'zh-hant': '疾風指尖',
    en: 'Rush keys',
    ja: '鍵盤ラッシュ',
  },
  thousand: {
    'zh-hans': '千锤百炼',
    'zh-hant': '千錘百鍊',
    en: 'Thousand',
    ja: '千戦達成',
  },
  'key breaker': {
    'zh-hans': '键帽终结者',
    'zh-hant': '鍵帽終結者',
    en: 'Key breaker',
    ja: 'キーブレイカー',
  },
  editor: {
    'zh-hans': '百科编者',
    'zh-hant': '百科編者',
    en: 'Editor',
    ja: 'Wiki 編集者',
  },
  beginner: {
    'zh-hans': '初出茅庐',
    'zh-hant': '初出茅廬',
    en: 'Beginner',
    ja: 'ビギナー',
  },
  'gold chart': {
    'zh-hans': '金牌谱面',
    'zh-hant': '金牌譜面',
    en: 'Gold chart',
    ja: 'ゴールド譜面',
  },
  competitor: {
    'zh-hans': '赛事选手',
    'zh-hant': '賽事選手',
    en: 'Competitor',
    ja: '大会参加者',
  },
  'wire walking': {
    'zh-hans': '走钢丝',
    'zh-hant': '走鋼絲',
    en: 'Wire Walking',
    ja: '綱渡り',
  },
  'watch out': {
    'zh-hans': '小心脚下',
    'zh-hant': '小心腳下',
    en: 'Watch out',
    ja: '足元に注意',
  },
  'oops!': {
    'zh-hans': '哎呀！',
    'zh-hant': '哎呀！',
    en: 'Oops!',
    ja: 'あっ！',
  },
  'almost there': {
    'zh-hans': '功亏一篑',
    'zh-hant': '功虧一簣',
    en: 'Almost there',
    ja: 'あと一歩',
  },
  'trial and error': {
    'zh-hans': '屡败屡战',
    'zh-hant': '屢敗屢戰',
    en: 'Trial and error',
    ja: '試行錯誤',
  },
  sweating: {
    'zh-hans': '汗流浃背',
    'zh-hant': '汗流浹背',
    en: 'Sweating',
    ja: '手汗びっしょり',
  },
  'hold your breath': {
    'zh-hans': '屏息凝神',
    'zh-hant': '屏息凝神',
    en: 'Hold your breath',
    ja: '息をのむ',
  },
  'swollen fingers': {
    'zh-hans': '手指发麻',
    'zh-hant': '手指發麻',
    en: 'Swollen fingers',
    ja: '指がパンパン',
  },
  'deep love': {
    'zh-hans': '真爱无敌',
    'zh-hant': '真愛無敵',
    en: 'Deep love',
    ja: '深い愛',
  },
  'party time': {
    'zh-hans': '派对时间',
    'zh-hant': '派對時間',
    en: 'Party time',
    ja: 'パーティータイム',
  },
  'not alone': {
    'zh-hans': '不再孤单',
    'zh-hant': '不再孤單',
    en: 'Not alone',
    ja: 'ひとりじゃない',
  },
  'talent creator': {
    'zh-hans': '天才谱师',
    'zh-hant': '天才譜師',
    en: 'Talent creator',
    ja: '才能ある譜面作者',
  },
  'note art': {
    'zh-hans': '音符艺术',
    'zh-hant': '音符藝術',
    en: 'Note art',
    ja: 'ノーツアート',
  },
  'one more chance': {
    'zh-hans': '再来一次',
    'zh-hant': '再來一次',
    en: 'One more chance',
    ja: 'もう一回',
  },
}

const ACHIEVE_DESC_MAP: Record<string, FourLocale> = {
  'submit first score in malody': {
    'zh-hans': '在 Malody 提交首条成绩',
    'zh-hant': '在 Malody 提交首筆成績',
    en: 'Submit first score in Malody',
    ja: 'Malody で最初のスコアを送信',
  },
  'all best but 1 cool': {
    'zh-hans': '除 1 个 Cool 外全部 Best',
    'zh-hant': '除 1 個 Cool 外全部 Best',
    en: 'All best but 1 cool',
    ja: '1 Cool 以外すべて Best',
  },
  'all best but 1 miss': {
    'zh-hans': '除 1 个 Miss 外全部 Best',
    'zh-hant': '除 1 個 Miss 外全部 Best',
    en: 'All best but 1 miss',
    ja: '1 Miss 以外すべて Best',
  },
  'all best': {
    'zh-hans': '全部 Best（理论值）',
    'zh-hant': '全部 Best（理論值）',
    en: 'All best',
    ja: 'すべて Best（理論値）',
  },
  'submit chart': {
    'zh-hans': '投稿 1 张谱面',
    'zh-hant': '投稿 1 張譜面',
    en: 'Submit chart',
    ja: '譜面を投稿する',
  },
  'first stabled chart': {
    'zh-hans': '首次拥有上架（Stable）谱面',
    'zh-hant': '首次擁有上架（Stable）譜面',
    en: 'First stabled chart',
    ja: '初めて譜面が Stable 化される',
  },
  'get award in chart contest': {
    'zh-hans': '在谱面大赛中获奖',
    'zh-hant': '在譜面大賽中獲獎',
    en: 'Get award in chart contest',
    ja: '譜面コンテストで入賞する',
  },
  'join chart contest': {
    'zh-hans': '参与谱面大赛',
    'zh-hant': '參與譜面大賽',
    en: 'Join chart contest',
    ja: '譜面コンテストに参加する',
  },
}

export function localizeAchievementName(lang: Locale | string, rawName?: string | null): string {
  const trimmed = String(rawName ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  const exact = ACHIEVE_NAME_MAP[normKey(trimmed)]
  if (exact) return exact[bucket]

  const firstMode = trimmed.match(/^First\s+([A-Za-z]+)$/i)
  if (firstMode) {
    const mode = MODE_DISPLAY_MAP[firstMode[1].toLowerCase()]
    if (mode) {
      if (bucket === 'ja') return `初めての ${mode}`
      return bucket === 'zh-hant' ? `初嘗 ${mode}` : `初尝 ${mode}`
    }
  }

  const eventDone = trimmed.match(/^(\d+)(?:st|nd|rd|th)\s+([A-Za-z]+)\s+event\s+complete!$/i)
  if (eventDone) {
    const n = eventDone[1]
    const mode = MODE_DISPLAY_MAP[eventDone[2].toLowerCase()] ?? eventDone[2]
    if (bucket === 'ja') return `第 ${n} 回 ${mode} イベント完走！`
    return bucket === 'zh-hant' ? `第 ${n} 屆 ${mode} 賽事完賽！` : `第 ${n} 届 ${mode} 赛事完赛！`
  }

  const eventClear = trimmed.match(/^#(\d+)\s+Event\s+Clear$/i)
  if (eventClear) {
    const n = eventClear[1]
    if (bucket === 'ja') return `第 ${n} 回イベントクリア`
    return bucket === 'zh-hant' ? `第 #${n} 期活動通關` : `第 #${n} 期活动通关`
  }

  const spotlightMode = trimmed.match(/^Stable\s+Spotlight\s+([A-Za-z]+)\s+#(\d+)$/i)
  if (spotlightMode) {
    const mode = MODE_DISPLAY_MAP[spotlightMode[1].toLowerCase()] ?? spotlightMode[1]
    const n = spotlightMode[2]
    if (bucket === 'ja') return `Stable スポットライト（${mode}）#${n}`
    return bucket === 'zh-hant' ? `精選上架譜面（${mode}）#${n}` : `精选上架谱面（${mode}）#${n}`
  }

  const spotlight = trimmed.match(/^Stable\s+Spotlight\s+#(\d+)$/i)
  if (spotlight) {
    const n = spotlight[1]
    if (bucket === 'ja') return `Stable スポットライト #${n}`
    return bucket === 'zh-hant' ? `精選上架譜面 #${n}` : `精选上架谱面 #${n}`
  }

  const ranker = trimmed.match(/^(\d+K|[A-Za-z]+)\s+Ranker\s+(\d{4})\s+#(\d+)$/i)
  if (ranker) {
    const rawMode = ranker[1]
    const mode = MODE_DISPLAY_MAP[rawMode.toLowerCase()] ?? rawMode.toUpperCase()
    const year = ranker[2]
    const rank = ranker[3]
    if (bucket === 'ja') return `${mode} ランカー ${year} #${rank}`
    return `${year} ${mode} 排行榜 #${rank}`
  }

  return trimmed
}

export function localizeAchievementDesc(lang: Locale | string, rawDesc?: string | null): string {
  const trimmed = String(rawDesc ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  const exact = ACHIEVE_DESC_MAP[normKey(trimmed)]
  if (exact) return exact[bucket]

  const playMode = trimmed.match(/^Play\s+([A-Za-z]+)\s+mode$/i)
  if (playMode) {
    const mode = MODE_DISPLAY_MAP[playMode[1].toLowerCase()]
    if (mode) {
      if (bucket === 'ja') return `${mode} モードをプレイ`
      return bucket === 'zh-hant' ? `遊玩 ${mode} 模式` : `游玩 ${mode} 模式`
    }
  }

  const playTimes = trimmed.match(/^Play\s+(\d+)\s+times?$/i)
  if (playTimes) {
    const n = playTimes[1]
    if (bucket === 'ja') return `累計 ${n} 回プレイ`
    return bucket === 'zh-hant' ? `累計遊玩 ${n} 次` : `累计游玩 ${n} 次`
  }

  const haveFriends = trimmed.match(/^Have\s+(\d+)\s+friends?$/i)
  if (haveFriends) {
    const n = haveFriends[1]
    if (bucket === 'ja') return `フレンドを ${n} 人作る`
    return bucket === 'zh-hant' ? `擁有 ${n} 位好友` : `拥有 ${n} 位好友`
  }

  const submitCharts = trimmed.match(/^Submit\s+(\d+)\s+charts?$/i)
  if (submitCharts) {
    const n = submitCharts[1]
    if (bucket === 'ja') return `譜面を ${n} つ投稿`
    return bucket === 'zh-hant' ? `投稿 ${n} 張譜面` : `投稿 ${n} 张谱面`
  }

  const stableCharts = trimmed.match(/^Stable\s+(\d+)\s+charts?$/i)
  if (stableCharts) {
    const n = stableCharts[1]
    if (bucket === 'ja') return `譜面を ${n} つ Stable 化`
    return bucket === 'zh-hant' ? `上架 ${n} 張 Stable 譜面` : `上架 ${n} 张 Stable 谱面`
  }

  const joinedMonths = trimmed.match(/^Joined\s+in\s+first\s+(\d+)\s+months?$/i)
  if (joinedMonths) {
    const n = joinedMonths[1]
    if (bucket === 'ja') return `開始から ${n} か月以内に登録`
    return bucket === 'zh-hant' ? `開服前 ${n} 個月註冊` : `开服前 ${n} 个月注册`
  }

  const editWiki = trimmed.match(/^Edit\s+wiki\s+page\s+(\d+)\s+times?$/i)
  if (editWiki) {
    const n = editWiki[1]
    if (bucket === 'ja') return `Wiki ページを ${n} 回編集`
    return bucket === 'zh-hant' ? `編輯 Wiki 頁面 ${n} 次` : `编辑 Wiki 页面 ${n} 次`
  }

  const passMisses = trimmed.match(/^Pass\s+with\s+(\d+)\s+miss(?:es)?$/i)
  if (passMisses) {
    const n = passMisses[1]
    if (bucket === 'ja') return `${n} Miss でクリア`
    return bucket === 'zh-hant' ? `在 ${n} 個 Miss 的情況下過關` : `在 ${n} 个 Miss 的情况下过关`
  }

  const retryTimes = trimmed.match(/^Retry\s+(\d+)\s+times?\s+before\s+submitting$/i)
  if (retryTimes) {
    const n = retryTimes[1]
    if (bucket === 'ja') return `スコア送信前に ${n} 回リトライ`
    return bucket === 'zh-hant' ? `提交成績前重開 ${n} 次` : `提交成绩前重开 ${n} 次`
  }

  const maxCombo = trimmed.match(/^Get\s+(\d+)\s+max\s*combo\s+on\s+(?:a\s+)?single\s+chart$/i)
  if (maxCombo) {
    const n = maxCombo[1]
    if (bucket === 'ja') return `1 譜面で最大コンボ ${n} を達成`
    return bucket === 'zh-hant' ? `單張譜面達到 ${n} 最大連擊` : `单张谱面达到 ${n} 最大连击`
  }

  const donateGold = trimmed.match(/^Donate\s+(\d+)\s+gold\s+to\s+one\s+chart$/i)
  if (donateGold) {
    const n = donateGold[1]
    if (bucket === 'ja') return `1 譜面に ${n} ゴールド寄付`
    return bucket === 'zh-hant' ? `向單張譜面贊助 ${n} 金幣` : `向单张谱面打赏 ${n} 金币`
  }

  const noPuzzle = trimmed.match(/^No\s+puzzle\s+unlock\s+for\s+(\d+)\s+times?$/i)
  if (noPuzzle) {
    const n = noPuzzle[1]
    if (bucket === 'ja') return `${n} 回連続でパズルピース未獲得`
    return bucket === 'zh-hant' ? `連續 ${n} 次未解鎖拼圖碎片` : `连续 ${n} 次未解锁拼图碎片`
  }

  return trimmed
}

export function localizeAchievement(
  lang: Locale | string,
  item: { name?: string | null; desc?: string | null },
): { name: string; desc: string } {
  return {
    name: localizeAchievementName(lang, item.name),
    desc: localizeAchievementDesc(lang, item.desc),
  }
}

/* ==========================================================================
 * 4. Player Activity & Wiki Change Feed
 *    (/api/player/activity, /api/community/wiki/latest, /api/community/wiki/change)
 * ========================================================================== */

const CHART_MARK_MAP: Record<string, FourLocale> = {
  recommend: {
    'zh-hans': '推荐',
    'zh-hant': '推薦',
    en: 'Recommend',
    ja: 'おすすめ',
  },
  'not recommended': {
    'zh-hans': '不推荐',
    'zh-hant': '不推薦',
    en: 'Not recommended',
    ja: '非推奨',
  },
  'need fix': {
    'zh-hans': '待修复',
    'zh-hant': '待修復',
    en: 'Need fix',
    ja: '要修正',
  },
}

const WIKI_LANG_SUFFIX_LABEL: Record<string, FourLocale> = {
  '1': { 'zh-hans': '英语', 'zh-hant': '英語', en: 'English', ja: '英語' },
  '2': { 'zh-hans': '简体中文', 'zh-hant': '簡體中文', en: 'Simplified Chinese', ja: '簡体字中国語' },
  '3': { 'zh-hans': '繁体中文', 'zh-hant': '繁體中文', en: 'Traditional Chinese', ja: '繁体字中国語' },
  '4': { 'zh-hans': '日语', 'zh-hant': '日語', en: 'Japanese', ja: '日本語' },
  '5': { 'zh-hans': '韩语', 'zh-hant': '韓語', en: 'Korean', ja: '韓国語' },
}

const WIKI_KIND_LABEL: Record<string, FourLocale> = {
  wiki: { 'zh-hans': 'Wiki', 'zh-hant': 'Wiki', en: 'Wiki', ja: 'Wiki' },
  song: { 'zh-hans': '曲目页', 'zh-hant': '曲目頁', en: 'Song', ja: '楽曲ページ' },
  chart: { 'zh-hans': '谱面页', 'zh-hant': '譜面頁', en: 'Chart', ja: '譜面ページ' },
}

const prefixZh = (user?: string) => (user ? `${user} ` : '')
const prefixJa = (user?: string, spaceAfter = false) =>
  user ? `${user} が${spaceAfter ? ' ' : ''}` : ''

const ACTIVITY_VERB_IN_ACTOR_RE =
  /(?:^|\s)(?:edited|unlocked|achieved|updated?|deleted|moved|merged|accept(?:ed)?|marked|donated|got|has been)(?:\s|$)/i

const isValidActor = (actor: string | undefined): boolean => {
  if (!actor) return false
  // Allow single-token usernames (e.g. "Got", "Got-7", "Update-v2") except bare auxiliary "has"
  if (!/\s/.test(actor)) return actor.toLowerCase() !== 'has'
  return !ACTIVITY_VERB_IN_ACTOR_RE.test(actor)
}

const PASSIVE_ACTIVE_PREFIX_RE =
  /^(?:(?:[Aa]chieved (?:#\d+|the top) of|[Gg]ot first [A-Za-z0-9+]+ on|[Uu]pdated? (?:chart|cover of)|[Dd]eleted (?:chart|song)|[Mm]oved chart|[Mm]erged song|[Aa]ccept(?:ed)? chart|[Mm]arked \[[^\]]+\] on|[Dd]onated \d+|[Ee]dited title of|[Hh]as (?:unlocked|achieved|updated?|deleted|moved|merged|accept(?:ed)?|marked|donated|got|edited)|edited|unlocked) |.+? (?:has )?(?:achieved (?:#\d+|the top) of|got first [A-Za-z0-9+]+ on|updated? (?:chart|cover of)|deleted (?:chart|song)|moved chart|merged song|accept(?:ed)? chart|marked \[[^\]]+\] on|donated \d+|edited title of|unlocked|edited) )/

const formatPassiveAction = (
  bucket: 'zh-hans' | 'zh-hant' | 'ja',
  target: string,
  action: string,
  by: string,
): string => {
  if (action === 'stabled') {
    if (bucket === 'ja') return `${target} が ${by} によって Stable 化されました`
    return bucket === 'zh-hant'
      ? `${target} 已被 ${by} 上架為 Stable`
      : `${target} 已被 ${by} 上架为 Stable`
  }
  if (action === 'unstabled') {
    if (bucket === 'ja') return `${target} が ${by} によって Unstable 化されました`
    return `${target} 已被 ${by} 撤下 Stable`
  }
  if (action === 'edited') {
    if (bucket === 'ja') return `${target} が ${by} によって編集されました`
    return bucket === 'zh-hant' ? `${target} 已被 ${by} 編輯` : `${target} 已被 ${by} 编辑`
  }
  if (action === 'deleted') {
    if (bucket === 'ja') return `${target} が ${by} によって削除されました`
    return bucket === 'zh-hant' ? `${target} 已被 ${by} 刪除` : `${target} 已被 ${by} 删除`
  }
  if (bucket === 'ja') return `${target} が ${by} によって却下されました`
  return `${target} 已被 ${by} 退回`
}

export function localizePlayerActivity(lang: Locale | string, rawMsg?: string | null): string {
  const trimmed = String(rawMsg ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  // Collapse whitespace once & bound input length to prevent quadratic regex backtracking
  const normalized = trimmed.replace(/\s+/g, ' ')
  if (normalized.length > 512) return trimmed

  // 1. "Your chart <chart> has been stabled/unstabled/edited/deleted/rejected by <by>"
  const yourChartStatus = normalized.match(
    /^Your chart (.+) has been (stabled|unstabled|edited|deleted|rejected) by (.+)$/i,
  )
  if (yourChartStatus) {
    const chart = yourChartStatus[1].trim()
    const action = yourChartStatus[2].toLowerCase()
    const by = yourChartStatus[3].trim()
    const chartLabel = bucket === 'ja' ? `譜面 ${chart}` : bucket === 'zh-hant' ? `譜面 ${chart}` : `谱面 ${chart}`
    return formatPassiveAction(bucket, chartLabel, action, by)
  }

  // 2. "<user>'s chart <chart> has been stabled/unstabled/edited/deleted/rejected by <by>"
  const userChartStatus = normalized.match(
    /^(.+?)'s chart (.+) has been (stabled|unstabled|edited|deleted|rejected) by (.+)$/i,
  )
  if (userChartStatus && isValidActor(userChartStatus[1].trim())) {
    const user = userChartStatus[1].trim()
    const chart = userChartStatus[2].trim()
    const action = userChartStatus[3].toLowerCase()
    const by = userChartStatus[4].trim()
    const chartLabel =
      bucket === 'ja'
        ? `${user} の譜面 ${chart}`
        : bucket === 'zh-hant'
          ? `${user} 的譜面 ${chart}`
          : `${user} 的谱面 ${chart}`
    return formatPassiveAction(bucket, chartLabel, action, by)
  }

  // 2b. Generic passive "<item> has been stabled/unstabled/edited/deleted/rejected by <by>" (e.g. skins)
  // Matched case-sensitively on lowercase " has been ... by " before active-verb rules so Title-Case
  // item/skin names like "Unlocked Horizon" or "My Skin - Edited Edition" are not hijacked by Rules 3/18,
  // while rejecting targets that begin with an active-verb activity prefix.
  const itemPassive = normalized.match(
    /^(.+) has been (stabled|unstabled|edited|deleted|rejected) by (.+)$/,
  )
  if (itemPassive && !PASSIVE_ACTIVE_PREFIX_RE.test(itemPassive[1].trim())) {
    const target = itemPassive[1].trim()
    const action = itemPassive[2]
    const by = itemPassive[3].trim()
    return formatPassiveAction(bucket, target, action, by)
  }

  // 3. Achievement unlocked (both modern subject-less and legacy "<user> has unlocked ...")
  const rawUnlockedNoUser = normalized.match(/^(?:has )?unlocked (.+)$/i)
  const unlockedNoUser =
    rawUnlockedNoUser && !/^(?:has )?unlocked /.test(rawUnlockedNoUser[1])
      ? rawUnlockedNoUser
      : null
  const unlockedWithUser = !unlockedNoUser
    ? normalized.match(/^(.+?) (?:has )?unlocked (.+)$/i)
    : null
  if (unlockedNoUser || (unlockedWithUser && isValidActor(unlockedWithUser[1].trim()))) {
    const user = unlockedWithUser ? unlockedWithUser[1].trim() : undefined
    const rawAch = (unlockedWithUser ? unlockedWithUser[2] : unlockedNoUser![1]).trim()
    const achieve = localizeAchievementName(lang, rawAch)
    if (bucket === 'ja') return `${prefixJa(user)}実績「${achieve}」を解除しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}解鎖了成就「${achieve}」`
      : `${prefixZh(user)}解锁了成就「${achieve}」`
  }

  // 4. Achieved #N of <chart> (both "Achieved #2 of ..." and "<user> [has] achieved #9 of ...")
  const rankNoUser = normalized.match(/^(?:has )?achieved #(\d+) of (.+)$/i)
  const rankWithUser = !rankNoUser
    ? normalized.match(/^(.+?) (?:has )?achieved #(\d+) of (.+)$/i)
    : null
  if (rankNoUser || (rankWithUser && isValidActor(rankWithUser[1].trim()))) {
    const user = rankWithUser ? rankWithUser[1].trim() : undefined
    const rank = rankWithUser ? rankWithUser[2] : rankNoUser![1]
    const chart = (rankWithUser ? rankWithUser[3] : rankNoUser![2]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${chart} で ${rank} 位を達成しました`
    return `${prefixZh(user)}在 ${chart} 取得了第 ${rank} 名`
  }

  // 5. Achieved the top of <chart>
  const topNoUser = normalized.match(/^(?:has )?achieved the top of (.+)$/i)
  const topWithUser = !topNoUser
    ? normalized.match(/^(.+?) (?:has )?achieved the top of (.+)$/i)
    : null
  if (topNoUser || (topWithUser && isValidActor(topWithUser[1].trim()))) {
    const user = topWithUser ? topWithUser[1].trim() : undefined
    const chart = (topWithUser ? topWithUser[2] : topNoUser![1]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${chart} のランキング 1 位を達成しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}登頂了 ${chart} 排行榜`
      : `${prefixZh(user)}登顶了 ${chart} 排行榜`
  }

  // 6. Got first <grade> on <chart>
  const firstGradeNoUser = normalized.match(/^(?:has )?got first ([A-Za-z0-9+]+) on (.+)$/i)
  const firstGradeWithUser = !firstGradeNoUser
    ? normalized.match(/^(.+?) (?:has )?got first ([A-Za-z0-9+]+) on (.+)$/i)
    : null
  if (firstGradeNoUser || (firstGradeWithUser && isValidActor(firstGradeWithUser[1].trim()))) {
    const user = firstGradeWithUser ? firstGradeWithUser[1].trim() : undefined
    const grade = firstGradeWithUser ? firstGradeWithUser[2] : firstGradeNoUser![1]
    const chart = (firstGradeWithUser ? firstGradeWithUser[3] : firstGradeNoUser![2]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${chart} で初の ${grade} を達成しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}在 ${chart} 拿下了首個 ${grade}`
      : `${prefixZh(user)}在 ${chart} 拿下了首个 ${grade}`
  }

  // 7. Updated chart mark (must precede general "updated chart <chart>")
  const markUpdatedNoUser = normalized.match(/^(?:has )?updated chart mark$/i)
  const markUpdatedWithUser = !markUpdatedNoUser
    ? normalized.match(/^(.+?) (?:has )?updated chart mark$/i)
    : null
  if (markUpdatedNoUser || (markUpdatedWithUser && isValidActor(markUpdatedWithUser[1].trim()))) {
    const user = markUpdatedWithUser ? markUpdatedWithUser[1].trim() : undefined
    if (bucket === 'ja') return `${prefixJa(user)}譜面評価マークを更新しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}更新了譜面評分標記`
      : `${prefixZh(user)}更新了谱面评分标记`
  }

  // 8. Updated chart <chart>
  const chartUpdatedNoUser = normalized.match(/^(?:has )?updated chart (.+)$/i)
  const chartUpdatedWithUser = !chartUpdatedNoUser
    ? normalized.match(/^(.+?) (?:has )?updated chart (.+)$/i)
    : null
  if (chartUpdatedNoUser || (chartUpdatedWithUser && isValidActor(chartUpdatedWithUser[1].trim()))) {
    const user = chartUpdatedWithUser ? chartUpdatedWithUser[1].trim() : undefined
    const chart = (chartUpdatedWithUser ? chartUpdatedWithUser[2] : chartUpdatedNoUser![1]).trim()
    if (bucket === 'ja') return `${prefixJa(user)}譜面 ${chart} を更新しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}更新了譜面 ${chart}`
      : `${prefixZh(user)}更新了谱面 ${chart}`
  }

  // 9. Deleted chart/song <id>
  const deletedNoUser = normalized.match(/^(?:has )?deleted (chart|song) #?(\d+)$/i)
  const deletedWithUser = !deletedNoUser
    ? normalized.match(/^(.+?) (?:has )?deleted (chart|song) #?(\d+)$/i)
    : null
  if (deletedNoUser || (deletedWithUser && isValidActor(deletedWithUser[1].trim()))) {
    const user = deletedWithUser ? deletedWithUser[1].trim() : undefined
    const kind = (deletedWithUser ? deletedWithUser[2] : deletedNoUser![1]).toLowerCase()
    const id = deletedWithUser ? deletedWithUser[3] : deletedNoUser![2]
    if (bucket === 'ja') {
      return kind === 'song'
        ? `${prefixJa(user)}楽曲 #${id} を削除しました`
        : `${prefixJa(user)}譜面 #${id} を削除しました`
    }
    if (bucket === 'zh-hant') {
      return kind === 'song'
        ? `${prefixZh(user)}刪除了曲目 #${id}`
        : `${prefixZh(user)}刪除了譜面 #${id}`
    }
    return kind === 'song'
      ? `${prefixZh(user)}删除了曲目 #${id}`
      : `${prefixZh(user)}删除了谱面 #${id}`
  }

  // 10. Moved chart to another song
  const movedNoUser = normalized.match(/^(?:has )?moved chart to another song$/i)
  const movedWithUser = !movedNoUser
    ? normalized.match(/^(.+?) (?:has )?moved chart to another song$/i)
    : null
  if (movedNoUser || (movedWithUser && isValidActor(movedWithUser[1].trim()))) {
    const user = movedWithUser ? movedWithUser[1].trim() : undefined
    if (bucket === 'ja') return `${prefixJa(user)}譜面を別の楽曲へ移動しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}將譜面移動到了其他曲目`
      : `${prefixZh(user)}将谱面移动到了其他曲目`
  }

  // 11. Merged song
  const mergedNoUser = normalized.match(/^(?:has )?merged song(?: (.+))?$/i)
  const mergedWithUser = !mergedNoUser
    ? normalized.match(/^(.+?) (?:has )?merged song(?: (.+))?$/i)
    : null
  if (mergedNoUser || (mergedWithUser && isValidActor(mergedWithUser[1].trim()))) {
    const user = mergedWithUser ? mergedWithUser[1].trim() : undefined
    const target = (mergedWithUser ? mergedWithUser[2] : mergedNoUser![1])?.trim()
    if (bucket === 'ja') {
      return target
        ? `${prefixJa(user)}楽曲 ${target} を統合しました`
        : `${prefixJa(user)}楽曲を統合しました`
    }
    if (bucket === 'zh-hant') {
      return target ? `${prefixZh(user)}合併了曲目 ${target}` : `${prefixZh(user)}合併了曲目`
    }
    return target ? `${prefixZh(user)}合并了曲目 ${target}` : `${prefixZh(user)}合并了曲目`
  }

  // 12. Accept chart <chart> from <fromUser>
  const acceptNoUser = normalized.match(/^(?:has )?accept(?:ed)? chart (.+) from (.+)$/i)
  const acceptWithUser = !acceptNoUser
    ? normalized.match(/^(.+?) (?:has )?accept(?:ed)? chart (.+) from (.+)$/i)
    : null
  if (acceptNoUser || (acceptWithUser && isValidActor(acceptWithUser[1].trim()))) {
    const user = acceptWithUser ? acceptWithUser[1].trim() : undefined
    const chart = (acceptWithUser ? acceptWithUser[2] : acceptNoUser![1]).trim()
    const from = (acceptWithUser ? acceptWithUser[3] : acceptNoUser![2]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${from} から譜面 ${chart} を引き継ぎました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}接收了來自 ${from} 的譜面 ${chart}`
      : `${prefixZh(user)}接收了来自 ${from} 的谱面 ${chart}`
  }

  // 13. Update(d) cover of <song>
  const coverNoUser = normalized.match(/^(?:has )?updated? cover of (.+)$/i)
  const coverWithUser = !coverNoUser
    ? normalized.match(/^(.+?) (?:has )?updated? cover of (.+)$/i)
    : null
  if (coverNoUser || (coverWithUser && isValidActor(coverWithUser[1].trim()))) {
    const user = coverWithUser ? coverWithUser[1].trim() : undefined
    const song = (coverWithUser ? coverWithUser[2] : coverNoUser![1]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${song} のジャケットを更新しました`
    return `${prefixZh(user)}更新了 ${song} 的封面`
  }

  // 14. Marked [Recommend] / [Not recommended] on <chart>
  const markedNoUser = normalized.match(/^(?:has )?marked \[([^\]]+)\] on (.+)$/i)
  const markedWithUser = !markedNoUser
    ? normalized.match(/^(.+?) (?:has )?marked \[([^\]]+)\] on (.+)$/i)
    : null
  if (markedNoUser || (markedWithUser && isValidActor(markedWithUser[1].trim()))) {
    const user = markedWithUser ? markedWithUser[1].trim() : undefined
    const rawMark = (markedWithUser ? markedWithUser[2] : markedNoUser![1]).trim()
    const chart = (markedWithUser ? markedWithUser[3] : markedNoUser![2]).trim()
    const markLabel = CHART_MARK_MAP[normKey(rawMark)]?.[bucket] ?? rawMark
    if (bucket === 'ja') return `${prefixJa(user, true)}${chart} に「${markLabel}」を付けました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}將 ${chart} 標記為「${markLabel}」`
      : `${prefixZh(user)}将 ${chart} 标记为「${markLabel}」`
  }

  // 15. Donated <amount> (gold) on <chart>
  const donatedNoUser = normalized.match(/^(?:has )?donated (\d+)(?: gold)? on (.+)$/i)
  const donatedWithUser = !donatedNoUser
    ? normalized.match(/^(.+?) (?:has )?donated (\d+)(?: gold)? on (.+)$/i)
    : null
  if (donatedNoUser || (donatedWithUser && isValidActor(donatedWithUser[1].trim()))) {
    const user = donatedWithUser ? donatedWithUser[1].trim() : undefined
    const amount = donatedWithUser ? donatedWithUser[2] : donatedNoUser![1]
    const chart = (donatedWithUser ? donatedWithUser[3] : donatedNoUser![2]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${chart} に ${amount} ゴールド寄付しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}向 ${chart} 贊助了 ${amount} 金幣`
      : `${prefixZh(user)}向 ${chart} 打赏了 ${amount} 金币`
  }

  // 16. Edited title of <target>
  const editTitleNoUser = normalized.match(/^(?:has )?edited title of (.+)$/i)
  const editTitleWithUser = !editTitleNoUser
    ? normalized.match(/^(.+?) (?:has )?edited title of (.+)$/i)
    : null
  if (editTitleNoUser || (editTitleWithUser && isValidActor(editTitleWithUser[1].trim()))) {
    const user = editTitleWithUser ? editTitleWithUser[1].trim() : undefined
    const target = (editTitleWithUser ? editTitleWithUser[2] : editTitleNoUser![1]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${target} のタイトルを編集しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}編輯了 ${target} 的標題`
      : `${prefixZh(user)}编辑了 ${target} 的标题`
  }

  // 17. Edited wiki_<id>_<lang> (e.g. "edited wiki_2147_2" in /page/change)
  const editKeyNoUser = normalized.match(/^(?:has )?edited (wiki|song|chart)_(\d+)(?:_(\d+))?$/i)
  const editKeyWithUser = !editKeyNoUser
    ? normalized.match(/^(.+?) (?:has )?edited (wiki|song|chart)_(\d+)(?:_(\d+))?$/i)
    : null
  if (editKeyNoUser || (editKeyWithUser && isValidActor(editKeyWithUser[1].trim()))) {
    const user = editKeyWithUser ? editKeyWithUser[1].trim() : undefined
    const kind = (editKeyWithUser ? editKeyWithUser[2] : editKeyNoUser![1]).toLowerCase()
    const id = editKeyWithUser ? editKeyWithUser[3] : editKeyNoUser![2]
    const langIdx = editKeyWithUser ? editKeyWithUser[4] : editKeyNoUser![3]
    const kindLabel = WIKI_KIND_LABEL[kind]?.[bucket] ?? kind
    const langName = langIdx ? WIKI_LANG_SUFFIX_LABEL[langIdx]?.[bucket] : undefined
    const langSuffix = langName ? `（${langName}）` : ''
    if (bucket === 'ja') {
      const jaTarget = langSuffix ? `${kindLabel} #${id}${langSuffix}` : `${kindLabel} #${id} `
      return `${prefixJa(user, kind === 'wiki')}${jaTarget}を編集しました`
    }
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}編輯了 ${kindLabel} #${id}${langSuffix}`
      : `${prefixZh(user)}编辑了 ${kindLabel} #${id}${langSuffix}`
  }

  // 18. Edited <target> (general chart / song / wiki edit)
  const rawEditedNoUser = normalized.match(/^(?:has )?edited (.+)$/i)
  const editedNoUser =
    rawEditedNoUser && !/^(?:has )?edited /.test(rawEditedNoUser[1])
      ? rawEditedNoUser
      : null
  const editedWithUser = !editedNoUser
    ? normalized.match(/^(.+?) (?:has )?edited (.+)$/i)
    : null
  if (editedNoUser || (editedWithUser && isValidActor(editedWithUser[1].trim()))) {
    const user = editedWithUser ? editedWithUser[1].trim() : undefined
    const target = (editedWithUser ? editedWithUser[2] : editedNoUser![1]).trim()
    if (bucket === 'ja') return `${prefixJa(user, true)}${target} を編集しました`
    return bucket === 'zh-hant'
      ? `${prefixZh(user)}編輯了 ${target}`
      : `${prefixZh(user)}编辑了 ${target}`
  }

  return trimmed
}

/* ==========================================================================
 * 5. Server Relative Time Strings (e.g. "5 minutes ago", "just now")
 * ========================================================================== */

const formatRelativeUnit = (
  bucket: 'zh-hans' | 'zh-hant' | 'ja',
  n: string,
  unit: string,
): string | null => {
  if (unit === 'second' || unit === 'sec') {
    return bucket === 'ja' ? `${n}秒` : `${n} 秒`
  }
  if (unit === 'minute' || unit === 'min') {
    if (bucket === 'ja') return `${n}分`
    return bucket === 'zh-hant' ? `${n} 分鐘` : `${n} 分钟`
  }
  if (unit === 'hour') {
    if (bucket === 'ja') return `${n}時間`
    return bucket === 'zh-hant' ? `${n} 小時` : `${n} 小时`
  }
  if (unit === 'day') {
    return bucket === 'ja' ? `${n}日` : `${n} 天`
  }
  if (unit === 'week') {
    if (bucket === 'ja') return `${n}週間`
    return bucket === 'zh-hant' ? `${n} 週` : `${n} 周`
  }
  if (unit === 'month') {
    if (bucket === 'ja') return `${n}か月`
    return bucket === 'zh-hant' ? `${n} 個月` : `${n} 个月`
  }
  if (unit === 'year') {
    return `${n} 年`.replace(bucket === 'ja' ? ' ' : '', '')
  }
  return null
}

export function localizeRelativeTime(lang: Locale | string, rawTime?: string | null): string {
  const trimmed = String(rawTime ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  const normalized = trimmed.replace(/\s+/g, ' ')
  if (/^(?:just )?now$/i.test(normalized)) {
    if (bucket === 'ja') return 'たった今'
    return bucket === 'zh-hant' ? '剛剛' : '刚刚'
  }
  if (/^yesterday$/i.test(normalized)) {
    if (bucket === 'ja') return '昨日'
    return '昨天'
  }

  // Supports both single ("5 minutes ago") and compound Django timesince ("1 day, 3 hours ago")
  const compoundMatch = normalized.match(/^(.+) ago$/i)
  if (compoundMatch) {
    const rawParts = compoundMatch[1].split(',').map((p) => p.trim()).filter(Boolean)
    if (rawParts.length > 0 && rawParts.length <= 3) {
      const formattedParts: string[] = []
      let allMatched = true
      for (const part of rawParts) {
        const m = part.match(/^(\d+|a|an) (second|sec|minute|min|hour|day|week|month|year)s?$/i)
        if (!m) {
          allMatched = false
          break
        }
        const n = /^an?$/i.test(m[1]) ? '1' : m[1]
        const rendered = formatRelativeUnit(bucket, n, m[2].toLowerCase())
        if (!rendered) {
          allMatched = false
          break
        }
        formattedParts.push(rendered)
      }
      if (allMatched && formattedParts.length > 0) {
        if (bucket === 'ja') return `${formattedParts.join('')}前`
        return `${formattedParts.join(' ')}前`
      }
    }
  }

  return trimmed
}
