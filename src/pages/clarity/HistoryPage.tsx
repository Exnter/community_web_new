import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { fetchRoomHistoryLog } from '../../network/api'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { avatarUidUrl } from '../../utils/formatters'
import { isSafeHistoryMid } from '../../utils/security'
import { ct } from '../../utils/clarityText'
import AvatarImage from '../../components/AvatarImage'
import { ModIcons, decodeModKeys } from '../../components/ModIcons'

type HistoryEvent = {
  ts: number
  event: string
  fields: Record<string, string>
  raw: string
}

type MatchGroup = {
  id: string
  start?: HistoryEvent
  end?: HistoryEvent
  scores: HistoryEvent[]
}

const SCORE_HIDDEN_KEYS = new Set([
  'uid',
  'room',
  'match',
  'name',
  'username',
  'uname',
  'score',
  'acc',
  'combo',
  'fullcombo',
  'full_combo',
  'fc',
])

const PREFERRED_FIELDS: Record<string, string[]> = {
  ROOM_CREATE: ['room', 'name', 'host', 'slots'],
  PLAYER_JOIN: ['uid', 'room'],
  PLAYER_QUIT: ['uid', 'room'],
  HOST_CHANGE: ['host', 'room'],
  CHART_CHANGE: ['chart', 'title'],
  CONFIG_CHANGE: [
    'room',
    'mod',
    'team',
    'red_name',
    'blue_name',
    'judge',
    'pro',
    'score_mode',
    'turbo',
    'allow_free',
  ],
  TEAM_CHANGE: ['uid', 'team', 'room'],
  ROOM_DISMISS: ['room'],
}

const isNumericId = (val?: string) => Boolean(val && /^[0-9]+$/.test(val))

const isTruthyFlag = (val?: string) => {
  if (!val) return false
  return ['1', 'true', 'yes', 'on'].includes(val.trim().toLowerCase())
}

const parseTeams = (raw?: string): Array<{ uid: string; team?: string }> => {
  if (!raw) return []
  return raw
    .split(',')
    .map((part) => {
      const [uid, team] = part.split(':')
      return { uid: uid?.trim() ?? '', team: team?.trim() || undefined }
    })
    .filter((item) => Boolean(item.uid))
}

const parseHistoryLog = (text: string): { events: HistoryEvent[]; invalid: number } => {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  const events: HistoryEvent[] = []
  let invalid = 0

  lines.forEach((raw) => {
    const parts = raw.split('\x1f')
    if (parts.length < 2) {
      invalid += 1
      return
    }
    const ts = Number(parts[0])
    if (!Number.isFinite(ts)) {
      invalid += 1
      return
    }
    const event = parts[1].trim()
    const fields = Object.create(null) as Record<string, string>
    for (let i = 2; i < parts.length; i++) {
      const seg = parts[i]
      if (!seg) continue
      const eqIdx = seg.indexOf('=')
      if (eqIdx === -1) {
        if (seg !== '__proto__' && seg !== 'constructor' && seg !== 'prototype') {
          fields[seg] = ''
        }
      } else {
        const k = seg.slice(0, eqIdx)
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue
        const vRaw = seg.slice(eqIdx + 1)
        try {
          fields[k] = decodeURIComponent(vRaw)
        } catch {
          fields[k] = vRaw
        }
      }
    }
    events.push({ ts, event, fields, raw })
  })

  return { events, invalid }
}

const formatTime = (ts?: number) => {
  if (!ts) return ''
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString()
}

export function HistoryPage() {
  const { lang, t } = useI18n()
  const { location, navigate } = useRouter()

  const mid = useMemo(
    () => (new URLSearchParams(location.search).get('mid') ?? '').trim(),
    [location.search]
  )

  const [midInput, setMidInput] = useState(mid)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [events, setEvents] = useState<HistoryEvent[]>([])
  const [invalidLines, setInvalidLines] = useState(0)

  useEffect(() => {
    setMidInput(mid)
  }, [mid])

  useEffect(() => {
    if (!mid) {
      setError(t('history.error.missingMid'))
      setEvents([])
      setInvalidLines(0)
      return
    }
    if (!isSafeHistoryMid(mid)) {
      setError(ct(lang, 'security.invalidHistoryMid'))
      setEvents([])
      setInvalidLines(0)
      return
    }

    let cancelled = false
    setLoading(true)
    setError('')

    fetchRoomHistoryLog({ mid })
      .then((text) => {
        if (cancelled) return
        const parsed = parseHistoryLog(text)
        setEvents(parsed.events)
        setInvalidLines(parsed.invalid)
        if (!parsed.events.length) {
          setError(t('history.empty'))
        }
      })
      .catch((err) => {
        console.error(err)
        if (cancelled) return
        const msg = err instanceof Error ? err.message : ''
        setError(
          msg.startsWith('Request failed')
            ? t('history.error.fetch')
            : t('history.error.network')
        )
        setEvents([])
        setInvalidLines(0)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [lang, mid, t])

  const { matchGroups, timeline, playerCount, timeRange } = useMemo(() => {
    const map = new Map<string, MatchGroup>()
    const tl: HistoryEvent[] = []
    const players = new Set<string>()
    let minTs = Infinity
    let maxTs = -Infinity

    events.forEach((ev) => {
      if (Number.isFinite(ev.ts)) {
        if (ev.ts < minTs) minTs = ev.ts
        if (ev.ts > maxTs) maxTs = ev.ts
      }
      if (ev.fields.uid) players.add(ev.fields.uid)
      if (ev.fields.host) players.add(ev.fields.host)
      if (ev.fields.winner_uid) players.add(ev.fields.winner_uid)
      parseTeams(ev.fields.teams).forEach((tm) => players.add(tm.uid))

      const matchId = ev.fields.match
      if (
        matchId &&
        (ev.event === 'MATCH_START' || ev.event === 'MATCH_END' || ev.event === 'SCORE')
      ) {
        let group = map.get(matchId)
        if (!group) {
          group = { id: matchId, scores: [] }
          map.set(matchId, group)
        }
        if (ev.event === 'MATCH_START') group.start = ev
        else if (ev.event === 'MATCH_END') group.end = ev
        else group.scores.push(ev)
      } else {
        tl.push(ev)
      }
    })

    const groups = Array.from(map.values()).sort(
      (a, b) => (a.start?.ts ?? 0) - (b.start?.ts ?? 0)
    )
    tl.sort((a, b) => a.ts - b.ts)

    const range =
      Number.isFinite(minTs) && Number.isFinite(maxTs)
        ? `${formatTime(minTs)} → ${formatTime(maxTs)}`
        : '—'

    return {
      matchGroups: groups,
      timeline: tl,
      playerCount: players.size,
      timeRange: range,
    }
  }, [events])

  const fieldLabel = (key: string, eventType?: string) => {
    if (eventType === 'CONFIG_CHANGE' && key === 'team') {
      const lbl = t('history.field.teamMode')
      return lbl !== 'history.field.teamMode' ? lbl : 'team'
    }
    const k = `history.field.${key}`
    const translated = t(k)
    return translated !== k ? translated : key
  }

  const eventLabelMap: Record<string, string> = {
    ROOM_CREATE: 'history.event.roomCreate',
    PLAYER_JOIN: 'history.event.playerJoin',
    PLAYER_QUIT: 'history.event.playerQuit',
    HOST_CHANGE: 'history.event.hostChange',
    CHART_CHANGE: 'history.event.chartChange',
    CONFIG_CHANGE: 'history.event.configChange',
    TEAM_CHANGE: 'history.event.teamChange',
    MATCH_START: 'history.event.matchStart',
    MATCH_END: 'history.event.matchEnd',
    SCORE: 'history.event.score',
    ROOM_DISMISS: 'history.event.roomDismiss',
  }

  const eventLabel = (ev: string) => {
    const k = Object.prototype.hasOwnProperty.call(eventLabelMap, ev) ? eventLabelMap[ev] : undefined
    return k ? t(k) : t('history.event.unknown')
  }

  const renderUserChip = (uid: string, displayName?: string, team?: string) => {
    const numeric = isNumericId(uid)
    const content = (
      <>
        <AvatarImage
          src={numeric ? avatarUidUrl(Number(uid)) : undefined}
          seed={uid}
          alt={displayName || uid}
          className="avatar-img avatar-xs"
          width={24}
          height={24}
        />
        <span>{displayName || uid}</span>
        {displayName && <span className="mono" style={{ fontSize: 11, color: 'var(--ink-400)' }}>#{uid}</span>}
        {team && <span className="pill-tag">{team}</span>}
      </>
    )
    return numeric ? (
      <Link key={`${uid}-${team ?? ''}`} href={`/player/${uid}`} className="user-chip">
        {content}
      </Link>
    ) : (
      <span key={`${uid}-${team ?? ''}`} className="user-chip">
        {content}
      </span>
    )
  }

  const handleMidSubmit = (e: FormEvent) => {
    e.preventDefault()
    const clean = midInput.trim()
    if (!clean) return
    navigate(`/history?mid=${encodeURIComponent(clean)}`)
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('history.title')}</h1>
            <p className="page-head-sub">
              {mid ? t('history.meta.mid', { mid }) : t('history.desc')}
            </p>
          </div>
        </div>

        <form className="search-row" onSubmit={handleMidSubmit} style={{ maxInlineSize: 520 }}>
          <label className="floating-search">
            <input
              type="text"
              className="mono"
              value={midInput}
              placeholder={ct(lang, 'history.midPlaceholder')}
              onChange={(e) => setMidInput(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-ink" disabled={loading}>
            {loading && <span className="loading-spinner" aria-hidden="true" />}
            {loading ? t('history.input.loading') : ct(lang, 'history.midSubmit')}
          </button>
        </form>

        {events.length > 0 && (
          <div className="hero-whisper-meta num">
            <span>
              <b>{events.length}</b> {t('history.stats.events')}
            </span>
            <span>
              <b>{matchGroups.length}</b> {t('history.stats.matches')}
            </span>
            <span>
              <b>{playerCount}</b> {t('history.stats.players')}
            </span>
            <span>{timeRange}</span>
          </div>
        )}
      </section>

      {invalidLines > 0 && (
        <div className="clarity-notice is-mist">
          {t('history.meta.invalid', { count: invalidLines })}
        </div>
      )}

      {error && <div className="clarity-notice is-error">{error}</div>}

      {loading && (
        <div className="surface-sheet form-stack">
          <div className="skel-block" style={{ inlineSize: '42%', blockSize: 20 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 56 }} />
          <div className="skel-block" style={{ inlineSize: '100%', blockSize: 56 }} />
        </div>
      )}

      {/* Matches Section */}
      {!loading && matchGroups.length > 0 && (
        <section className="section-block">
          <div className="section-bar">
            <h2>
              {t('history.section.matches')} ({matchGroups.length})
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {matchGroups.map((group) => {
              const startF = group.start?.fields ?? {}
              const endF = group.end?.fields ?? {}
              const songValue = startF.sid ?? startF.song
              const teams = parseTeams(startF.teams)

              return (
                <article key={group.id} className="surface-sheet form-stack">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="pill-tag is-ink mono">#{group.id}</span>
                      <strong style={{ fontFamily: 'var(--font-display)', fontSize: 17 }}>
                        {startF.title ||
                          (startF.chart
                            ? `${t('history.field.chart')} #${startF.chart}`
                            : t('history.match.label', { id: group.id }))}
                      </strong>
                    </div>
                    <span className="num" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                      {group.start?.ts ? formatTime(group.start.ts) : '—'}
                      {group.end?.ts ? ` → ${formatTime(group.end.ts)}` : ''}
                    </span>
                  </div>

                  <div className="history-match-meta">
                    {startF.chart && (
                      <span>
                        {t('history.field.chart')}:{' '}
                        {isNumericId(startF.chart) ? (
                          <Link href={`/chart/${startF.chart}`} style={{ color: 'var(--brand-600)', fontWeight: 500 }}>
                            #{startF.chart}
                          </Link>
                        ) : (
                          startF.chart
                        )}
                      </span>
                    )}
                    {songValue && (
                      <span>
                        {t('history.field.song')}:{' '}
                        {isNumericId(songValue) ? (
                          <Link href={`/song/${songValue}`} style={{ color: 'var(--brand-600)', fontWeight: 500 }}>
                            #{songValue}
                          </Link>
                        ) : (
                          songValue
                        )}
                      </span>
                    )}
                    {endF.winner_uid && (
                      <span>
                        {t('history.field.winner')}: {endF.winner_uid}
                      </span>
                    )}
                    {endF.score_mode && (
                      <span>
                        {t('history.field.scoreMode')}: {endF.score_mode}
                      </span>
                    )}
                  </div>

                  {teams.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {teams.map((tm) => renderUserChip(tm.uid, undefined, tm.team))}
                    </div>
                  )}

                  {group.scores.length > 0 && (
                    <div className="table-scroll">
                      <table className="clarity-spaced-table history-match-table">
                        <thead>
                          <tr>
                            <th>{ct(lang, 'history.table.player')}</th>
                            <th className="is-num" style={{ inlineSize: 110 }}>
                              {ct(lang, 'history.table.score')}
                            </th>
                            <th className="is-num" style={{ inlineSize: 90 }}>
                              {ct(lang, 'history.table.acc')}
                            </th>
                            <th className="is-num" style={{ inlineSize: 100 }}>
                              {ct(lang, 'history.table.combo')}
                            </th>
                            <th>{ct(lang, 'history.table.details')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.scores.map((sc, scIdx) => {
                            const f = sc.fields
                            const displayName = f.name || f.username || f.uname
                            const isFc =
                              isTruthyFlag(f.fullcombo) ||
                              isTruthyFlag(f.full_combo) ||
                              isTruthyFlag(f.fc)
                            const modKeys = decodeModKeys(f.mod)
                            const extras = Object.entries(f)
                              .filter(
                                ([k, v]) =>
                                  !SCORE_HIDDEN_KEYS.has(k) &&
                                  Boolean(v) &&
                                  !(k === 'mod' && modKeys.length > 0)
                              )
                              .map(([k, v]) => `${fieldLabel(k)}: ${v}`)
                              .join(' · ')

                            return (
                              <tr key={`${sc.ts}-${scIdx}`}>
                                <td data-col="player" style={{ background: 'var(--canvas)' }}>
                                  {f.uid ? renderUserChip(f.uid, displayName) : (displayName || '—')}
                                </td>
                                <td
                                  data-col="score"
                                  data-label={ct(lang, 'history.table.score')}
                                  className="is-num table-score-val"
                                  style={{ background: 'var(--canvas)' }}
                                >
                                  {f.score ?? '—'}
                                </td>
                                <td
                                  data-col="acc"
                                  data-label={ct(lang, 'history.table.acc')}
                                  className="is-num"
                                  style={{ background: 'var(--canvas)' }}
                                >
                                  {f.acc ? `${f.acc}%` : '—'}
                                </td>
                                <td
                                  data-col="combo"
                                  data-label={ct(lang, 'history.table.combo')}
                                  className="is-num"
                                  style={{ background: 'var(--canvas)' }}
                                >
                                  {f.combo ?? '—'}
                                  {isFc && (
                                    <span className="pill-tag is-ink" style={{ marginInlineStart: 6 }}>
                                      FC
                                    </span>
                                  )}
                                </td>
                                <td
                                  data-col="details"
                                  data-label={ct(lang, 'history.table.details')}
                                  style={{ background: 'var(--canvas)', fontSize: 12, color: 'var(--ink-500)' }}
                                >
                                  {modKeys.length > 0 || extras ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                      {modKeys.length > 0 && (
                                        <ModIcons value={f.mod} size={17} variant="badge" />
                                      )}
                                      {extras && <span>{extras}</span>}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        </section>
      )}

      {/* Timeline Section */}
      {!loading && timeline.length > 0 && (
        <section className="section-block">
          <div className="section-bar">
            <h2>
              {t('history.section.timeline')} ({timeline.length})
            </h2>
          </div>

          <div className="topic-stack">
            {timeline.map((ev, idx) => {
              const keys = Object.prototype.hasOwnProperty.call(PREFERRED_FIELDS, ev.event)
                ? PREFERRED_FIELDS[ev.event]
                : Object.keys(ev.fields)
              const entries = keys
                .filter((k) => k !== 'room' && Boolean(ev.fields[k]))
                .map((k) => ({ key: k, val: ev.fields[k] }))

              return (
                <div key={`${ev.ts}-${idx}`} className="timeline-row">
                  <span className="num history-timeline-stamp" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
                    {formatTime(ev.ts)}
                  </span>
                  <span className="pill-tag is-ink">{eventLabel(ev.event)}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', alignItems: 'center', fontSize: 13 }}>
                    {entries.length === 0 ? (
                      <span style={{ color: 'var(--ink-400)' }}>—</span>
                    ) : (
                      entries.map(({ key, val }) => {
                        if (key === 'teams') {
                          return (
                            <span key={key} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                              {parseTeams(val).map((tm) => renderUserChip(tm.uid, undefined, tm.team))}
                            </span>
                          )
                        }
                        if (key === 'uid' || key === 'host' || key === 'winner_uid') {
                          const displayName =
                            key === 'uid'
                              ? ev.fields.name || ev.fields.username || ev.fields.uname
                              : ev.fields[`${key}_name`]
                          return (
                            <span key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ color: 'var(--ink-400)', fontSize: 12 }}>
                                {fieldLabel(key, ev.event)}
                              </span>
                              {renderUserChip(val, displayName)}
                            </span>
                          )
                        }
                        if ((key === 'cid' || key === 'chart') && isNumericId(val)) {
                          return (
                            <span key={key}>
                              <span style={{ color: 'var(--ink-400)', fontSize: 12 }}>
                                {fieldLabel(key, ev.event)}:{' '}
                              </span>
                              <Link href={`/chart/${val}`} style={{ color: 'var(--brand-600)', fontWeight: 500 }}>
                                #{val}
                              </Link>
                            </span>
                          )
                        }
                        if ((key === 'sid' || key === 'song') && isNumericId(val)) {
                          return (
                            <span key={key}>
                              <span style={{ color: 'var(--ink-400)', fontSize: 12 }}>
                                {fieldLabel(key, ev.event)}:{' '}
                              </span>
                              <Link href={`/song/${val}`} style={{ color: 'var(--brand-600)', fontWeight: 500 }}>
                                #{val}
                              </Link>
                            </span>
                          )
                        }
                        return (
                          <span key={key}>
                            <span style={{ color: 'var(--ink-400)', fontSize: 12 }}>
                              {fieldLabel(key, ev.event)}:{' '}
                            </span>
                            <strong style={{ fontWeight: 500, color: 'var(--ink-900)' }}>{val}</strong>
                          </span>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </>
  )
}

export default HistoryPage
