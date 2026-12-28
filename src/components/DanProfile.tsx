import { ModIcons, resolveModKey } from './ModIcons'
import { danDisplay, courseMatches, courseView } from './danDisplay'
import { useTheme } from '../context/ThemeContext'
import { type ReactNode, useRef, useState } from 'react'
import {
  type DanSet,
  type DanPlay,
  type DanRating,
  type DanRecord,
} from '../network/api'
import { modeLabel } from '../utils/formatters'
import { useI18n } from '../i18n'
import '../styles/dan.css'

type Course = DanSet['courses'][number]
type Track = 'standard' | 'gokou'
function Logo({ course, track }: { course?: Course; track: Track }) {
  const { resolvedTheme } = useTheme()
  if (!course) return <>—</>
  const { mark, label } = course
  if (!mark || !/^(REG-(0[0-9]|10)|EX-(0[1-9]|FINAL))$/.test(mark))
    return <strong className="dan-word">{label}</strong>
  // Dark folders contain pale artwork for dark surfaces.
  const darkSurface = mark === 'EX-FINAL' && resolvedTheme === 'dark'
  const folder = track === 'standard'
    ? (darkSurface ? 'Standard_Dark' : 'Standard')
    : (darkSurface ? 'Gokou_Dark' : 'Gokou_Light')
  return (
    <img
      className="dan-logo"
      alt={label}
      src={import.meta.env.BASE_URL + 'dan/' + folder + '/' + mark + '.webp'}
    />
  )
}
const allowedMods = ['Const', 'Flip', 'Dash', 'Rush', 'Random', 'Death']
function DanMods({ mods }: { mods?: string[] }) {
  if (!Array.isArray(mods) || !mods.length) return null
  const unknown = mods.filter(m => typeof m === 'string' && !resolveModKey(m))
  return <span className="dan-mods">
    <ModIcons dan value={mods} size={21} />
    {unknown.length > 0 && <small>{unknown.join(' + ')}</small>}
  </span>
}
function Score({ play, showMods = true }: { play: DanPlay; showMods?: boolean }) {
  return (
    <span className="dan-score-group">
    {showMods && <DanMods mods={play.mods} />}
    <strong className="dan-score">
      <span
        style={{
          color: {
            A: '#a5edb4',
            B: '#c5e94d',
            C: '#efdb79',
            D: '#f5a04b',
            E: '#ff4545',
          }[play.judge],
        }}
      >
        {play.judge}
      </span>{' '}
      {play.acc.toFixed(2)}%
    </strong>
    </span>
  )
}
function Stats({ play }: { play: DanPlay }) {
  return (
    play.stats && (
      <div className="dan-stats">
        {play.stats.map((n, i) => (
          <div key={i}>
            <small data-judgement={['', '', 'best', 'cool', 'good', ''][i] || undefined}>
              {['SCORE', 'MAX COMBO', 'BEST', 'COOL', 'GOOD', 'MISS'][i]}
            </small>
            <br />
            <b>{n.toLocaleString()}</b>
          </div>
        ))}
      </div>
    )
  )
}
function Result({ earned, series, mark, record, track }: { earned?: boolean; series: DanSet["series"]; mark?: string; record: DanRecord; track: Track }) {
  const { t } = useI18n()
  const { play, status, best, singles } = record
  const { line, mismatch, note } = danDisplay(series, mark, record, track)
  const only = status === 'GOKOU_ONLY'
  const attempt = record.lastAttempt
  const pass = status === 'PASS'
  const [first, setFirst] = useState(false)
  return (
    <>
      <div className="dan-row">
        {!(earned && pass) && <b data-result={status}>
          {only ? t('dan.only54') : status === 'NONE' ? t('dan.none') : status}
        </b>}
        {earned && pass && <span className="dan56-tag">{t('dan.only54')}</span>}
        {play && (
          <>
            <span>{play.client}</span>
            <time>{play.date}</time>
            {Array.isArray(play.mods) && !play.mods.length && <span>{t('dan.noMods')}</span>}
          </>
        )}
        {!only && <span>
          {t('dan.line')}  {line === undefined ? '—' : line.toFixed(2) + '%'}
          {mismatch && <small> ({t('dan.apiLine')} ≠ {series === 'v3' && mark?.startsWith('REG-') ? 95 : 96}%)</small>}
        </span>}
        {play && <Score play={play} />}
      </div>
      {only && <div className="dan54-hint">
        {t(record.reason === 'LEGACY_SUMMARY' ? 'dan.legacy56' : 'dan.retryStandard54')}
        {attempt?.play && (attempt.status === 'FAIL' || attempt.status === 'Choke') &&
          <details><summary>{t('dan.attempt54')}</summary>
            <div className="dan-row">{attempt.status} · {attempt.play.client} · {attempt.play.date}
              <Score play={attempt.play} /></div>
            <Stats play={attempt.play} />
          </details>}
      </div>}
      {note && <p>{t(note)}</p>}
      {import.meta.env.DEV && new URLSearchParams(window.location.search).get('danDebug') === '1' && (
        <details className="dan-debug">
          <summary>API · {series} / {mark} / {track}</summary>
          <pre>{JSON.stringify(record, null, 2)}</pre>
        </details>
      )}
      {pass && !play && <p>{t('dan.noDetails')}</p>}
      {play && <Stats play={play} />}
      {pass && best && (!play || best.acc > play.acc) && (
              <details>
                <summary>
                  {t('dan.best')} · {best.client} · {best.date}{' '}
                  <Score play={best} />
                </summary>
                <Stats play={best} />
              </details>
      )}

      {singles?.length ? (
        <>
          <div className="dan-row">
            <strong>{t('dan.single')}</strong>
            {singles.some((s) => s.first) && (
              <button className="dan-more" onClick={() => setFirst(!first)}>
                {t(first ? 'dan.pb' : 'dan.first')}
              </button>
            )}
          </div>
          <div className="dan-units">
            {singles.map((s) => {
              const row = first ? s.first : s
              return (
                <div key={s.cid}>
                  <div className="dan-row">
                    <b>{s.skill}</b>
                    <b className="dan-more" data-result={row?.status}>
                      {(row && row.status !== 'NONE' ? row.status : '—')}
                    </b>
                  </div>
                  <p>{s.title}</p>
                  <small>CID {s.cid}</small>
                  {row?.play && (
                    <>
                      <div className="dan-row">
                        <Score play={row.play} />
                      </div>
                      <small>
                        {row.play.client} · {row.play.date}
                      </small>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </>
      ) : null}
    </>
  )
}
function Radar({ data }: { data: DanRating }) {
  const { axes, max } = data
  const points = (scale?: number) =>
    axes
      .map((axis, i) => {
        const angle = (2 * Math.PI * i) / axes.length
        const r = 90 * (scale ?? Math.max(0, Math.min(1, axis.value / max)))
        return [100 + Math.sin(angle) * r, 100 - Math.cos(angle) * r].join(',')
      })
      .join(' ')
  return (
    <div className="dan-radar">
      {max > 0 && axes.length >= 3 && (
        <svg viewBox="0 0 200 200" aria-hidden="true">
          {[0.25, 0.5, 0.75, 1].map((n) => (
            <polygon
              key={n}
              points={points(n)}
              fill="none"
              stroke="currentColor"
              opacity=".18"
            />
          ))}
          <polygon points={points()} fill="#23b7a345" stroke="#23b7a3" />
          {axes.map((axis, i) => (
            <text
              key={axis.name}
              x={100 + 95 * Math.sin((2 * Math.PI * i) / axes.length)}
              y={103 - 95 * Math.cos((2 * Math.PI * i) / axes.length)}
              textAnchor="middle"
              fontSize="9"
              fill="currentColor"
            >
              {i + 1}
            </text>
          ))}
        </svg>
      )}
      <div>
        <h2>{data.score}</h2>
        {axes.map((a, i) => (
          <p key={a.name}>
            {i + 1}. {a.name} <b>{a.label}</b> · CID {a.cid}
          </p>
        ))}
      </div>
    </div>
  )
}
export function DanProfile({
  sets,
  index,
  select,
  rating,
  sortControl,
}: {
  sortControl?: ReactNode
  sets: DanSet[]
  index: number
  select: (n: number) => void
  rating: boolean
}) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const [track, setTrack] = useState<Track>('standard')
  const [filters, setFilters] = useState<Record<string,string>>({})
  const [expanded, setExpanded] = useState<string[]>([])
  const [view, setView] = useState({
    index: 0,
    track: 'standard' as Track,
    skills: false,
    cid: 0,
    year: false,
  })
  const selected = sets[index] ?? sets[0]
  const notice = (s: DanSet) => s.leaderboardOpen === false
    ? t('dan.closedLeaderboard')
    : !s.courses.length ? t(s.series === 'v4' ? 'dan.empty' : 'dan.none') : null
  const visible = sets.filter(
    (s) =>
      s === selected &&
      s.keyCount === selected.keyCount &&
      s.courses.length,
  )
  const name = (s: DanSet) =>
    s.name ??
    ([modeLabel(s.mode), s.keyCount ? s.keyCount + 'K' : '', s.version]
          .filter(Boolean)
          .join(' '))
  const available = (s: DanSet) =>
    s.courses.some((c) => c.gokou)
  const list = (s: DanSet, key: Track) => s.courses.filter((c) => c[key])
  const highest = (s: DanSet, key: Track) =>
    list(s, key)
      .filter((c) => courseMatches(c,key,'PASS'))
      .at(-1)
  const active = sets[view.index] ?? selected
  const key = available(active) ? view.track : 'standard'
  const courses = list(active, key)
  const course =
    courses.find((c) => c.cid === view.cid) ??
    highest(active, key) ??
    courses[0]
  const data = rating
    ? key === 'standard'
      ? active.rating
      : active.rating?.gokou
    : undefined
  const graph = view.year ? data?.year : data?.lifetime
  const open = (s: DanSet, skills = false, cid = 0) => {
    setView({ index: sets.indexOf(s), skills, cid, track, year: false })
    // Keep native dialog focus off the first MOD until the user navigates to it.
    if (dialog.current) {
      dialog.current.querySelector("b[data-dan-heading]")?.setAttribute("autofocus", "")
      dialog.current.showModal()
    }
  }
  const toggle = (id: string) =>
    setExpanded((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  function banner(s: DanSet, c: Course) {
    const file =
      s.mode === 3
          ? 'catch'
          : s.mode === 6
            ? 'ring'
            : s.keyCount === 6
              ? '6k'
              : s.series === 'v4'
                ? null
                : c.mark?.startsWith('EX-')
                  ? 'extra'
                  : 'regular'
    return file ? (
      <img
        className="dan-cover"
        alt=""
        src={import.meta.env.BASE_URL + 'dan/covers/' + file + '.webp'}
      />
    ) : null
  }
  function tabs(current: Track, change: (v: Track) => void) {
    return (['standard', 'gokou'] as const).map((v) => (
      <button key={v} aria-pressed={current === v} onClick={() => change(v)}>
        {t('dan.' + v)}
      </button>
    ))
  }
  const ruleLabel = (s: DanSet) => {
    const rule = s.series === 'ring' ? 'E ≥ 97%' :
      s.series === 'catch' || s.series === '6k' ? 'C ≥ 96%' :
      s.series === 'v3' ? 'REG C/E ≥ 95% · EX C/E ≥ 96%' :
      s.series === 'v4' ? 'REG C/E ≥ 96% · EX D/E ≥ 96%' : ''
    return <span className="dan-allowed"><small>{rule && rule + ' · '}{t('dan.allowed')}</small><DanMods mods={allowedMods} /></span>
  }
  const groups = [...new Set(courses.map((c) => c.group ?? ''))]
  return (
    <section className="surface-sheet dan-panel">
      <div className="dan-row">
        <b>{t('dan.title')}</b>
        {sets.length === 1 ? <span>{name(selected)}</span> : (
          <select
            aria-label={t('dan.title')}
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {sets.map((s, i) => (
              <option key={i} value={i}>
                {name(s)}
              </option>
            ))}
          </select>
        )}
        {sortControl}
        {ruleLabel(selected)}
        {visible.some(available) && tabs(track, setTrack)}

        {!!selected.courses.length && <button className="dan-more" onClick={() => open(selected)}>
          {t('dan.records')}
        </button>}
        {rating && selected.courses.length > 0 && selected.rating && (
          <button className="dan-accent" onClick={() => open(selected, true)}>
            {t('dan.rating')}
          </button>
        )}
      </div>
      {notice(selected) && <p role="status" className="dan-mode-empty">{notice(selected)}</p>}
      {visible.map((s) => {
        const k = available(s) ? track : 'standard'
        const peak = highest(s, k)
        const record = peak && courseView(peak,k)
        const id = (s.series ?? name(s)) + '-' + k
        const unfolded = expanded.includes(id)
        const all = list(s,k)
        const hasGokou = k === 'standard' && all.some(c => c.gokou?.status === 'PASS')
        const filter = filters[id] === 'gokouPass' && !hasGokou ? 'all53' : filters[id] ?? 'all53'
        const matches = (c: Course, f: string) => courseMatches(c,k,f)
        const rows = all.slice().reverse().filter(c => filter === 'all53' || matches(c, filter))
        const dates = all.filter(c => c[k]?.status === 'PASS' && c[k]?.play?.date)
          .sort((a,b) => b[k]!.play!.date.localeCompare(a[k]!.play!.date))
        return (
          <div key={id} className="dan-block">
            <button
              className="dan-hero"
              aria-expanded={unfolded}
              onClick={() => toggle(id)}
            >
              {peak && banner(s, peak)}
              <span>
                <span className="dan-row">
                  <Logo course={peak} track={k} />
                  {k === 'standard' && peak?.gokou?.status === 'PASS' && <span className="dan56-tag">{t('dan.only54')}</span>}
                  {record?.play && <Score play={record.play} showMods={false} />}
                </span>
                <small className="dan-peak-meta">
                  <span>{name(s)} · {t('dan.high')}</span>
                  <DanMods mods={(record?.status === 'GOKOU_ONLY' ? peak?.gokou?.play : record?.play)?.mods} />
                </small>
              </span>
              <span className="dan-more">
                {record?.play ? (
                  <>
                    {t('dan.achieved')} {record.play.date} ·{' '}
                    {record.play.client}
                  </>
                ) : (
                  t(record?.status === 'GOKOU_ONLY' ? 'dan.legacy56' : peak ? 'dan.noDetails' : 'dan.none')
                )}
              </span>
              <span>{unfolded ? '⌃' : '⌄'}</span>
            </button>
            {unfolded && (
              <>
                {dates.length > 0 && <details className="dan53-dates">
                  <summary>{t('dan.dates53')} · {dates.length}</summary>
                  {dates.map(c => <button key={c.cid} onClick={()=>open(s,false,c.cid)}>
                    {c[k]!.play!.date} · {c.label}</button>)}
                </details>}
                <div className="dan-row dan53-filter">
                  {['all53','PASS',...(hasGokou ? ['gokouPass'] : []),'notPassed','NONE'].map(f => <button key={f}
                    aria-pressed={filter === f} onClick={()=>setFilters(prev=>({...prev,[id]:f}))}>
                    {f === 'notPassed' ? t('dan.notPassed') : f === 'gokouPass' ? t('dan.only54') : f === 'all53' ? t('dan.all53') : f === 'NONE' ? t('dan.none') : f}
                    {' '}{f === 'all53' ? all.length : all.filter(c => matches(c, f)).length}
                  </button>)}
                </div>
                {!rows.length && filter !== 'all53' && <p>{t('dan.none')}</p>}
                {filter === 'all53' && record && <Result earned={k === 'standard' && peak?.gokou?.status === 'PASS'} series={s.series} mark={peak?.mark} key={peak?.cid} record={record} track={k} />}
                {rows
                  .map((c) => {
                    const r = courseView(c,k)
                    const earned = k === 'standard' && c.gokou?.status === 'PASS'
                    return (
                      <button
                        key={c.cid}
                        className="dan-line" data-unplayed={r.status === 'NONE'}
                        onClick={() => open(s, false, c.cid)}
                      >
                        {banner(s, c)}
                        <Logo course={c} track={k} />
                        {earned ? <b className="dan56-tag">{t('dan.only54')}</b> :
                          <b data-result={r.status}>{r.status === 'NONE' ? t('dan.none') : r.status}</b>}
                        {r.play ? <Score play={r.play} /> : <span>{r.status === 'PASS' ? t('dan.noDetails') : '—'}</span>}
                        <time>{r.play?.date}</time>›
                      </button>
                    )
                  })}
              </>
            )}
          </div>
        )
      })}
      <dialog
        ref={dialog}
        aria-label={t('dan.title')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          if (
            e.target === e.currentTarget &&
            (e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom)
          )
            e.currentTarget.close()
        }}
      >
        <div className="dan-row">
          <b tabIndex={-1} data-dan-heading>{name(active)}</b>{ruleLabel(active)}
          <button
            className="dan-more"
            aria-pressed={!view.skills}
            onClick={() => setView({ ...view, skills: false })}
          >
            {t('dan.records')}
          </button>
          {rating && !notice(active) && active.rating && (
            <button
              aria-pressed={view.skills}
              onClick={() => setView({ ...view, skills: true })}
            >
              {t('dan.rating')}
            </button>
          )}
          <button
            aria-label={t('dan.close')}
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        <div className="dan-row">
          {sets.length > 1 && sets.map((s, i) => (
            <button
              key={i}
              aria-pressed={active === s}
              onClick={() => {
                select(i)
                setView({ ...view, index: i, cid: 0, skills: view.skills && !!s.rating })
              }}
            >
              {name(s)}
            </button>
          ))}
          {available(active) &&
            tabs(key, (v) => {
              setTrack(v)
              setView({ ...view, track: v, cid: 0 })
            })}
        </div>
        {notice(active) ? <p role="status">{notice(active)}</p> : view.skills ? (
          <>
            <div className="dan-row">
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  aria-pressed={view.year === v}
                  onClick={() => setView({ ...view, year: v })}
                >
                  {t(v ? 'dan.year' : 'dan.life')}
                </button>
              ))}
              <small>{t('dan.estimate')}</small>
            </div>
            {graph ? <Radar data={graph} /> : <p>{t('dan.empty')}</p>}
          </>
        ) : (
          <>
            {groups.map((group) => (
              <div key={group} className="dan-list">
                <b>{group}</b>
                {courses
                  .filter((c) => (c.group ?? '') === group)
                  .map((c) => (
                    <button
                      key={c.cid}
                      aria-pressed={course === c}
                      data-unplayed={courseView(c,key).status === 'NONE'}
                      data-pass={courseMatches(c,key,'PASS')}
                      onClick={() => setView({ ...view, cid: c.cid })}
                    >
                      <Logo course={c} track={key} />
                    </button>
                  ))}
              </div>
            ))}
            {course ? (
              <>
                <h3>
                  {course.label} · CID {course.cid}
                </h3>
                {key === 'gokou' && course.gokou?.status === 'NONE' && course.standard.status === 'PASS' &&
                  <p className="dan54-hint">{t('dan.retryGokou54')}</p>}
                <Result
                  key={view.index + key + course.cid}
                  track={key}
                  series={active.series} mark={course.mark}
                  earned={key === 'standard' && course.gokou?.status === 'PASS'}
                  record={courseView(course,key)}
                />
              </>
            ) : (
              <p>{t('dan.empty')}</p>
            )}
          </>
        )}
      </dialog>
    </section>
  )
}
