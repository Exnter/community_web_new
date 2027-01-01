import { Suspense, lazy, type ComponentType } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { PageShell } from './components/PageShell'
import { PageLoadingFallback } from './components/Skeletons'
import { I18nProvider } from './i18n'
import { ThemeProvider } from './context/ThemeContext'
import { ToastProvider } from './context/ToastContext'
import { DialogProvider } from './context/DialogContext'
import { AuthProvider } from './context/AuthContext'
import { RouterProvider } from './context/RouterContext'
import { Logout, PageRedirect } from './routes/internal'
import { abandonedRoutes, errorRoutes } from './routes/fallback'

// Clarity Primary Community Pages (lazy-loaded chunks)
const ClarityHomePage = lazy(() => import('./pages/clarity/HomePage'))
const ClarityChartListPage = lazy(() => import('./pages/clarity/ChartListPage'))
const ClarityChartPage = lazy(() => import('./pages/clarity/ChartPage'))
const ClarityChartEditPage = lazy(() => import('./pages/clarity/ChartEditPage'))
const ClaritySongPage = lazy(() => import('./pages/clarity/SongPage'))
const ClaritySongEditPage = lazy(() => import('./pages/clarity/SongEditPage'))
const ClarityPlayerRankPage = lazy(() => import('./pages/clarity/PlayerRankPage'))
const ClarityPlayerPage = lazy(() => import('./pages/clarity/PlayerPage'))
const ClarityPlayerEditPage = lazy(() => import('./pages/clarity/PlayerEditPage'))
const ClarityAccountSettingsPage = lazy(() => import('./pages/clarity/AccountSettingsPage'))
const ClarityEventListPage = lazy(() => import('./pages/clarity/EventListPage'))
const ClarityEventDetailPage = lazy(() => import('./pages/clarity/EventDetailPage'))
const ClarityEventEditPage = lazy(() => import('./pages/clarity/EventEditPage'))
const ClaritySkinListPage = lazy(() => import('./pages/clarity/SkinListPage'))
const ClaritySkinDetailPage = lazy(() => import('./pages/clarity/SkinDetailPage'))
const ClarityWikiPage = lazy(() => import('./pages/clarity/WikiPage'))
const ClarityWikiCreatePage = lazy(() => import('./pages/clarity/WikiCreatePage'))
const ClaritySearchPage = lazy(() => import('./pages/clarity/SearchPage'))
const ClarityHistoryPage = lazy(() => import('./pages/clarity/HistoryPage'))
const ClarityActivationCodePage = lazy(() => import('./pages/clarity/ActivationCodePage'))
const ClarityEmiriaPage = lazy(() => import('./pages/clarity/EmiriaPage'))

// V3-Exclusive Pages (all rendered inside Clarity Shell via src/components/Layout.tsx)
const V3Intro = lazy(() => import('./pages/home/Intro'))
const V3AuthPage = lazy(() => import('./pages/account/AuthPage'))
const V3Activate = lazy(() => import('./pages/account/Activate'))
const V3FriendList = lazy(() => import('./pages/account/FriendList'))
const V3Limit = lazy(() => import('./pages/account/Limit'))
const V3Invite = lazy(() => import('./pages/account/Invite'))
const V3Publish = lazy(() => import('./pages/account/Publish'))
const V3UploadCover = lazy(() => import('./pages/upload/UploadCover'))
const V3UploadInternal = lazy(() => import('./pages/upload/UploadInternal'))
const V3UploadBanner = lazy(() => import('./pages/upload/UploadBanner'))
const V3UploadAvatar = lazy(() => import('./pages/upload/UploadAvatar'))
const V3ScorePage = lazy(() => import('./pages/score/ScorePage'))
const V3EventRank = lazy(() => import('./pages/score/EventRank'))
const V3StoreAll = lazy(() => import('./pages/store/StoreAll'))
const V3MyItems = lazy(() => import('./pages/store/MyItems'))
const V3SkinEntry = lazy(() => import('./pages/store/SkinEntry'))
const V3SubmitAll = lazy(() => import('./pages/store/SubmitAll'))
const V3Command = lazy(() => import('./pages/admin/Command'))
const V3SkinHash = lazy(() => import('./pages/admin/SkinHash'))
const V3Running = lazy(() => import('./pages/admin/Running'))
const V3WikiEdit = lazy(() => import('./pages/wiki/WikiEdit'))
const V3WikiMeta = lazy(() => import('./pages/wiki/WikiMeta'))
const V3UserpageEdit = lazy(() => import('./pages/wiki/UserpageEdit'))
const V3WikiChange = lazy(() => import('./pages/wiki/WikiChange'))
const V3WikiLatest = lazy(() => import('./pages/wiki/WikiLatest'))
const V3AllDaily = lazy(() => import('./pages/wiki/AllDaily'))
const V3AllPage = lazy(() => import('./pages/wiki/AllPage'))
const V3SpecialList = lazy(() => import('./pages/wiki/SpecialList'))
const V3TmplEdit = lazy(() => import('./pages/wiki/TmplEdit'))
const V3TmplPage = lazy(() => import('./pages/wiki/TmplPage'))
const V3ChartDownload = lazy(() => import('./pages/wiki/ChartDownload'))
const V3Visit = lazy(() => import('./pages/wiki/Visit'))
const V3TalkUser = lazy(() => import('./pages/talk/TalkUser'))
const V3Notify = lazy(() => import('./pages/talk/Notify'))
const V3UserMsg = lazy(() => import('./pages/talk/UserMsg'))
const V3ChartTalk = lazy(() => import('./pages/talk/ChartTalk'))
const V3FeedbackPage = lazy(() => import('./pages/feedback/FeedbackPage'))

function ClarityRoute({ Component }: { Component: ComponentType }) {
  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Component />
    </Suspense>
  )
}

function V3Route({ Component }: { Component: ComponentType }) {
  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Component />
    </Suspense>
  )
}

function ClarityEventRoute() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const raw = params.get('eid') ?? params.get('id')
  const id = raw ? Number(raw) : 0
  return (
    <ClarityRoute
      Component={Number.isSafeInteger(id) && id > 0 ? ClarityEventDetailPage : ClarityEventListPage}
    />
  )
}

function ClarityPageQueryRedirect() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const q = (params.get('query') ?? params.get('keyword') ?? '').trim()
  if (q) {
    return <Navigate to={`/search?type=wiki&keyword=${encodeURIComponent(q)}`} replace />
  }
  return <Navigate to="/page/all" replace />
}

export default function App() {
  return (
    <ThemeProvider>
      <RouterProvider>
        <I18nProvider>
          <ToastProvider>
            <DialogProvider>
              <AuthProvider>
                <PageShell>
                  <Routes>
      {/* Home */}
      <Route path="/" element={<ClarityRoute Component={ClarityHomePage} />} />
      <Route path="/index" element={<ClarityRoute Component={ClarityHomePage} />} />
      <Route path="/intro" element={<V3Route Component={V3Intro} />} />

      {/* Charts & Songs */}
      <Route path="/page/all/chart" element={<ClarityRoute Component={ClarityChartListPage} />} />
      <Route path="/all_chart" element={<ClarityRoute Component={ClarityChartListPage} />} />
      <Route path="/chart/:id" element={<ClarityRoute Component={ClarityChartPage} />} />
      <Route path="/chart/:id/edit" element={<ClarityRoute Component={ClarityChartEditPage} />} />
      <Route path="/chart/edit" element={<ClarityRoute Component={ClarityChartEditPage} />} />
      <Route path="/song/:id" element={<ClarityRoute Component={ClaritySongPage} />} />
      <Route path="/song/:id/edit" element={<ClarityRoute Component={ClaritySongEditPage} />} />
      <Route path="/song/edit" element={<ClarityRoute Component={ClaritySongEditPage} />} />

      {/* Players & Rankings */}
      <Route path="/page/all/player" element={<ClarityRoute Component={ClarityPlayerRankPage} />} />
      <Route path="/all_player" element={<ClarityRoute Component={ClarityPlayerRankPage} />} />
      <Route path="/rank" element={<ClarityRoute Component={ClarityPlayerRankPage} />} />
      <Route path="/accounts/user/:id" element={<ClarityRoute Component={ClarityPlayerPage} />} />
      <Route path="/accounts/user/achieve/:uid" element={<ClarityRoute Component={ClarityPlayerPage} />} />
      <Route path="/player/:uid" element={<ClarityRoute Component={ClarityPlayerPage} />} />
      <Route path="/player" element={<ClarityRoute Component={ClarityPlayerPage} />} />
      <Route path="/accounts/config/profile" element={<ClarityRoute Component={ClarityPlayerEditPage} />} />
      <Route path="/accounts/config/security" element={<ClarityRoute Component={ClarityAccountSettingsPage} />} />
      <Route path="/player/edit" element={<ClarityRoute Component={ClarityPlayerEditPage} />} />

      {/* Events & Score */}
      <Route path="/score/event/edit" element={<ClarityRoute Component={ClarityEventEditPage} />} />
      <Route path="/score/event" element={<ClarityEventRoute />} />
      <Route path="/score/event/:id" element={<ClarityRoute Component={ClarityEventDetailPage} />} />
      <Route path="/score/event_rank/:id" element={<V3Route Component={V3EventRank} />} />
      <Route path="/score/:chartId" element={<V3Route Component={V3ScorePage} />} />

      {/* Skins & Store */}
      <Route path="/store/skin" element={<ClarityRoute Component={ClaritySkinListPage} />} />
      <Route path="/skin" element={<ClarityRoute Component={ClaritySkinListPage} />} />
      <Route path="/store/skin/entry" element={<V3Route Component={V3SkinEntry} />} />
      <Route path="/store/skin/detail/:sid" element={<ClarityRoute Component={ClaritySkinDetailPage} />} />
      <Route path="/skin/:sid" element={<ClarityRoute Component={ClaritySkinDetailPage} />} />
      <Route path="/store/all" element={<V3Route Component={V3StoreAll} />} />
      <Route path="/store/my" element={<V3Route Component={V3MyItems} />} />
      <Route path="/submit/all" element={<V3Route Component={V3SubmitAll} />} />

      {/* Wiki, Search & Community Utilities */}
      <Route path="/wiki/edit" element={<V3Route Component={V3WikiEdit} />} />
      <Route path="/wiki/meta" element={<V3Route Component={V3WikiMeta} />} />
      <Route path="/wiki/create" element={<ClarityRoute Component={ClarityWikiCreatePage} />} />
      <Route path="/wiki/:id" element={<ClarityRoute Component={ClarityWikiPage} />} />
      <Route path="/wiki" element={<ClarityRoute Component={ClarityWikiPage} />} />
      <Route path="/page/create" element={<ClarityRoute Component={ClarityWikiCreatePage} />} />
      <Route path="/page/search" element={<ClarityRoute Component={ClaritySearchPage} />} />
      <Route path="/search" element={<ClarityRoute Component={ClaritySearchPage} />} />
      <Route path="/history" element={<ClarityRoute Component={ClarityHistoryPage} />} />
      <Route path="/history/:mid" element={<ClarityRoute Component={ClarityHistoryPage} />} />
      <Route path="/code" element={<ClarityRoute Component={ClarityActivationCodePage} />} />
      <Route path="/emiria" element={<ClarityRoute Component={ClarityEmiriaPage} />} />

      {/* V3-Exclusive Wiki Routes */}
      <Route path="/visit/:key" element={<V3Route Component={V3Visit} />} />
      <Route path="/page/userpage/edit/:id" element={<V3Route Component={V3UserpageEdit} />} />
      <Route path="/page/change" element={<V3Route Component={V3WikiChange} />} />
      <Route path="/page/latest" element={<V3Route Component={V3WikiLatest} />} />
      <Route path="/page/all/quest" element={<V3Route Component={V3AllDaily} />} />
      <Route path="/page/all/daily" element={<V3Route Component={V3AllDaily} />} />
      <Route path="/daily" element={<V3Route Component={V3AllDaily} />} />
      <Route path="/page/all" element={<V3Route Component={V3AllPage} />} />
      <Route path="/page/special/:name" element={<V3Route Component={V3SpecialList} />} />
      <Route path="/page/tmpl/edit" element={<V3Route Component={V3TmplEdit} />} />
      <Route path="/page/tmpl/:name" element={<V3Route Component={V3TmplPage} />} />
      <Route path="/page/download/:id" element={<V3Route Component={V3ChartDownload} />} />
      <Route path="/page/:pageId" element={<PageRedirect />} />
      <Route path="/page" element={<ClarityPageQueryRedirect />} />

      {/* V3 Account, Auth & Upload Routes */}
      <Route path="/accounts/login" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/register" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/forget" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/change_email" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/password_reset/:reset" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/password_reset/*" element={<V3Route Component={V3AuthPage} />} />
      <Route path="/accounts/activate" element={<V3Route Component={V3Activate} />} />
      <Route path="/accounts/activate/:key" element={<V3Route Component={V3Activate} />} />
      <Route path="/accounts/confirm_email" element={<V3Route Component={V3Activate} />} />
      <Route path="/accounts/confirm_email/:key" element={<V3Route Component={V3Activate} />} />
      <Route path="/accounts/logout" element={<Logout />} />
      <Route path="/accounts/friend" element={<V3Route Component={V3FriendList} />} />
      <Route path="/accounts/limit" element={<V3Route Component={V3Limit} />} />
      <Route path="/accounts/invite" element={<V3Route Component={V3Invite} />} />
      <Route path="/accounts/publish" element={<V3Route Component={V3Publish} />} />
      <Route path="/upload/cover" element={<V3Route Component={V3UploadCover} />} />
      <Route path="/upload/internal" element={<V3Route Component={V3UploadInternal} />} />
      <Route path="/upload/banner" element={<V3Route Component={V3UploadBanner} />} />
      <Route path="/upload/avatar" element={<V3Route Component={V3UploadAvatar} />} />

      {/* V3 Talk & Messaging */}
      <Route path="/talk/user" element={<V3Route Component={V3TalkUser} />} />
      <Route path="/talk/user/notify" element={<V3Route Component={V3Notify} />} />
      <Route path="/talk/user/:host/:guest" element={<V3Route Component={V3UserMsg} />} />
      <Route path="/talk/chart" element={<V3Route Component={V3ChartTalk} />} />
      <Route path="/feedback" element={<V3Route Component={V3FeedbackPage} />} />

      {/* V3 Admin */}
      <Route path="/emiri/command" element={<V3Route Component={V3Command} />} />
      <Route path="/emiri/skinhash" element={<V3Route Component={V3SkinHash} />} />
      <Route path="/emiri/running" element={<V3Route Component={V3Running} />} />

      {/* Errors & Legacy Abandoned Routes */}
      {errorRoutes.map(({ path, component: Component }) => (
        <Route key={path} path={path} element={<Component />} />
      ))}
      {abandonedRoutes.map(({ path, component: Component }) => (
        <Route key={path} path={path} element={<Component />} />
      ))}
      <Route path="*" element={<Navigate to="/404" replace />} />
                  </Routes>
                </PageShell>
              </AuthProvider>
            </DialogProvider>
          </ToastProvider>
        </I18nProvider>
      </RouterProvider>
    </ThemeProvider>
  )
}
