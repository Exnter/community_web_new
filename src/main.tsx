import './styles/fonts'
import './styles/clarity.css'
import './styles/pages.css'
import './styles/v3-clarity.css'
import './styles/v3-bridge.css'
import './styles/mobile.css'
import './styles/feedback.css'

import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { SessionProvider } from './components/SessionProvider'
import GlobalLoading from './components/GlobalLoading'
import OverlayScrollbar from './components/OverlayScrollbar'
import { ScrollToTop } from './context/RouterContext'
import { installWindowUrls } from './lib/urls'

installWindowUrls()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <ScrollToTop />
          <SessionProvider>
            <App />
            <OverlayScrollbar />
            <GlobalLoading />
          </SessionProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </React.StrictMode>,
  )
}
