import { useEffect, useState, type FormEvent } from 'react'
import { createWikiPage, getSession } from '../../network/api'
import { useI18n } from '../../i18n'
import { useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { isEditor } from '../../utils/auth'

const readInitialTitle = (search: string) =>
  (new URLSearchParams(search).get('title') ?? '').trim()

export function WikiCreatePage() {
  const { t } = useI18n()
  const { location, navigate } = useRouter()
  const { openAuth } = useAuth()
  const { toast } = useToast()

  const [title, setTitle] = useState(() => readInitialTitle(location.search))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [helper, setHelper] = useState('')

  useEffect(() => {
    document.title = `${t('wiki.create.title')} · Malody V`
  }, [t])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setError('')
    setHelper('')

    const trimmed = title.trim()
    if (!trimmed) {
      setError(t('wiki.create.missingTitle'))
      return
    }

    const session = getSession()
    if (!session || session.uid === 1) {
      setError(t('wiki.create.auth'))
      openAuth('signin', () => setError(''))
      return
    }

    if (!isEditor(session.groups)) {
      setError(t('wiki.create.permission'))
      return
    }

    setSubmitting(true)
    try {
      const resp = await createWikiPage({
        uid: session.uid,
        title: trimmed,
        type: 1,
      })

      if (resp.code === -4) {
        setError(t('wiki.create.banned'))
        return
      }
      if (resp.code === -2) {
        setError(t('wiki.create.missingTitle'))
        return
      }
      if (resp.code !== 0) {
        setError(t('wiki.create.error'))
        return
      }

      if (resp.exist) {
        setHelper(t('wiki.create.exists'))
        toast(t('wiki.create.exists'))
        navigate(`/wiki/${resp.exist}`)
        return
      }
      if (resp.id) {
        toast(trimmed, 'success')
        navigate(`/wiki/${resp.id}`)
        return
      }
      setError(t('wiki.create.error'))
    } catch (err) {
      console.error(err)
      setError(t('wiki.create.error'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink fallback="/wiki/2147" fallbackLabel="Wiki" />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('wiki.create.title')}</h1>
            <p className="page-head-sub">{t('wiki.create.subtitle')}</p>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ maxInlineSize: 640 }}>
        <form className="surface-sheet form-stack" onSubmit={handleSubmit}>
          <label className="form-field">
            <span className="form-label">{t('wiki.create.field.title')}</span>
            <input
              className="clarity-field-control"
              type="text"
              value={title}
              placeholder={t('wiki.create.placeholder')}
              disabled={submitting}
              onChange={(e) => {
                setError('')
                setTitle(e.target.value)
              }}
              autoFocus
            />
          </label>

          {error && <p className="dlg-err">{error}</p>}
          {!error && helper && <p className="dlg-ok">{helper}</p>}

          <div className="form-actions">
            <button type="submit" className="btn-ink" disabled={submitting}>
              {submitting && <span className="loading-spinner" aria-hidden="true" />}
              {submitting ? t('wiki.create.submitting') : t('wiki.create.submit')}
            </button>
          </div>
        </form>
      </section>
    </>
  )
}

export default WikiCreatePage
