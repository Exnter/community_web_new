import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { URLS } from '../../lib/urls'
import { login, register } from '../../network/api'
import {
  requestEmailChange,
  requestPasswordReset,
  resetPassword,
} from '../../network/pageAccount'
import { ct } from '../../utils/clarityText'
import { md5 } from '../../utils/md5'
import {
  AUTH_EMAIL_RE,
  isExpiredOrInvalidResetResponse,
  parsePasswordResetParams,
  type ParsedPasswordResetParams,
} from '../../utils/passwordReset'
import { normalizeDecodedPathname, resolveSafeAuthNext } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type Mode = 'login' | 'reg' | 'forget' | 'reset_psw' | 'change_email'
type Rec = Record<string, string>
type FieldKey = 'name' | 'email' | 'psw' | 'repsw'

const NAME_RE = /^[a-zA-Z0-9[\]()\-_@]{3,30}$/

const resolveSafeNext = (rawNext: string | null): string =>
  resolveSafeAuthNext(rawNext, URLS.index)

const isSuccessResponse = (res: unknown): res is Record<string, unknown> =>
  typeof res === 'object' &&
  res !== null &&
  'code' in res &&
  Number((res as Record<string, unknown>).code) === 0

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.2 3.2l13.6 13.6M8.5 8.5a2.4 2.4 0 0 0 3 3M6.1 6.3C4.4 7.3 3.1 8.8 2.4 10c1.4 2.6 4.2 4.8 7.6 4.8 1.4 0 2.7-.4 3.8-1M9.2 5.2c.3 0 .5-.1.8-.1 3.4 0 6.2 2.2 7.6 4.9-.5 1-1.3 2-2.3 2.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M2.4 10C3.8 7.3 6.6 5.1 10 5.1s6.2 2.2 7.6 4.9c-1.4 2.7-4.2 4.9-7.6 4.9S3.8 12.7 2.4 10Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

export default function AuthPage() {
  const { lang, t } = useI18n()
  const { toast } = useToast()
  const loc = useLocation()
  const navigate = useNavigate()
  const { isLoggedIn, applySession, clearSessionSilent, openAuth } = useAuth()
  const { pathname, search } = loc

  const normPath = normalizeDecodedPathname(pathname)
  let mode: Mode = 'login'
  if (normPath.startsWith('/accounts/register')) mode = 'reg'
  else if (normPath.startsWith('/accounts/forget')) mode = 'forget'
  else if (normPath.startsWith('/accounts/password_reset')) mode = 'reset_psw'
  else if (normPath.startsWith('/accounts/change_email')) mode = 'change_email'

  // Capture reset credentials before scrubbing secret token from the browser URL bar
  const [capturedReset, setCapturedReset] = useState<ParsedPasswordResetParams>(() =>
    parsePasswordResetParams(pathname, search),
  )

  const [form, setForm] = useState<Rec>({})
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [invalidField, setInvalidField] = useState<FieldKey | null>(null)
  const [resetExpired, setResetExpired] = useState(false)
  const [resetDone, setResetDone] = useState(false)
  const [showPsw, setShowPsw] = useState(false)
  const [showRepsw, setShowRepsw] = useState(false)
  const [busy, setBusy] = useState(false)

  const redirectTimer = useRef<number | undefined>(undefined)
  const reqSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const pswRef = useRef<HTMLInputElement>(null)
  const repswRef = useRef<HTMLInputElement>(null)

  const clearRedirect = () => {
    if (redirectTimer.current !== undefined) {
      window.clearTimeout(redirectTimer.current)
      redirectTimer.current = undefined
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      reqSeqRef.current += 1
      clearRedirect()
    }
  }, [])

  // Parse and scrub secret password-reset token from URL bar / browser history
  useEffect(() => {
    if (mode !== 'reset_psw') {
      setCapturedReset({ uid: '', token: '', valid: false })
      return
    }
    const parsed = parsePasswordResetParams(pathname, search)
    if (parsed.valid) {
      setCapturedReset(parsed)
      if (pathname !== '/accounts/password_reset' || search) {
        navigate('/accounts/password_reset', { replace: true })
      }
    } else if (pathname !== '/accounts/password_reset' || search) {
      setCapturedReset(parsed)
      navigate('/accounts/password_reset', { replace: true })
    } else if (!capturedReset.valid) {
      setCapturedReset(parsed)
    }
  }, [mode, pathname, search, navigate]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    reqSeqRef.current += 1
    clearRedirect()
    setBusy(false)
    setErrorMsg('')
    setSuccessMsg('')
    setInvalidField(null)
    setResetExpired(false)
    setResetDone(false)
    setShowPsw(false)
    setShowRepsw(false)
    setForm({})
  }, [mode, capturedReset.uid, capturedReset.token])

  useEffect(() => {
    const titleKey =
      mode === 'reg'
        ? 'auth.page.regTitle'
        : mode === 'forget'
          ? 'auth.page.forgetTitle'
          : mode === 'reset_psw'
            ? 'auth.page.resetTitle'
            : mode === 'change_email'
              ? 'auth.page.emailTitle'
              : 'auth.page.loginTitle'
    document.title = `${vt(lang, titleKey)} · Malody V`
  }, [lang, mode])

  const focusField = (field: FieldKey) => {
    if (field === 'name') nameRef.current?.focus()
    else if (field === 'email') emailRef.current?.focus()
    else if (field === 'psw') pswRef.current?.focus()
    else repswRef.current?.focus()
  }

  const onField = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errorMsg) setErrorMsg('')
    if (resetExpired) setResetExpired(false)
    if (invalidField === name) setInvalidField(null)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setErrorMsg('')
    setSuccessMsg('')
    setInvalidField(null)
    setResetExpired(false)

    const name = (form.name ?? '').trim()
    const email = (form.email ?? '').trim()
    const psw = form.psw ?? ''
    const repsw = form.repsw ?? ''

    if (mode === 'change_email' && !isLoggedIn) {
      openAuth('signin')
      return
    }

    if (mode === 'login') {
      if (!email) {
        setErrorMsg(t('Invalid Email or Password'))
        setInvalidField('email')
        focusField('email')
        return
      }
      if (psw.length === 0) {
        setErrorMsg(t('Invalid Email or Password'))
        setInvalidField('psw')
        focusField('psw')
        return
      }
    } else if (mode === 'reg') {
      if (!NAME_RE.test(name)) {
        setErrorMsg(t('reg_1'))
        setInvalidField('name')
        focusField('name')
        return
      }
      if (!AUTH_EMAIL_RE.test(email)) {
        setErrorMsg(t('Invalid email'))
        setInvalidField('email')
        focusField('email')
        return
      }
      if (psw.length < 8) {
        setErrorMsg(t('reg_3'))
        setInvalidField('psw')
        focusField('psw')
        return
      }
      if (repsw !== psw) {
        setErrorMsg(t('Password missmatching'))
        setInvalidField('repsw')
        focusField('repsw')
        return
      }
    } else if (mode === 'forget' || mode === 'change_email') {
      if (!AUTH_EMAIL_RE.test(email)) {
        setErrorMsg(t('Invalid email'))
        setInvalidField('email')
        focusField('email')
        return
      }
    } else if (mode === 'reset_psw') {
      if (!capturedReset.valid) {
        setErrorMsg(vt(lang, 'auth.page.resetInvalidDesc'))
        setResetExpired(true)
        return
      }
      if (psw.length < 8) {
        setErrorMsg(t('reg_3'))
        setInvalidField('psw')
        focusField('psw')
        return
      }
      if (repsw !== psw) {
        setErrorMsg(t('Password missmatching'))
        setInvalidField('repsw')
        focusField('repsw')
        return
      }
    }

    const seq = ++reqSeqRef.current
    const submitMode = mode
    setBusy(true)
    try {
      let res: unknown
      if (submitMode === 'login') {
        res = await login({ name: email, psw: md5(psw) })
      } else if (submitMode === 'reg') {
        res = await register({
          name,
          email,
          psw: md5(psw),
        })
      } else if (submitMode === 'forget') {
        res = await requestPasswordReset(email)
      } else if (submitMode === 'change_email') {
        res = await requestEmailChange(email)
      } else {
        res = await resetPassword({
          uid: capturedReset.uid,
          token: capturedReset.token,
          psw: md5(psw),
        })
      }

      if (!mountedRef.current || seq !== reqSeqRef.current) return

      const rec = typeof res === 'object' && res !== null ? (res as Record<string, unknown>) : null
      const code = rec && rec.code !== undefined ? Number(rec.code) : -999
      const tokenVal = rec ? String(rec.token ?? rec.key ?? '') : ''
      if (!isSuccessResponse(res) || (submitMode === 'login' && !tokenVal)) {
        const rawMsg = rec ? String(rec.message ?? '').trim() : ''
        let msg = rawMsg
        if (submitMode === 'reset_psw' && isExpiredOrInvalidResetResponse(code, rawMsg)) {
          msg = vt(lang, 'auth.page.resetExpired')
          setResetExpired(true)
        } else if (submitMode === 'forget' && code === -1) {
          msg = t('Email address does not exist!')
        } else if (!msg) {
          if (submitMode === 'login') msg = t('Invalid Email or Password')
          else if (submitMode === 'reg') {
            const regMap: Record<number, string> = {
              [-1]: t('reg_1'),
              [-2]: t('reg_5'),
              [-3]: t('reg_2'),
              [-5]: t('Invalid email'),
              [-6]: t('reg_3'),
            }
            msg = regMap[code] ?? t('Operation failed')
          } else {
            msg = t('Operation failed')
          }
        }
        setErrorMsg(msg)
        toast(msg, 'error')
        return
      }

      const q = new URLSearchParams(search)
      const nextTarget = resolveSafeNext(q.get('next'))
      const resolvedUid = Number(res.uid ?? 0)
      const resolvedGroups = Array.isArray(res.group)
        ? (res.group as unknown[]).map(Number).filter((g) => Number.isSafeInteger(g) && g > 0)
        : Number.isSafeInteger(Number(res.group)) && Number(res.group) > 0
          ? [Number(res.group)]
          : []

      if (submitMode === 'login') {
        if (!Number.isSafeInteger(resolvedUid) || resolvedUid <= 1) {
          const msg = t('Invalid Email or Password')
          setErrorMsg(msg)
          toast(msg, 'error')
          return
        }
        const resolvedName = String(res.username ?? email)
        applySession({
          uid: resolvedUid,
          key: tokenVal,
          storeKey: (res.tokenStore ?? res.storeKey) as string | undefined,
          username: resolvedName,
          groups: resolvedGroups,
        })
        toast(`${t('auth.tab.signIn')} · ${resolvedName}`, 'success')
        navigate(nextTarget)
        return
      }

      if (submitMode === 'reg') {
        if (tokenVal && Number.isSafeInteger(resolvedUid) && resolvedUid > 1) {
          applySession({
            uid: resolvedUid,
            key: tokenVal,
            storeKey: (res.tokenStore ?? res.storeKey) as string | undefined,
            username: String(res.username ?? name),
            groups: resolvedGroups,
          })
        }
        const okMsg = t('reg_success')
        setSuccessMsg(okMsg)
        toast(okMsg, 'success')
        redirectTimer.current = window.setTimeout(() => navigate(nextTarget), 900)
        return
      }

      if (submitMode === 'forget') {
        const okMsg = t('Please check your email to continue')
        setSuccessMsg(okMsg)
        toast(okMsg, 'success')
        return
      }

      if (submitMode === 'change_email') {
        const okMsg = t('Please check your new email for activation information')
        setSuccessMsg(okMsg)
        toast(okMsg, 'success')
        return
      }

      // submitMode === 'reset_psw': clear any stale session and replace history entry
      clearSessionSilent()
      setForm({})
      setResetDone(true)
      const okMsg = t('Please login with your new password')
      setSuccessMsg(okMsg)
      toast(okMsg, 'success')
      redirectTimer.current = window.setTimeout(
        () => navigate(URLS.login, { replace: true }),
        2600,
      )
    } catch {
      if (!mountedRef.current || seq !== reqSeqRef.current) return
      const msg = submitMode === 'login' ? t('Invalid Email or Password') : t('Operation failed')
      setErrorMsg(msg)
      toast(msg, 'error')
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setBusy(false)
      }
    }
  }

  const headMap: Record<Mode, { title: string; sub: string; btn: string }> = {
    login: {
      title: vt(lang, 'auth.page.loginTitle'),
      sub: vt(lang, 'auth.page.loginSub'),
      btn: vt(lang, 'auth.page.loginBtn'),
    },
    reg: {
      title: vt(lang, 'auth.page.regTitle'),
      sub: vt(lang, 'auth.page.regSub'),
      btn: vt(lang, 'auth.page.regBtn'),
    },
    forget: {
      title: vt(lang, 'auth.page.forgetTitle'),
      sub: vt(lang, 'auth.page.forgetSub'),
      btn: vt(lang, 'auth.page.forgetBtn'),
    },
    reset_psw: {
      title: vt(lang, 'auth.page.resetTitle'),
      sub: vt(lang, 'auth.page.resetSub'),
      btn: vt(lang, 'auth.page.resetBtn'),
    },
    change_email: {
      title: vt(lang, 'auth.page.emailTitle'),
      sub: vt(lang, 'auth.page.emailSub'),
      btn: vt(lang, 'auth.page.emailBtn'),
    },
  }

  const copy = headMap[mode]
  const invalidResetLink = mode === 'reset_psw' && !capturedReset.valid
  const changeEmailNeedsLogin = mode === 'change_email' && !isLoggedIn

  return (
    <PageShell>
      <div className="v3-auth-wrap">
        <div className="v3-auth-card">
          <div className="v3-auth-head">
            <h1>{copy.title}</h1>
            <p>{copy.sub}</p>
          </div>

          {changeEmailNeedsLogin ? (
            <div className="v3-auth-state-actions">
              <div className="clarity-notice is-error" role="alert">
                {ct(lang, 'accountSettings.login')}
              </div>
              <button
                type="button"
                className="btn-ink"
                style={{ inlineSize: '100%' }}
                onClick={() => openAuth('signin')}
              >
                {t('topbar.signIn')}
              </button>
            </div>
          ) : invalidResetLink ? (
            <div className="v3-auth-state-actions">
              <div className="clarity-notice is-error v3-auth-notice-stack" role="alert">
                <strong className="v3-auth-notice-title">
                  {vt(lang, 'auth.page.resetInvalidTitle')}
                </strong>
                <span>{vt(lang, 'auth.page.resetInvalidDesc')}</span>
              </div>
              <Link
                href="/accounts/forget"
                className="btn-ink"
                style={{ inlineSize: '100%', justifyContent: 'center' }}
              >
                {vt(lang, 'auth.page.resendReset')}
              </Link>
            </div>
          ) : resetDone ? (
            <div className="v3-auth-state-actions">
              <div className="clarity-notice is-success" role="status">
                {successMsg}
              </div>
              <button
                type="button"
                className="btn-ink"
                style={{ inlineSize: '100%' }}
                onClick={() => {
                  clearRedirect()
                  navigate(URLS.login, { replace: true })
                }}
              >
                {vt(lang, 'auth.page.goLoginNow')}
              </button>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div
                  id="auth-page-error"
                  className="clarity-notice is-error v3-auth-notice-stack"
                  role="alert"
                >
                  <span>{errorMsg}</span>
                  {resetExpired && (
                    <Link href="/accounts/forget" className="v3-auth-notice-link">
                      {vt(lang, 'auth.page.resendReset')} →
                    </Link>
                  )}
                </div>
              )}
              {successMsg && (
                <div className="clarity-notice is-success" role="status">
                  {successMsg}
                </div>
              )}

              <form className="v3-auth-form" noValidate onSubmit={handleSubmit}>
                {mode === 'reg' && (
                  <div className="v3-field">
                    <label htmlFor="auth-name">{vt(lang, 'auth.page.nickname')}</label>
                    <input
                      ref={nameRef}
                      id="auth-name"
                      className="v3-input"
                      type="text"
                      name="name"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      aria-invalid={invalidField === 'name' ? 'true' : 'false'}
                      aria-describedby={invalidField === 'name' && errorMsg ? 'auth-page-error' : undefined}
                      value={form.name ?? ''}
                      onChange={onField}
                    />
                  </div>
                )}

                {(mode === 'login' || mode === 'reg' || mode === 'forget' || mode === 'change_email') && (
                  <div className="v3-field">
                    <label htmlFor="auth-email">
                      {mode === 'login'
                        ? vt(lang, 'auth.page.loginAccount')
                        : mode === 'change_email'
                          ? vt(lang, 'auth.page.newEmail')
                          : vt(lang, 'auth.page.email')}
                    </label>
                    <input
                      ref={emailRef}
                      id="auth-email"
                      className="v3-input"
                      type={mode === 'login' ? 'text' : 'email'}
                      inputMode={mode === 'login' ? 'text' : 'email'}
                      name="email"
                      autoComplete={mode === 'login' ? 'username' : 'email'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint={mode === 'forget' || mode === 'change_email' ? 'done' : 'next'}
                      required
                      aria-invalid={invalidField === 'email' ? 'true' : 'false'}
                      aria-describedby={invalidField === 'email' && errorMsg ? 'auth-page-error' : undefined}
                      value={form.email ?? ''}
                      onChange={onField}
                    />
                  </div>
                )}

                {(mode === 'login' || mode === 'reg' || mode === 'reset_psw') && (
                  <div className="v3-field">
                    <div className="auth-label-row">
                      <label htmlFor="auth-psw">
                        {mode === 'reset_psw'
                          ? vt(lang, 'auth.page.newPassword')
                          : vt(lang, 'auth.page.password')}
                      </label>
                      {mode === 'login' && (
                        <Link href="/accounts/forget" className="auth-forgot-link">
                          {vt(lang, 'auth.page.forgotLink')}
                        </Link>
                      )}
                    </div>
                    <div className="auth-psw-wrap">
                      <input
                        ref={pswRef}
                        id="auth-psw"
                        className="v3-input"
                        type={showPsw ? 'text' : 'password'}
                        name="psw"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        minLength={mode === 'login' ? undefined : 8}
                        enterKeyHint={mode === 'login' ? 'done' : 'next'}
                        required
                        aria-invalid={invalidField === 'psw' ? 'true' : 'false'}
                        aria-describedby={invalidField === 'psw' && errorMsg ? 'auth-page-error' : undefined}
                        value={form.psw ?? ''}
                        onChange={onField}
                      />
                      <button
                        type="button"
                        className="auth-psw-toggle"
                        aria-pressed={showPsw}
                        aria-label={showPsw ? t('auth.password.hide') : t('auth.password.show')}
                        onClick={() => setShowPsw((v) => !v)}
                      >
                        <EyeIcon visible={showPsw} />
                      </button>
                    </div>
                  </div>
                )}

                {(mode === 'reg' || mode === 'reset_psw') && (
                  <div className="v3-field">
                    <label htmlFor="auth-repsw">{vt(lang, 'auth.page.confirmPassword')}</label>
                    <div className="auth-psw-wrap">
                      <input
                        ref={repswRef}
                        id="auth-repsw"
                        className="v3-input"
                        type={showRepsw ? 'text' : 'password'}
                        name="repsw"
                        autoComplete="new-password"
                        minLength={8}
                        enterKeyHint="done"
                        required
                        aria-invalid={invalidField === 'repsw' ? 'true' : 'false'}
                        aria-describedby={invalidField === 'repsw' && errorMsg ? 'auth-page-error' : undefined}
                        value={form.repsw ?? ''}
                        onChange={onField}
                      />
                      <button
                        type="button"
                        className="auth-psw-toggle"
                        aria-pressed={showRepsw}
                        aria-label={showRepsw ? t('auth.password.hide') : t('auth.password.show')}
                        onClick={() => setShowRepsw((v) => !v)}
                      >
                        <EyeIcon visible={showRepsw} />
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'reg' && (
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-500)', lineHeight: 1.55 }}>
                    {vt(lang, 'auth.page.regHint')}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn-ink"
                  style={{ inlineSize: '100%', marginBlockStart: 4 }}
                  disabled={busy}
                >
                  {busy && <span className="loading-spinner" aria-hidden="true" />}
                  {busy ? vt(lang, 'auth.page.submitting') : copy.btn}
                </button>
              </form>
            </>
          )}

          <div className="v3-auth-links">
            {mode === 'login' && (
              <Link href="/accounts/register">{vt(lang, 'auth.page.switchToReg')}</Link>
            )}
            {mode === 'reg' && (
              <Link href="/accounts/login">{vt(lang, 'auth.page.switchToLogin')}</Link>
            )}
            {mode === 'forget' && (
              <Link href="/accounts/login">{vt(lang, 'auth.page.backLogin')}</Link>
            )}
            {mode === 'reset_psw' && !invalidResetLink && (
              <>
                <Link href="/accounts/forget">{vt(lang, 'auth.page.resendReset')}</Link>
                <Link href="/accounts/login">{vt(lang, 'auth.page.backLogin')}</Link>
              </>
            )}
            {mode === 'reset_psw' && invalidResetLink && (
              <Link href="/accounts/login">{vt(lang, 'auth.page.backLogin')}</Link>
            )}
            {mode === 'change_email' && (
              <BackLink
                fallback="/accounts/config/security"
                fallbackLabel={ct(lang, 'accountSettings.title')}
                showParent={false}
                className=""
              />
            )}
          </div>
        </div>
      </div>
    </PageShell>
  )
}
