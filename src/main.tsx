import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/fonts'
import './styles/clarity.css'
import './styles/pages.css'
import { ThemeProvider } from './context/ThemeContext'
import { I18nProvider } from './i18n'
import { RouterProvider } from './context/RouterContext'
import { ToastProvider } from './context/ToastContext'
import { DialogProvider } from './context/DialogContext'
import { AuthProvider } from './context/AuthContext'
import ErrorBoundary from './components/ErrorBoundary'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <I18nProvider>
          <RouterProvider>
            <ToastProvider>
              <DialogProvider>
                <AuthProvider>
                  <App />
                </AuthProvider>
              </DialogProvider>
            </ToastProvider>
          </RouterProvider>
        </I18nProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
)
