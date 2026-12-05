import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Shell } from '../../components/Layout'
import { ModIcons } from '../../components/ModIcons'
import { useSession } from '../../components/SessionProvider'
import { Pager } from '../../components/fragments'
import { useLoad } from '../../lib/useLoad'
import { showNotify } from '../../lib/notify'
import { URLS, staticUrl } from '../../lib/urls'
import { fetchScorePage, operateScore } from '../../network/pageContent'
import { avatarUrl, coverUrl, modeLabel } from '../../utils/formatters'
import { t as i18nT } from '../../i18n'
import { asString as s, num as n, asArray, floatFormat } from '../../utils/data'
import type { AnyRec as Rec } from '../../utils/data'
import type { WebResp } from '../../network/pageBase'
import { scoreOperationErrorKey, SCORE_OP_FALLBACK_KEY } from './scoreMessages'

type ScoreData = {
  chart: Rec
  list: Rec[]
  backId: string
  isAdmin: boolean
  total: number
}
const FALLBACK: ScoreData = { chart: {}, list: [], backId: '', isAdmin: false, total: 1 }

const fmt2 = (v: unknown): string => floatFormat(v, 2)
const coverSrc = (v: unknown): string => {
  const raw = s(v)
  if (!raw) return staticUrl('img/cover.png')
  return coverUrl(raw)
}

export default function ScorePage() {
  const { isLogin } = useSession()
  const { pathname, search } = useLocation()
  const m = pathname.match(/^\/score\/(\d+)/)
  const chartId = m ? Number(m[1]) : 0
  const qFrom = new URLSearchParams(search).get('from')

  const [page, setPage] = useState(1)
  const [from, setFrom] = useState<number>(n(qFrom, 0))

  const { data, reload } = useLoad<ScoreData>(
    async () => {
      const res = (await fetchScorePage(chartId, page, from)) as Rec
      const d: Rec = (res?.data && !Array.isArray(res.data) && typeof res.data === 'object')
        ? (res.data as Rec)
        : {}
      return {
        chart: (d.chart ?? res.chart ?? {}) as Rec,
        list: asArray<Rec>(d.data ?? d.list ?? d.items ?? res.data ?? res.list ?? res),
        backId: s(d.back_id ?? res.back_id),
        isAdmin: Boolean(d.isAdmin ?? res.isAdmin),
        total: Math.max(1, n(d.total ?? res.total, 1)),
      }
    },
    [chartId, page, from],
    FALLBACK,
  )

  // 按后端返回码给出对应提示，并走 i18n：-2 是「没有对应道具」而不是没权限。
  const notifyScoreError = (res?: WebResp): boolean => {
    const key = scoreOperationErrorKey(res?.code)
    if (!key) return false
    showNotify(i18nT(key), 'err')
    return true
  }

  const clearAll = async () => {
    if (!window.confirm('Are you sure to do this?')) return
    try {
      const res = await operateScore({ chart_id: chartId, type: 'clear' })
      if (notifyScoreError(res)) return
      reload()
    } catch {
      showNotify(i18nT(SCORE_OP_FALLBACK_KEY), 'err')
    }
  }

  const deleteMy = async () => {
    if (!window.confirm('Delete score is unrecoverable, sure to continue?')) return
    try {
      const res = await operateScore({ chart_id: chartId, from, type: 'delmy' })
      if (notifyScoreError(res)) return
      reload()
    } catch {
      showNotify(i18nT(SCORE_OP_FALLBACK_KEY), 'err')
    }
  }

  const changeFrom = (f: number) => {
    setFrom(f)
  }

  const chart = data.chart
  const song: Rec = (chart.song ?? {}) as Rec

  const sidebar = (
    <>
      <h4>{i18nT('Platforms')}</h4>
      <div className="option">
        <a href={`${URLS.score(chartId)}?from=0`} onClick={(e) => { e.preventDefault(); changeFrom(0) }}>Windows &amp; Mac</a>
        <a href={`${URLS.score(chartId)}?from=2`} onClick={(e) => { e.preventDefault(); changeFrom(2) }}>iOS &amp; Android</a>
      </div>
    </>
  )

  return (
    <Shell variant="two-col" title={i18nT('Ranking')} css={['score.css']} contCls="" sidebar={sidebar}>
      <div className="g_title">Ranking:&nbsp;{s(song.title)} - {s(chart.version)}</div>
      <div className="g_cont" data-id={chartId}>
        <div className="g_actbar">
          {data.backId && <a href={URLS.chartPage(data.backId)} className="g_btn">{i18nT('Back to chart')}</a>}
          {data.isAdmin && (
            <a href="#" className="g_btn btn" data-type="del" onClick={(e) => { e.preventDefault(); void clearAll() }}>{i18nT('Clear All Records')}</a>
          )}
          {isLogin && <a href="#" className="g_btn btn" data-type="delmy" onClick={(e) => { e.preventDefault(); void deleteMy() }}>{i18nT('Remove score')}</a>}
        </div>

        <div className="g_temp temp song">
          <div className="bg">
            <h1>{i18nT('Chart information')}</h1>
            {song.cover && <div className="left g_cover" style={{ backgroundImage: `url(${coverSrc(song.cover_url ?? song.cover)})` }}></div>}
            <div className="right">
              <h2><label>{i18nT('Title')}</label><span className="textfix">{s(song.title)}</span></h2>
              <h2><label>{i18nT('Artist')}</label><span className="textfix">{s(song.artist)}</span></h2>
              <h2><label>{i18nT('Version')}</label><span>{s(chart.version)}</span></h2>
              <h2><label>{i18nT('Mode')}</label><span>{modeLabel(chart.mode)}</span></h2>
              <h2><label>{i18nT('Release Date')}</label><span>{s(chart.lastedit_str)}</span></h2>
            </div>
          </div>
        </div>

        {data.list.length > 0 ? (
          <>
            <div className="g_memo">
              <span className="g_round">{from === 2 ? i18nT('Scores from iOS or Android') : i18nT('Scores from Windows & Mac')}</span>
            </div>
            <div className="list_head">
              <span className="rank">{i18nT('Rank')}</span>
              <span className="name">{i18nT('Player')}</span>
              <span className="score">{i18nT('Score')}</span>
              <span className="combo">{i18nT('Combo')}</span>
              <span className="acc">{i18nT('Acc.')}</span>
              <span className="mod">{i18nT('Mod')}</span>
              <span className="time">{i18nT('Achieved')}</span>
            </div>
            <ul className="list">
              {data.list.map((item: Rec, i: number) => {
                const u: Rec = (item.user ?? item) as Rec
                const uid = item.user_id ?? u.id ?? 0
                return (
                  <li className="" title={`${s(item.best)}/${s(item.cool)}/${s(item.good)}/${s(item.miss)}`} key={i}>
                    <span className="rank"><img className="g_round" src={avatarUrl(u.avatar, uid)} alt={s(u.username)} /></span>
                    {i < 3
                      ? <i className={`label top-${i + 1}`}></i>
                      : <i className="ranknum">{i + 1}</i>}
                    <span className="name textfix"><a href={URLS.user(uid)}>{s(u.username)}</a></span>
                    <span className="score">{s(item.score)}</span>
                    <span className="combo">{s(item.combo)}</span>
                    <span className="acc">
                      <i className={`g_round color-${n(item.judge)}`} style={{ width: `${n(item.acc)}%` }}></i>
                      <em>{fmt2(item.acc)}%</em>
                    </span>
                    <span className="mod"><ModIcons value={item.mod ?? item.mods} none /></span>
                    <span className="time textfix">{s(item.time_str)}</span>
                    {data.isAdmin && (
                      <span className="combo"><a target="_blank" rel="noreferrer" href={`/score/dscore?touid=${uid}&cid=${chartId}`}>Remove</a></span>
                    )}
                  </li>
                )
              })}
            </ul>
            <Pager page={page} total={data.total} onChange={(p: number) => { setPage(p) }} />
          </>
        ) : (
          <div className="g_memo"><span className="g_round">{i18nT('No Score Currently')}</span></div>
        )}
      </div>
    </Shell>
  )
}
