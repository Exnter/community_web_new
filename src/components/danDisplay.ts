import type { DanRecord, DanSet, DanResult, DanSource } from '../network/api'

// Display only. The server owns eligibility, MOD validation and certification.
export function danDisplay(series: DanSet['series'], mark: string | undefined, record: DanRecord, track?: 'standard' | 'gokou') {
  const { play, status, failReason } = record
  const match = mark?.match(/^(REG-(0[0-9]|10)|EX-(0[1-9]|FINAL))$/)
  const expected = series === 'v4' ? 96 : series !== 'v3' ? undefined
    : match?.[2] ? 95 : match?.[3] ? 96 : undefined
  const line = Number.isFinite(record.line) ? record.line : expected
  const mismatch = expected !== undefined && line !== expected
  const source = play ?? record.verifiedSource
  const sourceMismatch = track === 'gokou' && (series === 'v3' || series === 'v4') &&
    status !== 'NONE' && source && !gokouSource(source)
  const note = status === 'FAIL' && failReason === 'INVALID_MOD' ? 'dan.invalid'
    : sourceMismatch ? 'dan.sourceMismatch'
    : status !== 'FAIL' ? undefined
    : play && line !== undefined && play.acc >= line ? 'dan.checkEligibility' : undefined
  return { line, mismatch, note }
}

export function courseRank(c: DanSet['courses'][number]) {
  const id = c.mark || c.label
  if (/^start/i.test(id)) return -1
  const extra = /^(ex-|extra)/i.test(id) || c.group === 'Extra'
  const n = /final/i.test(id) ? 99 : Number(id.match(/\d+/)?.[0] ?? -2)
  return (extra ? 100 : 0) + n
}

// Use only explicit source information. Dates and cross-track scores do not prove replacement.
function is437(p: DanSource) {
  return /^(?:PC[ -]?)?4[.]?3[.]?7(?: PC)?$/i.test(p.client?.trim())
}
function pc437(p: DanSource) {
  return is437(p) && (p.platform === 'pc' ||
    (!p.platform && /PC/i.test(p.client)))
}
function gokouSource(p: DanSource) {
  const raw = p.rawJudge ?? p.judge
  if (pc437(p)) return raw === 'D' || raw === 'E'
  return raw === 'E' && (is437(p) || p.platform === 'mobile' ||
    /^(?:Malody V|V|Malody PE|PE|Mobile|Android|iOS)$/i.test(p.client?.trim()))
}
// Only an explicit replacement marker proves that a historical score is stale.
// Missing platform/source or an inconsistent judge must not erase API records.
function stale(p: DanSource | undefined) {
  return !!p && is437(p) && p.legacy437Overwritten === true
}
function filteredRecord(r: DanRecord): DanRecord {
  const clean = (row: DanResult): DanResult => stale(row.play ?? row.verifiedSource)
    ? {status:'NONE', line:row.line} : row
  const singles = r.singles?.map(s => ({
    ...clean(s), cid:s.cid, skill:s.skill, title:s.title, first:s.first && clean(s.first)
  }))
  const lastAttempt = r.lastAttempt && clean(r.lastAttempt)
  if (stale(r.play ?? r.verifiedSource)) return {status:'NONE', line:r.line, singles}
  return {...r, singles, lastAttempt, best:stale(r.best) ? undefined : r.best}
}

export function prepareDan(sets: DanSet[]) {
  const skipped: number[] = []
  const clean = sets.flatMap(s => {
    if (!s || (s.series && !['v3','v4','6k','ring','catch'].includes(s.series))) return []
    const series = s.series ?? (s.mode === 6 ? 'ring' : s.mode === 3 ? 'catch'
      : s.mode === 0 ? s.keyCount === 6 ? '6k' : s.version === 'v4' ? 'v4' : 'v3' : undefined)
    const leaderboardOpen = ['ring','catch','6k'].includes(series ?? '') ? s.leaderboardOpen : undefined
    const set: DanSet = { ...s, series, leaderboardOpen }
    if (leaderboardOpen === false) return [{ ...set, courses: [], rating: undefined }]
    if (!Array.isArray(s.courses)) return []
    set.courses = s.courses.filter(c => {
      if (Number.isFinite(c?.cid) && typeof c?.label === 'string' &&
        (['PASS','FAIL','Choke','NONE'].includes(c.standard?.status) ||
          (c.standard?.status === 'GOKOU_ONLY' && c.gokou?.status === 'PASS'))) return true
      skipped.push(c?.cid ?? -1)
      return false
    }).map(raw => {
      const validGokou =
        raw.gokou && ['PASS', 'FAIL', 'Choke', 'NONE'].includes(raw.gokou.status)
          ? raw.gokou
          : undefined
      const c = series === 'v3' || series === 'v4' ? {
        ...raw, standard:filteredRecord(raw.standard),
        gokou:validGokou && filteredRecord(validGokou)
      } : { ...raw, gokou: validGokou }
      if (c.standard.status === 'GOKOU_ONLY' && c.gokou?.status !== 'PASS') {
        return {...c,standard:{status:'NONE' as const,line:c.standard.line,singles:c.standard.singles}}
      }
      if (c.standard.status !== 'GOKOU_ONLY') return c
      // Never show a stray E score in the standard column.
      const {status, line, reason, lastAttempt, singles} = c.standard
      return {...c, standard: {status, line, reason, singles, lastAttempt}}
    }).sort((a,b) => courseRank(a)-courseRank(b))
    return [set]
  })
  return { sets: clean, skipped }
}

// Export aggregate counts only. Never include player IDs, dates or scores.
export function danSummary(sets: DanSet[]) {
  return sets.map(s => {
    const records = s.courses.flatMap(c => (['standard','gokou'] as const).flatMap(track => {
      const r = c[track]
      return r ? [{r, display:danDisplay(s.series,c.mark,r,track)}] : []
    }))
    return {
      series:s.series, gokouOnly:s.courses.filter(c=>c.standard.status==='GOKOU_ONLY').length, courses:s.courses.length, ratingPresent:!!s.rating,
      records:records.length,
      passWithoutPlay:records.filter(({r})=>r.status==='PASS' && !r.play).length,
      missingMods:records.filter(({r})=>r.play && !Array.isArray(r.play.mods)).length,
      withBest:records.filter(({r})=>r.best).length,
      withSingles:records.filter(({r})=>r.singles?.length).length,
      lineMismatch:records.filter(({display})=>display.mismatch).length,
      checkEligibility:records.filter(({display})=>display.note==='dan.checkEligibility').length
    }
  })
}

// A course earns one pass, but its standard score must stay on its own track.
export function courseView(c: DanSet['courses'][number], track: 'standard'|'gokou'): DanRecord {
  if (track === 'gokou') return c.gokou!
  const r = c.standard
  if (c.gokou?.status !== 'PASS' || r.status === 'PASS' || r.status === 'GOKOU_ONLY') return r
  // Legacy APIs sometimes send the leaderboard E score as a failed standard attempt.
  return {status:'GOKOU_ONLY', line:r.line, reason:'LEGACY_SUMMARY', singles:r.singles,
    lastAttempt:(r.status === 'FAIL' || r.status === 'Choke') && r.play &&
      ['C','D'].includes(r.play.judge) && r.play.client === 'Malody V'
      ? {...r,status:r.status} : undefined}
}

export function courseMatches(c: DanSet['courses'][number], track:'standard'|'gokou', filter:string) {
  const status = courseView(c,track).status
  if (filter === 'PASS') return status === 'PASS' || status === 'GOKOU_ONLY'
  if (filter === 'gokouPass') return c.gokou?.status === 'PASS'
  if (filter === 'notPassed') return status === 'FAIL' || status === 'Choke'
  return status === filter
}
