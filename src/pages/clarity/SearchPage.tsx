import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { BizError, CODE_NOT_LOGIN, searchPlayer, searchWiki } from '../../network/api'
import { useI18n } from '../../i18n'
import { useAuth } from '../../context/AuthContext'
import { Link, useRouter } from '../../context/RouterContext'
import { avatarUidUrl } from '../../utils/formatters'
import { ct } from '../../utils/clarityText'
import AvatarImage from '../../components/AvatarImage'
import LoadMoreButton from '../../components/LoadMoreButton'
import { SubtabsBar } from '../../components/SubtabsBar'

type SearchType = 'wiki' | 'player'

type SearchResult =
  | { kind: 'wiki'; pid: number; title: string }
  | { kind: 'player'; uid: number; username: string }

const PAGE_SIZE = 20

const parseInitial = (search: string): { type: SearchType; keyword: string } => {
  const params = new URLSearchParams(search)
  return {
    type: params.get('type') === 'player' ? 'player' : 'wiki',
    keyword: params.get('keyword') ?? params.get('query') ?? '',
  }
}

export function SearchPage() {
  const { lang, t } = useI18n()
  const { isLoggedIn, openAuth } = useAuth()
  const { location } = useRouter()

  const [searchType, setSearchType] = useState<SearchType>(
    () => parseInitial(location.search).type
  )
  const [keyword, setKeyword] = useState(() => parseInitial(location.search).keyword)
  const [activeType, setActiveType] = useState<SearchType>(
    () => parseInitial(location.search).type
  )
  const [activeKeyword, setActiveKeyword] = useState(
    () => parseInitial(location.search).keyword
  )

  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [needLogin, setNeedLogin] = useState(false)
  const [hasSearched, setHasSearched] = useState(
    () => Boolean(parseInitial(location.search).keyword.trim())
  )
  const [hasMore, setHasMore] = useState(false)
  const [next, setNext] = useState(0)

  const reqTokenRef = useRef(0)

  const syncUrl = (nextType: SearchType, nextKeyword: string) => {
    const params = new URLSearchParams()
    params.set('type', nextType)
    if (nextKeyword) params.set('keyword', nextKeyword)
    window.history.replaceState(null, '', `/search?${params.toString()}`)
  }

  const loadResults = useCallback(
    async (nextType: SearchType, nextKeyword: string, reset: boolean, cursor = 0) => {
      const value = nextKeyword.trim()
      if (reset) syncUrl(nextType, value)
      if (!value) {
        setResults([])
        setError('')
        setNeedLogin(false)
        setHasSearched(false)
        setHasMore(false)
        setNext(0)
        return
      }

      if (!isLoggedIn) {
        setActiveType(nextType)
        setActiveKeyword(value)
        setHasSearched(true)
        setResults([])
        setError('')
        setNeedLogin(true)
        setHasMore(false)
        setNext(0)
        return
      }

      const token = ++reqTokenRef.current
      if (reset) {
        setActiveType(nextType)
        setActiveKeyword(value)
        setHasSearched(true)
        setLoading(true)
      } else {
        setLoadingMore(true)
      }
      setError('')
      setNeedLogin(false)

      const from = reset ? 0 : cursor
      try {
        if (nextType === 'wiki') {
          const resp = await searchWiki({ keyword: value, from, limit: PAGE_SIZE })
          if (token !== reqTokenRef.current) return
          if (resp.code === CODE_NOT_LOGIN) {
            setNeedLogin(true)
            setHasMore(false)
            if (reset) {
              setResults([])
              setNext(0)
            }
            return
          }
          if (resp.code !== 0) {
            setError(t('search.error.fetch'))
            setHasMore(false)
            if (reset) {
              setResults([])
              setNext(0)
            }
            return
          }
          const mapped: SearchResult[] = (resp.data ?? []).map((item) => ({
            kind: 'wiki',
            pid: item.pid,
            title: item.title,
          }))
          setResults((prev) => (reset ? mapped : [...prev, ...mapped]))
          setHasMore(Boolean(resp.hasMore))
          setNext(resp.next ?? from + mapped.length)
        } else {
          const resp = await searchPlayer({ keyword: value, from, limit: PAGE_SIZE })
          if (token !== reqTokenRef.current) return
          if (resp.code === CODE_NOT_LOGIN) {
            setNeedLogin(true)
            setHasMore(false)
            if (reset) {
              setResults([])
              setNext(0)
            }
            return
          }
          if (resp.code !== 0) {
            setError(t('search.error.fetch'))
            setHasMore(false)
            if (reset) {
              setResults([])
              setNext(0)
            }
            return
          }
          const mapped: SearchResult[] = (resp.data ?? []).map((item) => ({
            kind: 'player',
            uid: item.uid,
            username: item.username,
          }))
          setResults((prev) => (reset ? mapped : [...prev, ...mapped]))
          setHasMore(Boolean(resp.hasMore))
          setNext(resp.next ?? from + mapped.length)
        }
      } catch (err) {
        console.error(err)
        if (token !== reqTokenRef.current) return
        if (err instanceof BizError && err.code === CODE_NOT_LOGIN) {
          setNeedLogin(true)
        } else {
          setError(t('search.error.network'))
        }
        setHasMore(false)
        if (reset) {
          setResults([])
          setNext(0)
        }
      } finally {
        if (token === reqTokenRef.current) {
          if (reset) setLoading(false)
          else setLoadingMore(false)
        }
      }
    },
    [isLoggedIn, t]
  )

  useEffect(() => {
    const parsed = parseInitial(location.search)
    setSearchType(parsed.type)
    setKeyword(parsed.keyword)
    if (parsed.keyword.trim()) {
      loadResults(parsed.type, parsed.keyword, true)
    } else {
      setResults([])
      setHasSearched(false)
      setHasMore(false)
    }
  }, [loadResults, location.search])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    loadResults(searchType, keyword, true)
  }

  const handleClearKeyword = () => {
    setKeyword('')
    if (hasSearched || activeKeyword) {
      void loadResults(searchType, '', true)
    }
  }

  const switchType = (nextType: SearchType) => {
    setSearchType(nextType)
    if (keyword.trim()) {
      loadResults(nextType, keyword, true)
    } else {
      syncUrl(nextType, '')
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('search.title')}</h1>
            <p className="page-head-sub">{t('search.desc')}</p>
          </div>
          {keyword.trim() && (
            <Link
              href={`/all_chart?word=${encodeURIComponent(keyword.trim())}`}
              className="btn-ghost"
            >
              {ct(lang, 'search.modal.charts')} →
            </Link>
          )}
        </div>

        <form className="search-row is-foldable" onSubmit={handleSubmit}>
          <div className="floating-search has-mobile-inline-actions">
            <button
              type="submit"
              className="search-inline-submit"
              aria-label={t('search.submit')}
              disabled={loading}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ color: 'var(--ink-400)', flex: 'none' }} aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
              </svg>
            </button>
            <input
              type="search"
              enterKeyHint="search"
              aria-label={t('search.title')}
              value={keyword}
              placeholder={t('search.keyword.placeholder')}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <span className="search-mobile-inline-actions">
              {keyword.length > 0 && (
                <button
                  type="button"
                  className="dock-clear-icon-btn"
                  aria-label={ct(lang, 'common.clearSearch')}
                  title={ct(lang, 'common.clearSearch')}
                  onClick={handleClearKeyword}
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" />
                  </svg>
                </button>
              )}
              <button
                type="submit"
                className="search-inline-go-btn"
                aria-label={t('search.submit')}
                disabled={loading}
              >
                {loading ? (
                  <span className="loading-spinner" aria-hidden="true" />
                ) : (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3.25 8h9.5M8.75 3.75 13 8l-4.25 4.25" />
                  </svg>
                )}
              </button>
            </span>
          </div>
          <button type="submit" className="btn-ink chart-search-submit" disabled={loading}>
            {loading && <span className="loading-spinner" aria-hidden="true" />}
            {loading ? t('search.loading') : t('search.submit')}
          </button>
        </form>

        <SubtabsBar activeKey={searchType}>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={searchType === 'wiki'}
            onClick={() => switchType('wiki')}
          >
            {t('search.type.wiki')}
          </button>
          <button
            type="button"
            role="tab"
            className="subtab"
            aria-selected={searchType === 'player'}
            onClick={() => switchType('player')}
          >
            {t('search.type.player')}
          </button>
        </SubtabsBar>
      </section>

      <section className="section-block">
        {error && <div className="clarity-notice is-error">{error}</div>}

        {loading ? (
          <div className="topic-stack">
            {[1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="topic-card" aria-hidden="true">
                <div className="skel-block" style={{ inlineSize: '52%', blockSize: 16 }} />
                <div className="skel-block" style={{ inlineSize: 72, blockSize: 20 }} />
              </div>
            ))}
          </div>
        ) : !hasSearched ? (
          <div className="empty-state">
            <p>{t('search.results.ready')}</p>
          </div>
        ) : needLogin ? (
          <div className="empty-state">
            <p>{t('common.loginRequired')}</p>
            <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
              {t('topbar.signIn')}
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="empty-state">
            <p>{t('search.results.none')}</p>
          </div>
        ) : (
          <div className="topic-stack stagger-list">
            {results.map((item) =>
              item.kind === 'wiki' ? (
                <Link
                  key={`wiki-${item.pid}`}
                  href={`/wiki/${item.pid}`}
                  className="topic-card stagger-item"
                >
                  <strong className="search-topic-title" style={{ fontSize: 15, color: 'var(--ink-900)' }}>
                    {item.title}
                  </strong>
                  <span className="pill-tag mono">Wiki #{item.pid}</span>
                </Link>
              ) : (
                <Link
                  key={`player-${item.uid}`}
                  href={`/player/${item.uid}`}
                  className="topic-card stagger-item"
                >
                  <div className="table-player-cell">
                    <AvatarImage
                      src={avatarUidUrl(item.uid)}
                      seed={item.uid}
                      ringUid={item.uid}
                      showRing
                      alt={item.username}
                      className="avatar-img avatar-sm"
                      width={28}
                      height={28}
                    />
                    <strong className="search-topic-title" style={{ fontSize: 15, color: 'var(--ink-900)' }}>
                      {item.username}
                    </strong>
                  </div>
                  <span className="pill-tag mono">UID #{item.uid}</span>
                </Link>
              )
            )}
          </div>
        )}

        {hasMore && !loading && (
          <LoadMoreButton
            label={t('search.loadMore')}
            loadingLabel={t('search.loading')}
            loading={loadingMore}
            onClick={() => loadResults(activeType, activeKeyword, false, next)}
          />
        )}
      </section>
    </>
  )
}

export default SearchPage
