import { Component, type ErrorInfo, type ReactNode } from 'react'

type ErrorBoundaryProps = {
  children: ReactNode
}

type ErrorBoundaryState = {
  hasError: boolean
}

const getFallbackCopy = () => {
  const rawLang =
    (typeof document !== 'undefined' && document.documentElement.lang) ||
    (typeof navigator !== 'undefined' && navigator.language) ||
    'zh-hans'
  const lower = rawLang.toLowerCase()
  if (lower.startsWith('ja')) {
    return {
      title: 'ページの表示中に問題が発生しました',
      desc: '一時的なネットワーク不具合またはアプリの更新が原因の可能性があります。ページを再読み込みしてお試しください。',
      reload: '再読み込み',
      home: 'ホームへ戻る',
    }
  }
  if (lower.startsWith('en')) {
    return {
      title: 'Something went wrong',
      desc: 'An unexpected error prevented this page from rendering. Reload the page or return to the homepage.',
      reload: 'Reload Page',
      home: 'Back to Home',
    }
  }
  if (lower.includes('hant') || lower.includes('tw') || lower.includes('hk') || lower === 'tc') {
    return {
      title: '頁面渲染遇到異常',
      desc: '可能是網路波動或版本更新導致資源載入中斷，請重新整理頁面或返回首頁重試',
      reload: '重新整理頁面',
      home: '返回首頁',
    }
  }
  return {
    title: '页面渲染遇到异常',
    desc: '可能是网络波动或版本更新导致资源加载中断，请刷新页面或返回首页重试',
    reload: '刷新页面',
    home: '返回首页',
  }
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Clarity ErrorBoundary]', error, info.componentStack)
  }

  handleReload = () => {
    window.location.reload()
  }

  handleGoHome = () => {
    window.location.assign('/')
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    const copy = getFallbackCopy()

    return (
      <main
        style={{
          minBlockSize: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: 'var(--canvas, #F5F6F8)',
          color: 'var(--ink-900, #16181D)',
        }}
      >
        <section
          className="surface-sheet"
          role="alert"
          style={{
            maxInlineSize: 460,
            inlineSize: '100%',
            padding: 32,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <h1
            style={{
              fontFamily: 'var(--font-display, inherit)',
              fontSize: 22,
              fontWeight: 700,
              margin: 0,
            }}
          >
            {copy.title}
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 14,
              lineHeight: 1.65,
              color: 'var(--ink-500, #5E6470)',
            }}
          >
            {copy.desc}
          </p>
          <div style={{ display: 'flex', gap: 10, marginBlockStart: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="btn-ink btn-sm" onClick={this.handleReload}>
              {copy.reload}
            </button>
            <button type="button" className="btn-white btn-sm" onClick={this.handleGoHome}>
              {copy.home}
            </button>
          </div>
        </section>
      </main>
    )
  }
}

export default ErrorBoundary
