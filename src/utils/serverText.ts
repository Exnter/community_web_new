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

  const parts = trimmed.split(/\s*,\s*/).map((part) => {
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
  'almost there': {
    'zh-hans': '功亏一篑',
    'zh-hant': '功虧一簣',
    en: 'Almost there',
    ja: 'あと一歩',
  },
  'rush keys': {
    'zh-hans': '疾风指尖',
    'zh-hant': '疾風指尖',
    en: 'Rush keys',
    ja: '鍵盤ラッシュ',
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
}

const ACHIEVE_DESC_MAP: Record<string, FourLocale> = {
  'all best but 1 cool': {
    'zh-hans': '除 1 个 Cool 外全部 Best',
    'zh-hant': '除 1 個 Cool 外全部 Best',
    en: 'All best but 1 cool',
    ja: '1 Cool 以外すべて Best',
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
 * 4. Player Activity Feed (/api/player/activity -> PlayerPage)
 * ========================================================================== */

export function localizePlayerActivity(lang: Locale | string, rawMsg?: string | null): string {
  const trimmed = String(rawMsg ?? '').trim()
  if (!trimmed) return ''
  const bucket = toBucket(lang)
  if (bucket === 'en') return trimmed

  const unlocked = trimmed.match(/^(.+?)\s+has unlocked\s+(.+)$/)
  if (unlocked) {
    const user = unlocked[1]
    const achieve = localizeAchievementName(lang, unlocked[2])
    if (bucket === 'ja') return `${user} が実績「${achieve}」を解除しました`
    return bucket === 'zh-hant'
      ? `${user} 解鎖了成就「${achieve}」`
      : `${user} 解锁了成就「${achieve}」`
  }

  const rankOf = trimmed.match(/^(.+?)\s+achieved\s+#(\d+)\s+of\s+(.+)$/)
  if (rankOf) {
    const [, user, rank, chart] = rankOf
    if (bucket === 'ja') return `${user} が ${chart} で ${rank} 位を達成しました`
    return bucket === 'zh-hant'
      ? `${user} 在 ${chart} 取得了第 ${rank} 名`
      : `${user} 在 ${chart} 取得了第 ${rank} 名`
  }

  const topOf = trimmed.match(/^(.+?)\s+achieved\s+the\s+top\s+of\s+(.+)$/)
  if (topOf) {
    const [, user, chart] = topOf
    if (bucket === 'ja') return `${user} が ${chart} のランキング 1 位を達成しました`
    return bucket === 'zh-hant'
      ? `${user} 登頂了 ${chart} 排行榜`
      : `${user} 登顶了 ${chart} 排行榜`
  }

  return trimmed
}
