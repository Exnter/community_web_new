export const RANK_GRADE_MAP: Record<number, number> = {
  0: 0,
  1: 5,
  2: 4,
  3: 3,
  4: 2,
  5: 1,
}

export const JUDGE_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const

export const JUDGE_LABELS: Record<number, string> = {
  0: 'Judge A',
  1: 'Judge B',
  2: 'Judge C',
  3: 'Judge D',
  4: 'Judge E',
}

export function normalizeJudgeLevel(judge: unknown): number | undefined {
  if (judge === undefined || judge === null || judge === '') return undefined
  if (typeof judge === 'string') {
    const trimmed = judge.trim().toUpperCase().replace(/^JUDGE\s+/, '')
    const letterIdx = JUDGE_LETTERS.indexOf(trimmed as (typeof JUDGE_LETTERS)[number])
    if (letterIdx >= 0) return letterIdx
  }
  const num = Number(judge)
  if (!Number.isFinite(num)) return undefined
  const int = Math.trunc(num)
  return int >= 0 && int <= 4 ? int : undefined
}

export function resolveMGrade(params: {
  rank?: unknown
  acc?: number
  best?: number
  cool?: number
  good?: number
  miss?: number
  fc?: boolean
}): string | undefined {
  const { rank, acc, best, cool, good, miss, fc } = params

  if (typeof rank === 'number' && Number.isFinite(rank) && rank in RANK_GRADE_MAP) {
    return `M${RANK_GRADE_MAP[rank]}`
  }
  if (typeof rank === 'string') {
    const trimmed = rank.trim()
    if (trimmed) {
      const asNum = Number(trimmed)
      if (/^\d+$/.test(trimmed) && asNum in RANK_GRADE_MAP) {
        return `M${RANK_GRADE_MAP[asNum]}`
      }
      return trimmed
    }
  }

  // Fallback derivation when endpoint (e.g. /score/chart) omits explicit `rank`:
  // M5 = 100% All BEST; M4 = >=95% with 0 miss; M3 >=90%; M2 >=80%; M1 >=70%; M0 <70%.
  const hasCounts =
    best !== undefined || cool !== undefined || good !== undefined || miss !== undefined
  const zeroMiss = miss !== undefined ? miss === 0 : Boolean(fc)

  if (
    hasCounts &&
    (miss ?? 0) === 0 &&
    (good ?? 0) === 0 &&
    (cool ?? 0) === 0 &&
    ((best ?? 0) > 0 || (acc !== undefined && acc >= 99.995))
  ) {
    return 'M5'
  }
  if (acc !== undefined && Number.isFinite(acc)) {
    if ((zeroMiss || (miss === undefined && fc === undefined)) && acc >= 99.995) return 'M5'
    if (zeroMiss && acc >= 95) return 'M4'
    if (acc >= 90) return 'M3'
    if (acc >= 80) return 'M2'
    if (acc >= 70) return 'M1'
    return 'M0'
  }
  return undefined
}

/**
 * Formats judge level (A–E) + M-rank into Malody's compact "判定·M*" pill label,
 * e.g. `E·M5`, `D·M4`, `C·M3`.
 */
export function formatGradePill(judge: unknown, mGrade?: string): string {
  const level = normalizeJudgeLevel(judge)
  const letter = level !== undefined ? JUDGE_LETTERS[level] : undefined
  if (letter && mGrade) return `${letter}·${mGrade}`
  if (mGrade) return mGrade
  if (letter) return letter
  return '-'
}
