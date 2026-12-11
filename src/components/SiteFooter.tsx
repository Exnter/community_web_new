import { Link } from '../context/RouterContext'
import { useI18n } from '../i18n'
import {
  DARK_MODE_ENABLED,
  useTheme,
  type ThemePreference,
} from '../context/ThemeContext'
import { ct } from '../utils/clarityText'

const THEME_OPTIONS: ThemePreference[] = ['light', 'dark', 'system']

export function SiteFooter() {
  const { lang, setLang, t, locales } = useI18n()
  const { preference, setPreference } = useTheme()

  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div>
          <h4>{ct(lang, 'footer.explore')}</h4>
          <ul>
            <li>
              <Link href="/" className="btn-ghost">{t('nav.home')}</Link>
            </li>
            <li>
              <Link href="/all_chart" className="btn-ghost">{t('nav.charts')}</Link>
            </li>
            <li>
              <Link href="/page/all/player" className="btn-ghost">{t('nav.players')}</Link>
            </li>
            <li>
              <Link href="/store/skin" className="btn-ghost">{t('nav.skins')}</Link>
            </li>
          </ul>
        </div>

        <div>
          <h4>{ct(lang, 'footer.community')}</h4>
          <ul>
            <li>
              <Link href="/score/event" className="btn-ghost">{t('nav.events')}</Link>
            </li>
            <li>
              <Link href="/page/all/daily" className="btn-ghost">{t('nav.daily')}</Link>
            </li>
            <li>
              <Link href="/wiki/2147" className="btn-ghost">{ct(lang, 'nav.wiki')}</Link>
            </li>
            <li>
              <Link href="/code" className="btn-ghost">{ct(lang, 'menu.code')}</Link>
            </li>
            <li>
              <Link href="/history" className="btn-ghost">{ct(lang, 'menu.history')}</Link>
            </li>
          </ul>
        </div>

        <div>
          <h4>{ct(lang, 'footer.about')}</h4>
          <ul>
            <li>{ct(lang, 'footer.tagline')}</li>
            <li>
              <a href="https://discord.gg/unk9hgF" target="_blank" rel="noopener noreferrer" className="btn-ghost">
                Discord ↗
              </a>
            </li>
            <li>
              <a href="https://www.facebook.com/MalodyHome" target="_blank" rel="noopener noreferrer" className="btn-ghost">
                Facebook ↗
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="footer-controls">
        <span>Copyright © 2013 ~ 2026 Mugzone</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
          <div className="footer-switch-group" role="group" aria-label={t('footer.language')}>
            {locales.map(({ code, name }) => (
              <button
                key={code}
                type="button"
                className={`footer-switch-btn${lang === code ? ' is-active' : ''}`}
                onClick={() => setLang(code)}
              >
                {name}
              </button>
            ))}
          </div>

          {DARK_MODE_ENABLED && (
            <div className="footer-switch-group" role="group" aria-label={t('footer.theme')}>
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={`footer-switch-btn${preference === opt ? ' is-active' : ''}`}
                  onClick={() => setPreference(opt)}
                >
                  {t(`theme.${opt}`)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}

export default SiteFooter
