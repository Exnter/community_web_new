import { useEffect, useState, type FormEvent } from 'react'
import { getSession, submitActivationCode, BizError, CODE_NOT_LOGIN } from '../../network/api'
import { useI18n } from '../../i18n'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'

export function ActivationCodePage() {
  const { t } = useI18n()
  const { openAuth } = useAuth()
  const { toast } = useToast()

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null)

  useEffect(() => {
    document.title = `${t('code.title')} · Malody V`
  }, [t])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return
    setFeedback(null)

    const value = code.trim()
    if (!value) {
      toast(t('code.error.empty'), 'warning')
      setFeedback({ text: t('code.error.empty'), tone: 'err' })
      return
    }

    const showLoginRequired = () => {
      const msg = t('code.error.login')
      toast(msg, 'warning')
      setFeedback({ text: msg, tone: 'err' })
      openAuth('signin')
    }

    const session = getSession()
    if (!session || session.uid === 1) {
      showLoginRequired()
      return
    }

    setLoading(true)
    try {
      const resp = await submitActivationCode({ code: value })
      if (resp.code === CODE_NOT_LOGIN) {
        showLoginRequired()
        return
      }
      if (resp.code === -1) {
        const msg = t('code.error.notFound')
        toast(msg, 'error')
        setFeedback({ text: msg, tone: 'err' })
        return
      }
      if (resp.code === -2) {
        const msg = t('code.error.used')
        toast(msg, 'error')
        setFeedback({ text: msg, tone: 'err' })
        return
      }
      if (typeof resp.code === 'number' && resp.code > 0) {
        let msg = t('code.success.default')
        if (resp.code === 1) msg = t('code.success.adfree')
        else if (resp.code === 3 || resp.code === 4 || resp.code === 5) msg = t('code.success.marlo')
        else if (resp.code === 6) msg = t('code.success.rename')
        setCode('')
        toast(msg, 'success')
        setFeedback({ text: msg, tone: 'ok' })
        return
      }
      const msg = t('code.error.failed')
      toast(msg, 'error')
      setFeedback({ text: msg, tone: 'err' })
    } catch (err) {
      console.error(err)
      // handleBizCode 对 -1000 统一抛 BizError；这里必须识别它，否则会被当成网络错误。
      if (err instanceof BizError && err.code === CODE_NOT_LOGIN) {
        showLoginRequired()
        return
      }
      const msg = t('code.error.network')
      toast(msg, 'error')
      setFeedback({ text: msg, tone: 'err' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{t('code.title')}</h1>
            <p className="page-head-sub">{t('code.desc')}</p>
          </div>
        </div>

        <form className="search-row is-redeem" onSubmit={handleSubmit} style={{ maxInlineSize: 520 }}>
          <label className="floating-search">
            <input
              type="text"
              className="mono"
              value={code}
              placeholder={t('code.field.placeholder')}
              aria-label={t('code.field.label')}
              disabled={loading}
              onChange={(e) => {
                setFeedback(null)
                setCode(e.target.value)
              }}
            />
          </label>
          <button type="submit" className="btn-ink" disabled={loading}>
            {loading && <span className="loading-spinner" aria-hidden="true" />}
            {loading ? t('code.action.loading') : t('code.action.submit')}
          </button>
        </form>

        <p className="redeem-whisper">{t('code.hint')}</p>
      </section>

      {feedback && (
        <div
          className={`clarity-notice ${feedback.tone === 'ok' ? 'is-success' : 'is-error'}`}
          role={feedback.tone === 'ok' ? 'status' : 'alert'}
          style={{ maxInlineSize: 520 }}
        >
          {feedback.text}
        </div>
      )}
    </>
  )
}

export default ActivationCodePage
