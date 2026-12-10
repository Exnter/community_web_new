import { lazy, Suspense } from 'react'
import { useRouter } from './context/RouterContext'
import { useI18n } from './i18n'
import PageShell from './components/PageShell'
import OverlayScrollbar from './components/OverlayScrollbar'
import HomePage from './pages/HomePage'

const PlayerRankPage = lazy(() => import('./pages/PlayerRankPage'))
const ChartListPage = lazy(() => import('./pages/ChartListPage'))
const EventListPage = lazy(() => import('./pages/EventListPage'))
const EventDetailPage = lazy(() => import('./pages/EventDetailPage'))
const EventEditPage = lazy(() => import('./pages/EventEditPage'))
const SkinListPage = lazy(() => import('./pages/SkinListPage'))
const SkinDetailPage = lazy(() => import('./pages/SkinDetailPage'))
const WikiPage = lazy(() => import('./pages/WikiPage'))
const WikiCreatePage = lazy(() => import('./pages/WikiCreatePage'))
const SongPage = lazy(() => import('./pages/SongPage'))
const SongEditPage = lazy(() => import('./pages/SongEditPage'))
const ChartPage = lazy(() => import('./pages/ChartPage'))
const ChartEditPage = lazy(() => import('./pages/ChartEditPage'))
const PlayerPage = lazy(() => import('./pages/PlayerPage'))
const PlayerEditPage = lazy(() => import('./pages/PlayerEditPage'))
const ActivationCodePage = lazy(() => import('./pages/ActivationCodePage'))
const SearchPage = lazy(() => import('./pages/SearchPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const EmiriaPage = lazy(() => import('./pages/EmiriaPage'))

const isPlayerRankPath = (path: string) =>
  path.startsWith('/page/all/player') ||
  path === '/all_player' ||
  path === '/page/all/player/'

const isChartListPath = (path: string) =>
  path.startsWith('/page/all/chart') || path.startsWith('/all_chart')

const isEventPath = (path: string) => path.startsWith('/score/event')
const isEventEditPath = (path: string) => path.startsWith('/score/event/edit')

const hasEventId = (search: string) => {
  const params = new URLSearchParams(search)
  const eid = params.get('eid') ?? params.get('id')
  return eid !== null && eid !== ''
}

const isSkinDetailPath = (path: string) =>
  path.startsWith('/store/skin/detail') || path.startsWith('/skin/')

const isSkinListPath = (path: string) =>
  path.startsWith('/store/skin') && !path.startsWith('/store/skin/detail')

const isWikiCreatePath = (path: string) =>
  path === '/wiki/create' || path === '/wiki/create/'

const isWikiPath = (path: string) => path.startsWith('/wiki/')

const isSongEditPath = (path: string) =>
  path.startsWith('/song/') && path.includes('/edit')

const isSongPath = (path: string) => path.startsWith('/song/')

const isChartEditPath = (path: string) =>
  path.startsWith('/chart/') && path.includes('/edit')

const isChartPath = (path: string) => path.startsWith('/chart/')

const isPlayerPath = (path: string) =>
  path.startsWith('/player/') || path.startsWith('/accounts/user/')

const isPlayerEditPath = (path: string) =>
  path.startsWith('/accounts/config/profile') ||
  path.startsWith('/account/config/profile')

const isActivationCodePath = (path: string) =>
  path === '/code' || path === '/code/'

const isSearchPath = (path: string) => path.startsWith('/search')

const isHistoryPath = (path: string) =>
  path === '/history' || path === '/history/'

const isEmiriaPath = (path: string) =>
  path === '/emiria' || path === '/emiria/'

function resolvePage(path: string, search: string) {
  if (isEmiriaPath(path)) return <EmiriaPage />
  if (isPlayerEditPath(path)) return <PlayerEditPage />
  if (isActivationCodePath(path)) return <ActivationCodePage />
  if (isSearchPath(path)) return <SearchPage />
  if (isHistoryPath(path)) return <HistoryPage />
  if (isPlayerPath(path)) return <PlayerPage />
  if (isSongEditPath(path)) return <SongEditPage />
  if (isChartEditPath(path)) return <ChartEditPage />
  if (isChartPath(path)) return <ChartPage />
  if (isSongPath(path)) return <SongPage />
  if (isWikiCreatePath(path)) return <WikiCreatePage />
  if (isWikiPath(path)) return <WikiPage />
  if (isSkinDetailPath(path)) return <SkinDetailPage />
  if (isSkinListPath(path)) return <SkinListPage />
  if (isEventEditPath(path)) return <EventEditPage />
  if (isEventPath(path)) {
    return hasEventId(search) ? <EventDetailPage /> : <EventListPage />
  }
  if (isChartListPath(path)) return <ChartListPage />
  if (isPlayerRankPath(path)) return <PlayerRankPage />
  return <HomePage />
}

function PageFallback() {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', justifyContent: 'center', paddingBlock: 72 }}>
      <span className="loading-spinner is-lg" role="status" aria-label={t('charts.loading')} />
    </div>
  )
}

export function App() {
  const { location } = useRouter()
  return (
    <>
      <PageShell>
        <Suspense fallback={<PageFallback />}>
          {resolvePage(location.pathname, location.search)}
        </Suspense>
      </PageShell>
      <OverlayScrollbar />
    </>
  )
}

export default App
