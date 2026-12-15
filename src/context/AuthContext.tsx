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
import { md5 } from '../utils/md5'
import { useI18n } from '../i18n'
import { useToast } from './ToastContext'
import ClarityDialog from '../components/ClarityDialog'

export type AuthMode = 'signin' | 'signup'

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
  return collected.length > 0 ? collected : undefined
}

const readValidSession = (): AuthSession | undefined => {
  const s = getSession()
  return s && Number.isSafeInteger(s.uid) && s.uid > 1 ? s : undefined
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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const callbackRef = useRef<((payload: AuthSuccessPayload) => void) | undefined>(
    undefined
  )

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
        const resolvedName = profile.name ?? profile.username ?? session.username
        const serverGroups =
          normalizeGroupIds(profile.group, profile.group_list) ?? session.groups
        const prevGroupsKey = (session.groups ?? []).join(',')
        const nextGroupsKey = (serverGroups ?? []).join(',')
        if (resolvedName === session.username && prevGroupsKey === nextGroupsKey) return
        const next: AuthSession = {
          ...session,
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

  const openAuth = useCallback(
    (mode: AuthMode = 'signin', onSuccess?: (payload: AuthSuccessPayload) => void) => {
      callbackRef.current = onSuccess
      setTab(mode)
      setError('')
      setPassword('')
      setModalOpen(true)
    },
    []
  )

  const closeModal = useCallback(() => {
    setModalOpen(false)
  }, [])

  const resetAfterExit = useCallback(() => {
    setError('')
    setPassword('')
  }, [])

  const signOut = useCallback(() => {
    const prev = session?.username
    setSession(undefined)
    setSessionState(undefined)
    toast(prev ? `${t('topbar.signOut')} · ${prev}` : t('topbar.signOut'))
  }, [session?.username, t, toast])

  const updateUserName = useCallback((nextName: string) => {
    const current = readValidSession()
    if (!current) return
    const updated: AuthSession = { ...current, username: nextName }
    setSession(updated)
    setSessionState(updated)
  }, [])

  const disableSubmit = useMemo(() => {
    if (loading) return true
    if (!name.trim() || password.length === 0) return true
    if (tab === 'signup' && !email.trim()) return true
    return false
  }, [email, loading, name, password, tab])

  const handleSubmit = async (evt: FormEvent) => {
    evt.preventDefault()
    if (disableSubmit) return

    setLoading(true)
    setError('')
    try {
      const hashed = md5(password)
      if (!hashed || hashed.length !== 32) {
        setError(t('auth.error.md5'))
        setLoading(false)
        return
      }

      let resp: RespLogin
      if (tab === 'signin') {
        resp = await login({ name: name.trim(), psw: hashed })
      } else {
        resp = await register({
          name: name.trim(),
          psw: hashed,
          email: email.trim(),
        })
      }

      if (resp.code !== 0) {
        setError(
          t(
            makeError(
              resp.code,
              tab === 'signin' ? ERRORS.login : ERRORS.register
            )
          )
        )
        return
      }

      if (resp.uid && (resp.token || resp.tokenStore)) {
        const resolvedName = resp.username ?? name.trim()
        const nextSession: AuthSession = {
          uid: resp.uid,
          key: resp.token ?? resp.tokenStore ?? '',
          storeKey: resp.tokenStore,
          username: resolvedName,
          groups: normalizeGroupIds(resp.group),
        }
        setSession(nextSession)
        setSessionState(nextSession)
        toast(
          `${tab === 'signin' ? t('auth.tab.signIn') : t('auth.tab.signUp')} · ${resolvedName}`
        )
        const cb = callbackRef.current
        callbackRef.current = undefined
        closeModal()
        cb?.({ username: resolvedName, uid: resp.uid })
        return
      }
      setError(t(tab === 'signin' ? ERRORS.login : ERRORS.register))
    } catch (err) {
      console.error(err)
      setError(t(tab === 'signin' ? ERRORS.login : ERRORS.register))
    } finally {
      setLoading(false)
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
      signOut,
      updateUserName,
    }),
    [groups, isLoggedIn, openAuth, session, signOut, updateUserName, userName]
  )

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
          <h2 id="clarity-auth-title">
            {tab === 'signin' ? t('auth.tab.signIn') : t('auth.tab.signUp')}
          </h2>
          <button
            type="button"
            className="circle-pill dlg-close-btn"
            onClick={closeModal}
            aria-label={t('auth.close')}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="dlg-body">
            <label className="form-field">
              <span className="form-label">{t('auth.field.username')}</span>
              <input
                className="dlg-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('auth.placeholder.username')}
                autoComplete={tab === 'signin' ? 'username' : 'new-username'}
                autoFocus
              />
            </label>

            {tab === 'signup' && (
              <label className="form-field">
                <span className="form-label">{t('auth.field.email')}</span>
                <input
                  className="dlg-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.placeholder.email')}
                  autoComplete="email"
                />
              </label>
            )}

            <label className="form-field">
              <span className="form-label">{t('auth.field.password')}</span>
              <input
                className="dlg-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.placeholder.password')}
                autoComplete={
                  tab === 'signin' ? 'current-password' : 'new-password'
                }
              />
            </label>

            {error && (
              <p className="dlg-err" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="dlg-foot dlg-foot-split">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setTab(tab === 'signin' ? 'signup' : 'signin')
                setError('')
              }}
            >
              {tab === 'signin' ? t('auth.tab.signUp') : t('auth.tab.signIn')}
            </button>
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
                disabled={disableSubmit}
              >
                {loading && <span className="loading-spinner" aria-hidden="true" />}
                {loading
                  ? t('auth.submit.loading')
                  : tab === 'signin'
                    ? t('auth.submit.signIn')
                    : t('auth.submit.signUp')}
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
