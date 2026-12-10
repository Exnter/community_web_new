import { useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { Shell } from '../../components/Layout'
import { SkeletonHead, SkeletonRows } from '../../components/Skeleton'
import { useLoad } from '../../lib/useLoad'
import { asArray, floatFormat, formatTime } from '../../utils/data'
import { LoadingBlock } from '../../components/fragments'
import { showNotify } from '../../lib/notify'
import { URLS, staticUrl } from '../../lib/urls'
import { fetchSongInfo, fetchSongCharts, fetchWiki } from '../../network/api'
import { fetchSongPage, operateWikiPage } from '../../network/pageWeb'
import { bindHiddenToggles } from '../../utils/wiki'
import { useWikiHtml, useWikiLang } from '../../utils/wikiRender'
import { LangTabs, TalkWidget } from './WikiPage'
import { t as i18nT } from '../../i18n'
import { coverUrl } from '../../utils/formatters'


type ChartRow = {
  id?: number | string
  cid?: number | string
  display_version?: string
  version?: string
  level?: number | string
  length?: number | string
  mode?: number
  playcount?: number | string
  hot?: number | string
  author_id?: number | string
  uid?: number | string
  author?: { username?: string }
  creator?: string
  lastedit_str?: string
  time?: number | string
  type?: number
}
type TagRow = { id?: number | string; name?: string }
type SongState = {
  song: Record<string, any>
  songEx: { title: string; artist: string; hasOrg: boolean }
  charts: ChartRow[]
  tags: TagRow[]
  wikiRaw: string
  canCover: boolean
  canDel: boolean
  canMerge: boolean
  canEdit: boolean
}
const EMPTY_SONG: SongState = {
  song: {},
  songEx: { title: '', artist: '', hasOrg: false },
  charts: [],
  tags: [],
  wikiRaw: '',
  canCover: false,
  canDel: false,
  canMerge: false,
  canEdit: false,
}

const TYPE_LABELS = ['Alpha', 'Beta', 'Stable']

const displayVersion = (c: ChartRow): string => {
  if (c.display_version) return String(c.display_version)
  const raw = String(c.version ?? '')
  const lv = Number(c.level ?? 0)
  if (!Number.isFinite(lv) || lv <= 0) return raw
  return `${raw.replace(/LV\.\d+/gi, '')} Lv.${lv}`
}

function ChartList({ charts, songId }: { charts: ChartRow[]; songId: number | string }) {
  return (
    <div className="g_block chartlist">
      <div className="tip">{i18nT('Search')}<span>s{songId}</span>from client to download</div>
      <div className="bg">
        <h2>
          <i className="col1">{i18nT('Version')}</i>
          <i className="col2">{i18nT('Length')}</i>
          <i className="col3">{i18nT('Status')}</i>
          <i className="col4">{i18nT('Hot')}</i>
          <i className="col5">{i18nT('Creator')}</i>
          <i className="col6">{i18nT('Updated')}</i>
        </h2>
        {charts.map((c, i) => (
          <h2 className="item" key={`${c.id ?? 'c'}-${i}`}>
            <i className="col1 textfix">
              <img src={staticUrl(`img/mode/mode-${c.mode ?? 0}.png`)} alt="" />
              <a href={URLS.chartPage(c.id ?? c.cid ?? 0)}>{displayVersion(c)}</a>
            </i>
            <i className="col2">{c.length ?? ''}</i>
            <i className="col3">{c.type !== undefined ? (TYPE_LABELS[c.type] ?? c.type) : ''}</i>
            <i className="col4">{c.playcount ?? c.hot ?? 0}</i>
            <i className="col5 textfix"><a href={URLS.user(c.author_id ?? c.uid ?? 0)}>{c.author?.username ?? c.creator ?? ''}</a></i>
            <i className="col6">{c.lastedit_str ?? (c.time !== undefined ? formatTime(c.time) : '')}</i>
          </h2>
        ))}
      </div>
    </div>
  )
}

export default function SongPage() {
  const params = useParams<{ id?: string }>()
  const id = params.id
    ?? new URLSearchParams(window.location.search).get('id')
    ?? window.location.pathname.match(/\/(\d+)\/?$/)?.[1]
    ?? ''
  const keyFromQuery = new URLSearchParams(window.location.search).get('key')
  const key = keyFromQuery || `song_${id}`

  const { data, loading } = useLoad<SongState>(
    async () => {
      const sid = Number(id) || 0
      const [pageR, infoR, chartsR, wikiR] = await Promise.all([
        fetchSongPage(String(id)).catch(() => ({})),
        fetchSongInfo({ sid }).catch(() => ({})),
        fetchSongCharts({ sid }).catch(() => ({})),
        fetchWiki({ sid, lang: 0 }).catch(() => ({})),
      ])
      const p: any = (pageR as any)?.data ?? pageR ?? {}
      const info: any = infoR ?? {}
      const song: Record<string, any> = { ...info, ...(p.song ?? {}) }
      const songExRaw: any = p.song_ex ?? {}
      const title = String(songExRaw.title ?? info.title ?? song.title ?? '')
      const artist = String(songExRaw.artist ?? info.artist ?? song.artist ?? '')
      const hasOrg = Boolean(songExRaw.hasOrg) || (Boolean(song.titleOrg) && song.titleOrg !== song.title)
      const charts: ChartRow[] = asArray<ChartRow>(p.chartlist ?? (chartsR as any)?.data ?? chartsR)
      const tags: TagRow[] = asArray<any>(p.taglist ?? info.tagOptions ?? []).map((t: any) => {
        const inner = t?.tag ?? t
        return { id: inner?.id ?? t?.id, name: inner?.name ?? t?.name }
      })
      return {
        song,
        songEx: { title, artist, hasOrg },
        charts,
        tags,
        wikiRaw: String((wikiR as any)?.wiki ?? p.content ?? ''),
        canCover: p.canCover === true,
        canDel: p.canDel === true,
        canMerge: p.canMerge === true,
        canEdit: p.canEdit === true,
      }
    },
    [id],
    EMPTY_SONG,
  )

  const { lang, langRaw, changeLang } = useWikiLang(key)
  const finalHtml = useWikiHtml(langRaw !== null ? langRaw : data.wikiRaw)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => bindHiddenToggles(bodyRef.current), [finalHtml])

  const onEdit = (): void => {
    window.location.href = `/wiki/edit?key=${encodeURIComponent(key)}&lang=${lang}&from=${encodeURIComponent(window.location.pathname + window.location.search)}`
  }

  const onTool = async (type: string): Promise<void> => {
    if (type === 'edit') { onEdit(); return }
    if (type === 'edit_meta') {
      window.location.href = `/wiki/meta?key=${encodeURIComponent(key)}`
      return
    }
    if (type === 'del') {
      if (!window.confirm('Are you sure to delete the page?')) return
      try {
        await operateWikiPage('del', { key })
        window.location.href = URLS.index
      } catch (e) {
        showNotify(e instanceof Error && e.message ? e.message : 'Delete failed', 'err')
      }
      return
    }
    if (type === 'merge') {
      const v = window.prompt('enter new song id', '')
      if (v) {
        try { await operateWikiPage('merge', { key, new_song: Number(v) }); showNotify('Success', 'succ') }
        catch { showNotify('Transfer failed', 'err') }
      }
      return
    }
  }

  const song = data.song
  const rawCover = String(song.cover_url ?? song.cover ?? '')
  const cover = rawCover ? coverUrl(rawCover) : staticUrl('img/cover.png')
  const songId = song.id ?? id
  const title = String(song.title ?? '')
  const artist = String(song.artist ?? '')
  // finalHtml 来自上方唯一的 wiki 渲染器：译文优先，否则英文正文。
  const gWikiInner = finalHtml || (loading ? '' : '<div class="g_wiki_new btn" data-type="edit">Add description to the song</div>')

  return (
    <Shell
      variant="wide"
      title={title}
      css={['wiki.css', 'tmpl.css']}
      chead={song.cover ? <div className="cover" style={{ backgroundImage: `url(${cover})` }}></div> : undefined}
    >
      <div className="song_title g_rblock">
        <div className="coverb">
          {loading
            ? <div className="cover wb-skel"></div>
            : <div className="cover" style={{ backgroundImage: `url(${cover})` }}></div>}
          {data.canCover && (
            <a href={`/upload/cover?sid=${songId}`} className="g_toolbtn e" title="Edit meta"><i></i></a>
          )}
        </div>

        {loading ? <SkeletonHead /> : (
          <div className="right">
            {data.songEx.hasOrg && (
              <h3 className="textfix"><span className="textfix artist">{artist}</span> - {title}</h3>
            )}
            <h2 className="textfix title"><span className="textfix artist">{data.songEx.artist}</span> - {data.songEx.title}</h2>
            <h2 className="sub">
              <label>ID</label>:s<span>{songId}</span>&nbsp;&nbsp;
              <label>{i18nT('Length')}</label>:<span>{song.length ?? ''}s</span>&nbsp;&nbsp;
              <label>{i18nT('BPM')}</label>:<span>{floatFormat(song.bpm)}</span>
              <label>{i18nT('Last updated')}</label>:<span className="textfix">{song.lastedit_str ?? ''}</span>
            </h2>
            <h2 className="tags">
              {data.tags.length > 0 && (
                <>
                  <span>Tags:</span>
                  {data.tags.map((t, i) => (
                    <a key={`${t.id ?? 't'}-${i}`} href={`${URLS.chart}?tag=${t.id ?? 0}`}>{t.name ?? ''}</a>
                  ))}
                </>
              )}
            </h2>
          </div>
        )}

        <div className="tool">
          <a href="#" className="btn g_toolbtn e" data-type="edit_meta" title="Edit meta" onClick={(e) => { e.preventDefault(); void onTool('edit_meta') }}><i></i></a>
          <a href={`${URLS.change}?key=${key}`} className="g_toolbtn log" title="Change History"><i></i></a>
          {data.canDel && <a href="#" className="btn g_toolbtn d" data-type="del" title={i18nT('Delete')} onClick={(e) => { e.preventDefault(); void onTool('del') }}><i></i></a>}
          {data.canMerge && <a href="#" className="btn g_toolbtn m" data-type="merge" title="Merge to another song" onClick={(e) => { e.preventDefault(); void onTool('merge') }}><i></i></a>}
        </div>
      </div>

      {loading ? (
        <div className="g_cont2 g_rblock">
          <SkeletonRows count={3} />
        </div>
      ) : data.charts.length > 0 ? (
        <div className="g_cont2 g_rblock">
          <ChartList charts={data.charts} songId={songId} />
        </div>
      ) : (
        <div className="g_cont2 g_rblock nochart">
          {/* v3 /page/create 只建 article，?type=3 已不再有对应表单；保留说明文字，
              去掉会把用户带到空标题 article 表单的 Add 链接（谱面由编辑器上传创建）。 */}
          <span>{i18nT('You can add new charts to the song')}</span>
        </div>
      )}

      <div className="g_cont2 g_rblock">
        <div className="tool">
          <LangTabs value={lang} onChange={(c) => { void changeLang(c) }} />
          {data.canEdit && <a href="#" className="btn g_toolbtn e" data-type="edit" title={i18nT('Edit')} onClick={(e) => { e.preventDefault(); onEdit() }}><i></i></a>}
        </div>
        <div
          className="g_wiki"
          ref={bodyRef}
          onClick={(e) => { if ((e.target as HTMLElement).closest('.g_wiki_new')) onEdit() }}
        >
          <div dangerouslySetInnerHTML={{ __html: gWikiInner }} />
          <span className="clear"></span>
        </div>
        {loading && <LoadingBlock />}
      </div>

      <TalkWidget talkKey={key} hasOwner={false} />
    </Shell>
  )
}
