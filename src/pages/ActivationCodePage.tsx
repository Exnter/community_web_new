import { useState, type FormEvent } from 'react'
import { getSession, submitActivationCode } from '../network/api'
import { useI18n } from '../i18n'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

export function ActivationCodePage() {
  const { t } = useI18n()
  const { openAuth } = useAuth()
  const { toast } = useToast()

  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null)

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

    const session = getSession()
    if (!session || session.uid === 1) {
      toast(t('code.error.login'), 'warning')
      setFeedback({ text: t('code.error.login'), tone: 'err' })
      openAuth('signin')
      return
    }

    setLoading(true)
    try {
      const resp = await submitActivationCode({ code: value })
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
      </section>

      <section className="section-block" style={{ maxInlineSize: 560 }}>
        <form className="surface-sheet form-stack" onSubmit={handleSubmit}>
          <label className="form-field">
            <span className="form-label">{t('code.field.label')}</span>
            <input
              className="clarity-field-control mono"
              type="text"
              value={code}
              placeholder={t('code.field.placeholder')}
              disabled={loading}
              onChange={(e) => {
                setFeedback(null)
                setCode(e.target.value)
              }}
              autoFocus
            />
          </label>

          {feedback && (
            <p className={feedback.tone === 'ok' ? 'dlg-ok' : 'dlg-err'}>
              {feedback.text}
            </p>
          )}

          <div className="player-edit-footer" style={{ marginBlockStart: 0 }}>
            <span className="form-hint">{t('code.hint')}</span>
            <button type="submit" className="btn-ink" disabled={loading}>
              {loading && <span className="loading-spinner" aria-hidden="true" />}
              {loading ? t('code.action.loading') : t('code.action.submit')}
            </button>
          </div>
        </form>
      </section>
    </>
  )
}

export default ActivationCodePage
