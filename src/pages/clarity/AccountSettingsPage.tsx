import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  fetchPlayerInfo,
  getSession,
  type RespPlayerInfoData,
} from '../../network/api'
import { requestEmailChange, requestPasswordReset } from '../../network/pageAccount'
import { useI18n } from '../../i18n'
import BackLink from '../../components/BackLink'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { avatarUrl } from '../../utils/formatters'
import { ct } from '../../utils/clarityText'
import { AUTH_EMAIL_RE } from '../../utils/passwordReset'
import { seedPlayerRing } from '../../hooks/usePlayerBanners'
import AvatarImage from '../../components/AvatarImage'

const isOkResponse = (res: unknown): boolean =>
  typeof res === 'object' &&
  res !== null &&
  'code' in res &&
  Number((res as Record<string, unknown>).code) === 0

export function AccountSettingsPage() {
  const { lang, t } = useI18n()
  const {
    isLoggedIn,
    uid: sessionUid,
    userName: authUserName,
    openAuth,
  } = useAuth()
  const { toast } = useToast()

  const [info, setInfo] = useState<RespPlayerInfoData | undefined>()
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  // Password Change (verified email reset flow via /account/password/forget/wt)
  const [pswEmail, setPswEmail] = useState('')
  const [pswEmailDirty, setPswEmailDirty] = useState(false)
  const [pswSending, setPswSending] = useState(false)
  const [pswError, setPswError] = useState('')
  const [pswSuccess, setPswSuccess] = useState('')

  // Email Change (/account/email/change -> /accounts/confirm_email/:key)
  const [newEmail, setNewEmail] = useState('')
  const [newEmailDirty, setNewEmailDirty] = useState(false)
  const [emailSending, setEmailSending] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [emailSuccess, setEmailSuccess] = useState('')

  const pswEmailInputRef = useRef<HTMLInputElement>(null)
  const newEmailInputRef = useRef<HTMLInputElement>(null)
  const mountedRef = useRef(true)
  const accountEpochRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      accountEpochRef.current += 1
    }
  }, [])

  useEffect(() => {
    document.title = `${ct(lang, 'accountSettings.title')} · Malody V`
  }, [lang])

  useEffect(() => {
    accountEpochRef.current += 1
    setPswSending(false)
    setEmailSending(false)
    setPswEmailDirty(false)
    setNewEmailDirty(false)
    setNewEmail('')
    setPswError('')
    setPswSuccess('')
    setEmailError('')
    setEmailSuccess('')

    if (!isLoggedIn) {
      setLoading(false)
      setInfo(undefined)
      setPswEmail('')
      setNeedsSignIn(true)
      setLoadError(ct(lang, 'accountSettings.login'))
      return
    }

    const session = getSession()
    if (!session || session.uid === 1) {
      setLoading(false)
      setInfo(undefined)
      setPswEmail('')
      setNeedsSignIn(true)
      setLoadError(ct(lang, 'accountSettings.login'))
      return
    }

    let cancelled = false
    setLoading(true)
    setNeedsSignIn(false)
    setLoadError('')
    setPswEmail('')

    fetchPlayerInfo({ uid: session.uid })
      .then((resp) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLoadError(t('player.edit.error.load'))
          return
        }
        const data = resp.data ?? (resp as unknown as RespPlayerInfoData)
        setInfo({ ...data, uid: data.uid ?? session.uid })
        seedPlayerRing(data.uid ?? session.uid, data.ring)
        setPswEmail(typeof data.email === 'string' ? data.email : '')
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setLoadError(t('player.edit.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isLoggedIn, sessionUid, reloadTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const validatePasswordEmail = (raw: string): string => {
    const cleaned = raw.trim()
    if (!AUTH_EMAIL_RE.test(cleaned)) {
      return ct(lang, 'player.edit.security.emailInvalid')
    }
    return ''
  }

  const handlePasswordResetSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pswSending) return
    setPswError('')
    setPswSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setPswError(ct(lang, 'accountSettings.login'))
      openAuth('signin')
      return
    }

    const errMsg = validatePasswordEmail(pswEmail)
    if (errMsg) {
      setPswError(errMsg)
      pswEmailInputRef.current?.focus()
      return
    }

    const epoch = accountEpochRef.current
    setPswSending(true)
    try {
      const res = await requestPasswordReset(pswEmail.trim())
      if (!mountedRef.current || epoch !== accountEpochRef.current) return
      if (!isOkResponse(res)) {
        const code = typeof res === 'object' && res !== null && res.code !== undefined ? Number(res.code) : -999
        const serverMsg = typeof res === 'object' && res !== null ? String(res.message ?? '').trim() : ''
        const msg =
          code === -1
            ? t('Email address does not exist!')
            : serverMsg || t('Operation failed')
        setPswError(msg)
        toast(msg, 'error')
        return
      }
      const okMsg = ct(lang, 'player.edit.security.passwordSent')
      setPswSuccess(okMsg)
      toast(okMsg, 'success')
    } catch {
      if (!mountedRef.current || epoch !== accountEpochRef.current) return
      const msg = t('Operation failed')
      setPswError(msg)
      toast(msg, 'error')
    } finally {
      if (mountedRef.current && epoch === accountEpochRef.current) {
        setPswSending(false)
      }
    }
  }

  const validateNewEmail = (raw: string): string => {
    const cleaned = raw.trim()
    if (!AUTH_EMAIL_RE.test(cleaned)) {
      return ct(lang, 'player.edit.security.emailInvalid')
    }
    if (info?.email && cleaned.toLowerCase() === info.email.trim().toLowerCase()) {
      return ct(lang, 'player.edit.security.emailSame')
    }
    return ''
  }

  const handleEmailChangeSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (emailSending) return
    setEmailError('')
    setEmailSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setEmailError(ct(lang, 'accountSettings.login'))
      openAuth('signin')
      return
    }

    const errMsg = validateNewEmail(newEmail)
    if (errMsg) {
      setEmailError(errMsg)
      newEmailInputRef.current?.focus()
      return
    }

    const epoch = accountEpochRef.current
    setEmailSending(true)
    try {
      const res = await requestEmailChange(newEmail.trim())
      if (!mountedRef.current || epoch !== accountEpochRef.current) return
      if (!isOkResponse(res)) {
        const code = typeof res === 'object' && res !== null && res.code !== undefined ? Number(res.code) : -999
        const serverMsg = typeof res === 'object' && res !== null ? String(res.message ?? '').trim() : ''
        const msg =
          code === -1
            ? t('Invalid email')
            : serverMsg || t('Operation failed')
        setEmailError(msg)
        toast(msg, 'error')
        return
      }
      const okMsg = ct(lang, 'player.edit.security.emailSent')
      setEmailSuccess(okMsg)
      setNewEmail('')
      setNewEmailDirty(false)
      toast(okMsg, 'success')
    } catch {
      if (!mountedRef.current || epoch !== accountEpochRef.current) return
      const msg = t('Operation failed')
      setEmailError(msg)
      toast(msg, 'error')
    } finally {
      if (mountedRef.current && epoch === accountEpochRef.current) {
        setEmailSending(false)
      }
    }
  }

  const displayName = info?.name || info?.username || authUserName || '—'
  const resolvedUid = info?.uid ?? (sessionUid && sessionUid > 1 ? sessionUid : undefined)

  return (
    <div className="account-settings-shell">
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback="/accounts/config/profile"
            fallbackLabel={ct(lang, 'menu.editProfile')}
          />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{ct(lang, 'accountSettings.title')}</h1>
            <p className="page-head-sub">{ct(lang, 'accountSettings.sub')}</p>
          </div>
        </div>
      </section>

      {loadError ? (
        <div className="clarity-notice is-error" role="alert">
          <span>{loadError}</span>
          {needsSignIn ? (
            <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
              {t('topbar.signIn')}
            </button>
          ) : (
            <button
              type="button"
              className="btn-white btn-sm"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              {t('dan.retry53')}
            </button>
          )}
        </div>
      ) : loading ? (
        <section className="surface-sheet account-settings-sheet" aria-busy="true">
          <div className="account-settings-identity">
            <div className="skel-block" style={{ inlineSize: 48, blockSize: 48, borderRadius: '50%' }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="skel-block" style={{ inlineSize: '30%', blockSize: 18 }} />
              <div className="skel-block" style={{ inlineSize: '42%', blockSize: 13 }} />
            </div>
          </div>
          <div className="player-edit-divider" />
          <div className="account-settings-row">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="skel-block" style={{ inlineSize: '44%', blockSize: 18 }} />
              <div className="skel-block" style={{ inlineSize: '88%', blockSize: 14 }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: 132, blockSize: 40, borderRadius: 999 }} />
            </div>
          </div>
        </section>
      ) : (
        <section className="surface-sheet account-settings-sheet">
          {/* Account Overview Strip */}
          <div className="account-settings-identity">
            <div className="account-settings-identity-left">
              <AvatarImage
                src={avatarUrl(info?.avatar, resolvedUid)}
                seed={resolvedUid}
                ringUid={resolvedUid}
                ring={info?.ring}
                showRing
                hydrateRing
                alt={displayName}
                className="avatar-img account-settings-avatar"
                width={48}
                height={48}
              />
              <div className="account-settings-identity-meta">
                <div className="account-settings-name-row">
                  <strong className="account-settings-name" style={{ overflowWrap: 'anywhere' }}>
                    {displayName}
                  </strong>
                  {resolvedUid && <span className="pill-tag mono num">UID {resolvedUid}</span>}
                </div>
                {info?.email ? (
                  <p className="account-settings-email-sub">
                    <span>{ct(lang, 'player.edit.security.currentEmail')}</span>
                    <span className="mono">{info.email}</span>
                  </p>
                ) : (
                  <p className="account-settings-email-sub">
                    {ct(lang, 'player.edit.security.desc')}
                  </p>
                )}
              </div>
            </div>

            <Link href="/accounts/config/profile" className="btn-white btn-sm">
              {ct(lang, 'menu.editProfile')}
            </Link>
          </div>

          <div className="player-edit-divider" aria-hidden="true" />

          {/* Section 1: Password Change */}
          <div className="account-settings-row">
            <div className="account-settings-aside">
              <div className="account-settings-heading">
                <span className="account-settings-ico" aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="17" height="17" fill="none">
                    <rect
                      x="3.75"
                      y="8.75"
                      width="12.5"
                      height="8.5"
                      rx="2.4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M6.5 8.75V6.5a3.5 3.5 0 0 1 7 0v2.25"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <h2 id="sec-acct-password">
                  {ct(lang, 'player.edit.security.passwordTitle')}
                </h2>
              </div>
              <p className="account-settings-desc">
                {ct(lang, 'player.edit.security.passwordDesc')}
              </p>
              <ol className="account-settings-steps">
                <li>
                  <span className="account-settings-step-num num">01</span>
                  <span>{ct(lang, 'accountSettings.pswStep1')}</span>
                </li>
                <li>
                  <span className="account-settings-step-num num">02</span>
                  <span>{ct(lang, 'accountSettings.pswStep2')}</span>
                </li>
              </ol>
            </div>

            <form
              className="account-settings-form"
              aria-labelledby="sec-acct-password"
              noValidate
              onSubmit={handlePasswordResetSubmit}
            >
              <div className="form-field">
                <label className="form-label" htmlFor="acct-psw-email">
                  {ct(lang, 'player.edit.security.passwordEmailLabel')}
                </label>
                <input
                  ref={pswEmailInputRef}
                  id="acct-psw-email"
                  name="passwordResetEmail"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  required
                  className="clarity-field-control"
                  placeholder={ct(lang, 'player.edit.security.passwordEmailPlaceholder')}
                  value={pswEmail}
                  aria-invalid={pswError ? 'true' : 'false'}
                  aria-describedby={pswError ? 'acct-psw-error' : undefined}
                  onChange={(e) => {
                    setPswEmail(e.target.value)
                    setPswEmailDirty(true)
                    if (pswError) setPswError('')
                    if (pswSuccess) setPswSuccess('')
                  }}
                  onBlur={() => {
                    if (pswEmailDirty && pswEmail.trim()) {
                      setPswError(validatePasswordEmail(pswEmail))
                    }
                  }}
                />
              </div>

              <div className="account-settings-actions">
                <button type="submit" className="btn-ink" disabled={pswSending}>
                  {pswSending && <span className="loading-spinner" aria-hidden="true" />}
                  {pswSending
                    ? ct(lang, 'player.edit.security.passwordSending')
                    : ct(lang, 'player.edit.security.passwordSubmit')}
                </button>
              </div>

              {pswError && (
                <p id="acct-psw-error" className="player-edit-status-msg is-error" role="alert">
                  <span className="player-edit-feedback-dot" aria-hidden="true" />
                  <span>{pswError}</span>
                </p>
              )}
              {pswSuccess && (
                <p className="player-edit-status-msg is-success" role="status">
                  <span className="player-edit-feedback-dot" aria-hidden="true" />
                  <span>{pswSuccess}</span>
                </p>
              )}
            </form>
          </div>

          <div className="player-edit-divider" aria-hidden="true" />

          {/* Section 2: Email Change */}
          <div className="account-settings-row">
            <div className="account-settings-aside">
              <div className="account-settings-heading">
                <span className="account-settings-ico" aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="17" height="17" fill="none">
                    <rect
                      x="2.75"
                      y="4.25"
                      width="14.5"
                      height="11.5"
                      rx="2.4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path
                      d="m3.5 5.8 5.6 4.45a1.45 1.45 0 0 0 1.8 0l5.6-4.45"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <h2 id="sec-acct-email">
                  {ct(lang, 'player.edit.security.emailTitle')}
                </h2>
              </div>
              <p className="account-settings-desc">
                {ct(lang, 'player.edit.security.emailDesc')}
              </p>
              <ol className="account-settings-steps">
                <li>
                  <span className="account-settings-step-num num">01</span>
                  <span>{ct(lang, 'accountSettings.emailStep1')}</span>
                </li>
                <li>
                  <span className="account-settings-step-num num">02</span>
                  <span>{ct(lang, 'accountSettings.emailStep2')}</span>
                </li>
              </ol>
            </div>

            <form
              className="account-settings-form"
              aria-labelledby="sec-acct-email"
              noValidate
              onSubmit={handleEmailChangeSubmit}
            >
              <div className="form-field">
                <label className="form-label" htmlFor="acct-new-email">
                  {ct(lang, 'player.edit.security.emailLabel')}
                </label>
                <input
                  ref={newEmailInputRef}
                  id="acct-new-email"
                  name="newEmail"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  required
                  className="clarity-field-control"
                  placeholder={ct(lang, 'player.edit.security.emailPlaceholder')}
                  value={newEmail}
                  aria-invalid={emailError ? 'true' : 'false'}
                  aria-describedby={emailError ? 'acct-email-error' : undefined}
                  onChange={(e) => {
                    setNewEmail(e.target.value)
                    setNewEmailDirty(true)
                    if (emailError) setEmailError('')
                    if (emailSuccess) setEmailSuccess('')
                  }}
                  onBlur={() => {
                    if (newEmailDirty && newEmail.trim()) {
                      setEmailError(validateNewEmail(newEmail))
                    }
                  }}
                />
              </div>

              <div className="account-settings-actions">
                <button type="submit" className="btn-ink" disabled={emailSending}>
                  {emailSending && <span className="loading-spinner" aria-hidden="true" />}
                  {emailSending
                    ? ct(lang, 'player.edit.security.emailSending')
                    : ct(lang, 'player.edit.security.emailSubmit')}
                </button>
              </div>

              {emailError && (
                <p id="acct-email-error" className="player-edit-status-msg is-error" role="alert">
                  <span className="player-edit-feedback-dot" aria-hidden="true" />
                  <span>{emailError}</span>
                </p>
              )}
              {emailSuccess && (
                <p className="player-edit-status-msg is-success" role="status">
                  <span className="player-edit-feedback-dot" aria-hidden="true" />
                  <span>{emailSuccess}</span>
                </p>
              )}
            </form>
          </div>
        </section>
      )}
    </div>
  )
}

export default AccountSettingsPage
