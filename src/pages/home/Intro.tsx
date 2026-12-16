import { useEffect } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchIntroData } from '../../network/pageWeb'
import ModeIcon from '../../components/ModeIcon'
import { vt } from '../../utils/v3Text'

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
  { id: 0, name: 'Key' },
  { id: 3, name: 'Catch' },
  { id: 4, name: 'Pad' },
  { id: 5, name: 'Taiko' },
  { id: 6, name: 'Ring' },
  { id: 7, name: 'Slide' },
]

export default function Intro() {
  const { lang } = useI18n()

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
            <p className="page-head-sub">{vt(lang, 'intro.subtitle')}</p>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Link href="/" className="btn-ink">
            {vt(lang, 'intro.enterCommunity')}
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
          <h2>{vt(lang, 'intro.modesTitle')}</h2>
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
                  {vt(lang, 'intro.browseCharts')}
                </Link>
              </div>
              <p className="v3-store-desc">{vt(lang, `intro.mode.${m.id}`)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section-block" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-bar">
          <h2>{vt(lang, 'intro.featuresTitle')}</h2>
        </div>
        <div className="v3-store-grid">
          <article className="v3-store-card">
            <h3 className="v3-store-name">{vt(lang, 'intro.feature.skinTitle')}</h3>
            <p className="v3-store-desc">{vt(lang, 'intro.feature.skinDesc')}</p>
          </article>
          <article className="v3-store-card">
            <h3 className="v3-store-name">{vt(lang, 'intro.feature.editorTitle')}</h3>
            <p className="v3-store-desc">{vt(lang, 'intro.feature.editorDesc')}</p>
          </article>
          <article className="v3-store-card">
            <h3 className="v3-store-name">{vt(lang, 'intro.feature.multiTitle')}</h3>
            <p className="v3-store-desc">{vt(lang, 'intro.feature.multiDesc')}</p>
          </article>
        </div>
      </section>
    </PageShell>
  )
}
