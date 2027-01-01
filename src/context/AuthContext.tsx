import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  fetchPlayerInfo,
  getSession,
  login,
  register,
  setSession,
  subscribeSessionSync,
  type AuthSession,
  type RespLogin,
} from '../network/api'
import { requestPasswordReset } from '../network/pageAccount'
import { md5 } from '../utils/md5'
import { AUTH_EMAIL_RE } from '../utils/passwordReset'
import { useI18n } from '../i18n'
import { useToast } from './ToastContext'
import ClarityDialog from '../components/ClarityDialog'

export type AuthMode = 'signin' | 'signup' | 'forgot'

type AuthSuccessPayload = {
  username?: string
  uid?: number
}

type AuthContextValue = {
  session?: AuthSession
  isLoggedIn: boolean
  uid?: number
  userName?: string
  groups: number[]
  openAuth: (mode?: AuthMode, onSuccess?: (payload: AuthSuccessPayload) => void) => void
  applySession: (next: AuthSession) => void
  clearSessionSilent: () => void
  signOut: () => void
  updateUserName: (name: string) => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

const ERRORS: Record<string, string> = {
  login: 'auth.error.login',
  register: 'auth.error.register',
  '-1': 'auth.error.-1',
  '-2': 'auth.error.-2',
  '-3': 'auth.error.-3',
  '-4': 'auth.error.-4',
  '-5': 'auth.error.-5',
  '-6': 'auth.error.-6',
  '-7': 'auth.error.-7',
}

const makeError = (code: number, fallback: string) =>
  ERRORS[String(code)] ?? fallback

const normalizeGroupIds = (
  rawGroup?: unknown,
  rawGroupList?: Array<{ id?: number; name?: string }>,
): number[] | undefined => {
  const collected: number[] = []
  const pushValid = (v: unknown) => {
    const n = Number(v)
    if (Number.isSafeInteger(n) && n > 0 && !collected.includes(n)) {
      collected.push(n)
    }
  }
  if (Array.isArray(rawGroup)) {
    rawGroup.forEach(pushValid)
  } else if (rawGroup !== undefined && rawGroup !== null && rawGroup !== '') {
    pushValid(rawGroup)
  }
  if (Array.isArray(rawGroupList)) {
    rawGroupList.forEach((g) => {
      if (g && g.id !== undefined) pushValid(g.id)
    })
  }
  const hasExplicitGroupField =
    (rawGroup !== undefined && rawGroup !== null) || Array.isArray(rawGroupList)
  if (collected.length > 0) return collected
  return hasExplicitGroupField ? [] : undefined
}

const readValidSession = (): AuthSession | undefined => {
  const s = getSession()
  return s && Number.isSafeInteger(s.uid) && s.uid > 1 ? s : undefined
}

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const { toast } = useToast()

  const [session, setSessionState] = useState<AuthSession | undefined>(() =>
    readValidSession()
  )
  const [modalOpen, setModalOpen] = useState(false)
  const [tab, setTab] = useState<AuthMode>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [invalidField, setInvalidField] = useState<'name' | 'email' | 'password' | null>(null)

  const callbackRef = useRef<((payload: AuthSuccessPayload) => void) | undefined>(
    undefined
  )
  const reqSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const passwordInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      reqSeqRef.current += 1
    }
  }, [])

  useEffect(() => {
    return subscribeSessionSync((synced) => {
      setSessionState(synced && Number.isSafeInteger(synced.uid) && synced.uid > 1 ? synced : undefined)
    })
  }, [])

  useEffect(() => {
    if (!session || session.uid <= 1) return
    let cancelled = false
    const loadProfile = async () => {
      try {
        const resp = await fetchPlayerInfo({ uid: session.uid })
        if (resp.code !== 0 || cancelled) return
        const profile = (resp.data ?? resp) as {
          name?: string
          username?: string
          group?: unknown
          group_list?: Array<{ id?: number; name?: string }>
        }
        const latest = readValidSession()
        if (!latest || latest.uid !== session.uid) return
        const resolvedName = profile.name ?? profile.username ?? latest.username
        const serverGroups =
          normalizeGroupIds(profile.group, profile.group_list) ?? latest.groups
        const prevGroupsKey = (latest.groups ?? []).join(',')
        const nextGroupsKey = (serverGroups ?? []).join(',')
        if (resolvedName === latest.username && prevGroupsKey === nextGroupsKey) return
        const next: AuthSession = {
          ...latest,
          username: resolvedName,
          groups: serverGroups,
        }
        setSession(next)
        setSessionState(next)
      } catch (err) {
        console.error(err)
      }
    }
    loadProfile()
    return () => {
      cancelled = true
    }
  }, [session?.uid]) // eslint-disable-line react-hooks/exhaustive-deps

  // Focus the primary field cleanly when switching auth modes inside an open dialog
  useEffect(() => {
    if (!modalOpen) return
    const id = window.requestAnimationFrame(() => {
      if (tab === 'forgot') {
        emailInputRef.current?.focus()
      } else {
        nameInputRef.current?.focus()
      }
    })
    return () => window.cancelAnimationFrame(id)
  }, [modalOpen, tab])

  const openAuth = useCallback(
    (mode: AuthMode = 'signin', onSuccess?: (payload: AuthSuccessPayload) => void) => {
      reqSeqRef.current += 1
      callbackRef.current = onSuccess
      setLoading(false)
      setTab(mode)
      setError('')
      setNotice('')
      setInvalidField(null)
      setPassword('')
      setShowPassword(false)
      setModalOpen(true)
    },
    []
  )

  const closeModal = useCallback(() => {
    reqSeqRef.current += 1
    callbackRef.current = undefined
    setLoading(false)
    setModalOpen(false)
  }, [])

  const resetAfterExit = useCallback(() => {
    callbackRef.current = undefined
    setError('')
    setNotice('')
    setInvalidField(null)
    setPassword('')
    setShowPassword(false)
  }, [])

  const applySession = useCallback((next: AuthSession) => {
    if (!Number.isSafeInteger(next.uid) || next.uid <= 1) return
    setSession(next)
    setSessionState(next)
  }, [])

  const clearSessionSilent = useCallback(() => {
    setSession(undefined)
    setSessionState(undefined)
  }, [])

  const signOut = useCallback(() => {
    const prev = readValidSession()?.username
    setSession(undefined)
    setSessionState(undefined)
    toast(prev ? `${t('topbar.signOut')} · ${prev}` : t('topbar.signOut'))
  }, [t, toast])

  const updateUserName = useCallback((nextName: string) => {
    const current = readValidSession()
    if (!current) return
    const updated: AuthSession = { ...current, username: nextName }
    setSession(updated)
    setSessionState(updated)
  }, [])

  const openForgotInModal = useCallback(() => {
    if (loading) return
    reqSeqRef.current += 1
    const trimmedName = name.trim()
    if (!email.trim() && AUTH_EMAIL_RE.test(trimmedName)) {
      setEmail(trimmedName)
    }
    setTab('forgot')
    setError('')
    setNotice('')
    setInvalidField(null)
    setPassword('')
    setShowPassword(false)
  }, [email, loading, name])

  const switchTab = useCallback((next: AuthMode) => {
    if (loading) return
    reqSeqRef.current += 1
    setTab(next)
    setError('')
    setNotice('')
    setInvalidField(null)
    setShowPassword(false)
  }, [loading])

  const handleSubmit = async (evt: FormEvent) => {
    evt.preventDefault()
    if (loading) return

    setError('')
    setNotice('')
    setInvalidField(null)

    if (tab === 'forgot') {
      const trimmedEmail = email.trim()
      if (!AUTH_EMAIL_RE.test(trimmedEmail)) {
        setError(t('auth.error.emailInvalid'))
        setInvalidField('email')
        emailInputRef.current?.focus()
        return
      }
      const seq = ++reqSeqRef.current
      setLoading(true)
      try {
        const res = await requestPasswordReset(trimmedEmail)
        if (!mountedRef.current || seq !== reqSeqRef.current) return
        const isValidObj = typeof res === 'object' && res !== null && res.code !== undefined
        const code = isValidObj ? Number(res.code) : -999
        if (!isValidObj || code !== 0) {
          const serverMsg = isValidObj ? String(res.message ?? '').trim() : ''
          const msg =
            code === -1
              ? t('auth.error.emailNotFound')
              : serverMsg || t('auth.error.forgotFailed')
          setError(msg)
          toast(msg, 'error')
          return
        }
        const okMsg = t('auth.forgot.sent')
        setNotice(okMsg)
        toast(okMsg, 'success')
      } catch (err) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return
        console.error(err)
        const msg = t('auth.error.forgotFailed')
        setError(msg)
        toast(msg, 'error')
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) {
          setLoading(false)
        }
      }
      return
    }

    const trimmedName = name.trim()
    const trimmedEmail = email.trim()

    if (!trimmedName) {
      setError(t('auth.error.credentialsRequired'))
      setInvalidField('name')
      nameInputRef.current?.focus()
      return
    }
    if (tab === 'signup' && !AUTH_EMAIL_RE.test(trimmedEmail)) {
      setError(t('auth.error.emailInvalid'))
      setInvalidField('email')
      emailInputRef.current?.focus()
      return
    }
    if (password.length === 0) {
      setError(t('auth.error.credentialsRequired'))
      setInvalidField('password')
      passwordInputRef.current?.focus()
      return
    }

    const seq = ++reqSeqRef.current
    const submitTab = tab
    setLoading(true)
    try {
      const hashed = md5(password)
      if (!hashed || hashed.length !== 32) {
        setError(t('auth.error.md5'))
        setInvalidField('password')
        passwordInputRef.current?.focus()
        setLoading(false)
        return
      }

      let resp: RespLogin
      if (submitTab === 'signin') {
        resp = await login({ name: trimmedName, psw: hashed })
      } else {
        resp = await register({
          name: trimmedName,
          psw: hashed,
          email: trimmedEmail,
        })
      }
      if (!mountedRef.current || seq !== reqSeqRef.current) return

      if (!resp || typeof resp !== 'object' || resp.code !== 0) {
        setError(
          t(
            makeError(
              typeof resp === 'object' && resp !== null ? Number(resp.code) : -999,
              submitTab === 'signin' ? ERRORS.login : ERRORS.register
            )
          )
        )
        return
      }

      const resolvedUid = Number(resp.uid ?? 0)
      if (
        Number.isSafeInteger(resolvedUid) &&
        resolvedUid > 1 &&
        (resp.token || resp.tokenStore)
      ) {
        const resolvedName = resp.username ?? trimmedName
        const nextSession: AuthSession = {
          uid: resolvedUid,
          key: resp.token ?? resp.tokenStore ?? '',
          storeKey: resp.tokenStore,
          username: resolvedName,
          groups: normalizeGroupIds(resp.group),
        }
        setSession(nextSession)
        setSessionState(nextSession)
        toast(
          `${submitTab === 'signin' ? t('auth.tab.signIn') : t('auth.tab.signUp')} · ${resolvedName}`
        )
        const cb = callbackRef.current
        callbackRef.current = undefined
        closeModal()
        cb?.({ username: resolvedName, uid: resolvedUid })
        return
      }
      if (submitTab === 'signup') {
        const okMsg = t('reg_success')
        setNotice(okMsg)
        toast(okMsg, 'success')
        return
      }
      setError(t(submitTab === 'signin' ? ERRORS.login : ERRORS.register))
    } catch (err) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return
      console.error(err)
      setError(t(submitTab === 'signin' ? ERRORS.login : ERRORS.register))
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false)
      }
    }
  }

  const isLoggedIn = Boolean(session && Number.isSafeInteger(session.uid) && session.uid > 1)
  const userName = session?.username ?? (session?.uid ? `UID ${session.uid}` : undefined)
  const groups = useMemo(() => session?.groups ?? [], [session?.groups])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoggedIn,
      uid: session?.uid,
      userName,
      groups,
      openAuth,
      applySession,
      clearSessionSilent,
      signOut,
      updateUserName,
    }),
    [
      applySession,
      clearSessionSilent,
      groups,
      isLoggedIn,
      openAuth,
      session,
      signOut,
      updateUserName,
      userName,
    ]
  )

  const modalTitle =
    tab === 'signin'
      ? t('auth.tab.signIn')
      : tab === 'signup'
        ? t('auth.tab.signUp')
        : t('auth.tab.forgot')

  const submitLabel =
    tab === 'signin'
      ? t('auth.submit.signIn')
      : tab === 'signup'
        ? t('auth.submit.signUp')
        : t('auth.submit.forgot')

  return (
    <AuthContext.Provider value={value}>
      {children}
      <ClarityDialog
        open={modalOpen}
        onClose={closeModal}
        onExited={resetAfterExit}
        ariaLabelledBy="clarity-auth-title"
      >
        <div className="dlg-head">
          <h2 id="clarity-auth-title">{modalTitle}</h2>
          <button
            type="button"
            className="circle-pill dlg-close-btn"
            onClick={closeModal}
            aria-label={t('auth.close')}
          >
            ✕
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit}>
          <div className="dlg-body">
            {tab === 'forgot' && (
              <p className="auth-dialog-desc">{t('auth.forgot.desc')}</p>
            )}

            {tab !== 'forgot' && (
              <div className="form-field">
                <label className="form-label" htmlFor="clarity-auth-username">
                  {t('auth.field.username')}
                </label>
                <input
                  ref={nameInputRef}
                  id="clarity-auth-username"
                  name="username"
                  className="dlg-input"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    if (error) setError('')
                    if (invalidField === 'name') setInvalidField(null)
                  }}
                  placeholder={t('auth.placeholder.username')}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  aria-invalid={invalidField === 'name' ? 'true' : 'false'}
                  aria-describedby={invalidField === 'name' && error ? 'clarity-auth-error' : undefined}
                />
              </div>
            )}

            {(tab === 'signup' || tab === 'forgot') && (
              <div className="form-field">
                <label className="form-label" htmlFor="clarity-auth-email">
                  {t('auth.field.email')}
                </label>
                <input
                  ref={emailInputRef}
                  id="clarity-auth-email"
                  name="email"
                  className="dlg-input"
                  type="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (error) setError('')
                    if (notice) setNotice('')
                    if (invalidField === 'email') setInvalidField(null)
                  }}
                  placeholder={t('auth.placeholder.email')}
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint={tab === 'forgot' ? 'done' : 'next'}
                  required
                  aria-invalid={invalidField === 'email' ? 'true' : 'false'}
                  aria-describedby={invalidField === 'email' && error ? 'clarity-auth-error' : undefined}
                />
              </div>
            )}

            {tab !== 'forgot' && (
              <div className="form-field">
                <div className="auth-label-row">
                  <label className="form-label" htmlFor="clarity-auth-password">
                    {t('auth.field.password')}
                  </label>
                  {tab === 'signin' && (
                    <button
                      type="button"
                      className="auth-forgot-link"
                      disabled={loading}
                      onClick={openForgotInModal}
                    >
                      {t('auth.forgot.link')}
                    </button>
                  )}
                </div>
                <div className="auth-psw-wrap">
                  <input
                    ref={passwordInputRef}
                    id="clarity-auth-password"
                    name="password"
                    className="dlg-input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      if (error) setError('')
                      if (invalidField === 'password') setInvalidField(null)
                    }}
                    placeholder={t('auth.placeholder.password')}
                    autoComplete={
                      tab === 'signin' ? 'current-password' : 'new-password'
                    }
                    enterKeyHint="done"
                    required
                    aria-invalid={invalidField === 'password' ? 'true' : 'false'}
                    aria-describedby={
                      invalidField === 'password' && error ? 'clarity-auth-error' : undefined
                    }
                  />
                  <button
                    type="button"
                    className="auth-psw-toggle"
                    aria-pressed={showPassword}
                    aria-label={
                      showPassword
                        ? t('auth.password.hide')
                        : t('auth.password.show')
                    }
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <EyeIcon visible={showPassword} />
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p id="clarity-auth-error" className="dlg-err" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="dlg-ok" role="status">
                {notice}
              </p>
            )}
          </div>

          <div className="dlg-foot dlg-foot-split">
            {tab === 'forgot' ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={loading}
                onClick={() => switchTab('signin')}
              >
                {t('auth.forgot.backSignIn')}
              </button>
            ) : (
              <button
                type="button"
                className="btn-ghost"
                disabled={loading}
                onClick={() => switchTab(tab === 'signin' ? 'signup' : 'signin')}
              >
                {tab === 'signin' ? t('auth.tab.signUp') : t('auth.tab.signIn')}
              </button>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={closeModal}
              >
                {t('auth.close')}
              </button>
              <button
                type="submit"
                className="btn-ink btn-sm"
                disabled={loading}
              >
                {loading && <span className="loading-spinner" aria-hidden="true" />}
                {loading ? t('auth.submit.loading') : submitLabel}
              </button>
            </div>
          </div>
        </form>
      </ClarityDialog>
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
