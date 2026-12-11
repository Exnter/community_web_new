import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchIntroData } from '../../network/pageWeb'
import ModeIcon from '../../components/ModeIcon'

type IntroState = {
  version_win_emiria?: string | number
  version_ios_emiria?: string | number
  version_and_emiria?: string | number
  [key: string]: unknown
}

const EMPTY_INTRO: IntroState = {}

const unwrap = (res: unknown): IntroState => {
  if (!res || typeof res !== 'object') return {}
  const d = (res as { data?: unknown }).data
  const raw = d !== undefined && d !== null ? d : res
  return (raw && typeof raw === 'object' ? raw : {}) as IntroState
}

const MODES = [
  { id: 0, name: 'Key', zh: '下落式多键音轨，经典精准打击体验', en: 'Press matching keys as falling notes reach the judge line.' },
  { id: 3, name: 'Catch', zh: '左右移动接住音符，灵动节奏操控', en: 'Move the catcher smoothly to collect descending notes.' },
  { id: 4, name: 'Pad', zh: '方格点阵亮起即时敲击，多指协同', en: 'Tap glowing grid panels in rhythm across the playfield.' },
  { id: 5, name: 'Taiko', zh: '红蓝双色鼓点交替，还原经典太鼓', en: 'Hit Don and Ka rhythms with crisp percussion timing.' },
  { id: 6, name: 'Ring', zh: '环形轨道四周扩散，适合触控双指游玩', en: 'Track notes radiating along a circular ring.' },
  { id: 7, name: 'Slide', zh: '长按与连续滑条组合，流畅手势交互', en: 'Slide, hold, and weave fluidly across lanes.' },
]

export default function Intro() {
  const { lang } = useI18n()
  const isZh = lang.startsWith('zh')

  useEffect(() => {
    document.title = 'Malody V · Intro'
  }, [])

  const { data } = useLoad<IntroState>(
    async () => unwrap(await fetchIntroData()),
    [],
    EMPTY_INTRO,
  )

  const winVer = data.version_win_emiria ? `v${data.version_win_emiria}` : 'Steam'
  const iosVer = data.version_ios_emiria ? `v${data.version_ios_emiria}` : 'App Store'
  const andVer = data.version_and_emiria ? `v${data.version_and_emiria}` : 'Google Play'

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>Malody V</h1>
            <p className="page-head-sub">
              {isZh
                ? '跨平台多模式社区音游，内置全功能谱面编辑器、皮肤引擎与在线排位系统。'
                : 'Cross-platform multi-mode rhythm game community with an in-game chart editor, skin engine, and online rankings.'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Link href="/" className="btn-ink">
            {isZh ? '进入社区' : 'Enter Community'}
          </Link>
          <a
            href="https://store.steampowered.com/app/1512940/Malody_V/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-white"
          >
            PC / Mac · <span className="mono">{winVer}</span>
          </a>
          <a
            href="https://apps.apple.com/us/app/malody-v/id1566873256"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-white"
          >
            iOS · <span className="mono">{iosVer}</span>
          </a>
          <a
            href="https://play.google.com/store/apps/details?id=me.mugzone.emiria"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-white"
          >
            Android · <span className="mono">{andVer}</span>
          </a>
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-bar">
          <h2>{isZh ? '丰富游玩模式' : 'Rich Game Modes'}</h2>
        </div>
        <div className="v3-store-grid">
          {MODES.map((m) => (
            <article key={m.id} className="v3-store-card">
              <div className="v3-store-card-top">
                <h3 className="v3-store-name" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <ModeIcon mode={m.id} size={18} />
                  {m.name}
                </h3>
                <Link href={`/all_chart?mode=${m.id}`} className="btn-ghost" style={{ fontSize: 12.5 }}>
                  {isZh ? '浏览谱面 →' : 'Charts →'}
                </Link>
              </div>
              <p className="v3-store-desc">{isZh ? m.zh : m.en}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-bar">
          <h2>{isZh ? '核心特性' : 'Core Features'}</h2>
        </div>
        <div className="v3-store-grid">
          <article className="v3-store-card">
            <h3 className="v3-store-name">{isZh ? '高度可定制皮肤引擎' : 'Customizable Skin Engine'}</h3>
            <p className="v3-store-desc">
              {isZh
                ? '自由调整游玩界面中的每一个视觉元素，支持社区皮肤分享与高性能实时渲染。'
                : 'Customize every element of the playfield with a high-performance skin engine and community skin store.'}
            </p>
          </article>
          <article className="v3-store-card">
            <h3 className="v3-store-name">{isZh ? '内置全功能制谱器' : 'Full-Featured In-Game Editor'}</h3>
            <p className="v3-store-desc">
              {isZh
                ? '支持多模式可视化制谱与试玩预览，一键上传分享并与全球玩家共同打磨谱面。'
                : 'Visual editing and instant preview across all modes, with one-click community publishing.'}
            </p>
          </article>
          <article className="v3-store-card">
            <h3 className="v3-store-name">{isZh ? '跨平台 8 人在线联机' : '8-Player Online Multiplayer'}</h3>
            <p className="v3-store-desc">
              {isZh
                ? '全平台统一判定标准，支持任意模式与 Mod 组合同房对战，随时回顾历史战绩。'
                : 'Play together with up to 8 players across platforms using unified judgement rules and match histories.'}
            </p>
          </article>
        </div>
      </section>
    </PageShell>
  )
}
