import { useMemo, useState, type FormEvent } from 'react'
import {
  BizError,
  grantPlayerLabels,
  grantPlayerRings,
  revokePlayerLabels,
  revokePlayerRings,
} from '../../network/api'
import { useI18n } from '../../i18n'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { isOrgMember } from '../../utils/auth'
import { ct } from '../../utils/clarityText'

type GrantType = 'label' | 'ring'

const GRANT_BOUNDS: Record<GrantType, { itemMin: number; itemMax: number; placeholder: string }> = {
  label: { itemMin: 1000, itemMax: 3000, placeholder: '1000' },
  ring: { itemMin: 0, itemMax: 1000, placeholder: '0' },
}

export function EmiriaPage() {
  const { lang } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const canManage = useMemo(() => isLoggedIn && isOrgMember(groups), [isLoggedIn, groups])
  const [serverDenied, setServerDenied] = useState(false)
  const [grantType, setGrantType] = useState<GrantType>('label')
  const [uids, setUids] = useState('')
  const [item, setItem] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const bounds = GRANT_BOUNDS[grantType]
  const titleText = ct(lang, `emiria.${grantType}.title`)
  const itemLabelText = ct(lang, `emiria.${grantType}.itemLabel`)
  const submitLabelText = ct(lang, `emiria.${grantType}.submit`)
  const itemNameText = ct(lang, `emiria.${grantType}.name`)
  const showNotFound = !canManage || serverDenied

  if (showNotFound) {
    return (
      <section className="v3-notfound-hero" aria-label="404">
        <h1 className="v3-notfound-code">404</h1>
      </section>
    )
  }

  const executeAction = async (action: 'grant' | 'revoke') => {
    if (submitting) return
    setMessage('')
    setError('')

    const cleanUids = uids.trim()
    const cleanItem = item.trim()
    const itemId = Number(cleanItem)

    if (
      !cleanUids ||
      cleanItem === '' ||
      !Number.isFinite(itemId) ||
      itemId < bounds.itemMin ||
      itemId > bounds.itemMax
    ) {
      setError(ct(lang, 'emiria.errParam'))
      return
    }

    setSubmitting(true)
    try {
      const payload = { uids: cleanUids, item: itemId }
      const resp =
        grantType === 'label'
          ? action === 'grant'
            ? await grantPlayerLabels(payload)
            : await revokePlayerLabels(payload)
          : action === 'grant'
            ? await grantPlayerRings(payload)
            : await revokePlayerRings(payload)

      if (resp.code === -404) {
        setServerDenied(true)
        return
      }
      if (resp.code === -2) {
        setError(ct(lang, 'emiria.errUid'))
        return
      }
      if (resp.code !== 0) {
        setError(ct(lang, 'emiria.errParam'))
        return
      }
      const base = ct(lang, action === 'grant' ? 'emiria.okGrant' : 'emiria.okRevoke').replace(
        '{{name}}',
        itemNameText
      )
      const countText = resp.count
        ? ct(lang, 'emiria.okCount').replace('{{count}}', String(resp.count))
        : ''
      const msg = `${base}${countText}`
      setMessage(msg)
      toast(msg, 'success')
    } catch (err) {
      console.error(err)
      if (err instanceof BizError) {
        if (err.code === -404) {
          setServerDenied(true)
        } else if (err.code === -2) {
          setError(ct(lang, 'emiria.errUid'))
        } else {
          setError(ct(lang, 'emiria.errParam'))
        }
      } else if (err instanceof Error && err.message.includes('404')) {
        setServerDenied(true)
      } else {
        setError(ct(lang, 'emiria.errNetwork'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleGrant = (e: FormEvent) => {
    e.preventDefault()
    executeAction('grant')
  }

  const handleRevoke = async () => {
    const ok = await confirm({
      title: ct(lang, 'emiria.revokeTitle'),
      message: ct(lang, 'emiria.revokeMsg'),
      confirmLabel: ct(lang, 'emiria.revokeConfirm'),
      cancelLabel: ct(lang, 'common.cancel'),
      danger: true,
    })
    if (!ok) return
    executeAction('revoke')
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{titleText}</h1>
            <p className="page-head-sub">
              {ct(lang, 'emiria.range')
                .replace('{{min}}', String(bounds.itemMin))
                .replace('{{max}}', String(bounds.itemMax))}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="chip"
              aria-pressed={grantType === 'label'}
              onClick={() => {
                setGrantType('label')
                setItem('')
                setMessage('')
                setError('')
              }}
            >
              {ct(lang, 'emiria.label.title')}
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={grantType === 'ring'}
              onClick={() => {
                setGrantType('ring')
                setItem('')
                setMessage('')
                setError('')
              }}
            >
              {ct(lang, 'emiria.ring.title')}
            </button>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ maxInlineSize: 640 }}>
        <form className="surface-sheet form-stack" onSubmit={handleGrant}>
          <label className="form-field">
            <span className="form-label">{ct(lang, 'emiria.uidsLabel')}</span>
            <textarea
              className="clarity-textarea mono"
              value={uids}
              placeholder={ct(lang, 'emiria.uidsPlaceholder')}
              disabled={submitting}
              onChange={(e) => setUids(e.target.value)}
              rows={4}
            />
          </label>

          <label className="form-field">
            <span className="form-label">{itemLabelText}</span>
            <input
              className="clarity-field-control mono"
              type="number"
              min={bounds.itemMin}
              max={bounds.itemMax}
              placeholder={bounds.placeholder}
              value={item}
              disabled={submitting}
              onChange={(e) => setItem(e.target.value)}
            />
          </label>

          {error && <p className="dlg-err">{error}</p>}
          {message && <p className="dlg-ok">{message}</p>}

          <div className="form-actions">
            <button
              type="button"
              className="btn-danger-soft btn-md"
              disabled={submitting}
              onClick={handleRevoke}
            >
              {ct(lang, 'emiria.revoke')}
            </button>
            <button type="submit" className="btn-ink" disabled={submitting}>
              {submitting && <span className="loading-spinner" aria-hidden="true" />}
              {submitLabelText}
            </button>
          </div>
        </form>
      </section>
    </>
  )
}

export default EmiriaPage
