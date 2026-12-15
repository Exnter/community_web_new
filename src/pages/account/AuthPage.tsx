import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useSession } from '../../components/SessionProvider'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { URLS } from '../../lib/urls'
import { login, register } from '../../network/api'
import {
  requestEmailChange,
  requestPasswordReset,
  resetPassword,
} from '../../network/pageAccount'
import { md5 } from '../../utils/md5'
import { sanitizeHref } from '../../utils/security'
import { vt } from '../../utils/v3Text'

type Mode = 'login' | 'reg' | 'forget' | 'reset_psw' | 'change_email'
type Rec = Record<string, string>

const NAME_RE = /^[a-zA-Z0-9[\]()\-_@]{3,30}$/
const EMAIL_RE = /^[a-z0-9-_.]+@[a-z0-9-_]+(\.[a-z]{1,3}){1,3}$/i

const failed = (res: Record<string, unknown> | null | undefined): boolean =>
  res?.code !== undefined && Number(res.code) !== 0

export default function AuthPage() {
  const { lang, t } = useI18n()
  const { toast } = useToast()
  const loc = useLocation()
  const navigate = useNavigate()
  const { signIn } = useSession()
  const { pathname, search } = loc

  let mode: Mode = 'login'
  if (pathname.startsWith('/accounts/register')) mode = 'reg'
  else if (pathname.startsWith('/accounts/forget')) mode = 'forget'
  else if (pathname.startsWith('/accounts/password_reset')) mode = 'reset_psw'
  else if (pathname.startsWith('/accounts/change_email')) mode = 'change_email'

  const resetMatch = pathname.match(/\/accounts\/password_reset\/([^/]+)/)
  const resetRaw = resetMatch ? resetMatch[1] : ''
  const dash = resetRaw.indexOf('-')
  const resetUid = dash >= 0 ? resetRaw.slice(0, dash) : resetRaw
  const resetToken = dash >= 0 ? resetRaw.slice(dash + 1) : ''

  const [form, setForm] = useState<Rec>({})
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const redirectTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    setErrorMsg('')
    setSuccessMsg('')
    setForm({})
  }, [mode])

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

  useEffect(() => {
    return () => {
      if (redirectTimer.current !== undefined) window.clearTimeout(redirectTimer.current)
    }
  }, [])

  const onField = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errorMsg) setErrorMsg('')
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setErrorMsg('')
    setSuccessMsg('')

    const name = (form.name ?? '').trim()
    const email = (form.email ?? '').trim()
    const psw = (form.psw ?? '').trim()
    const repsw = (form.repsw ?? '').trim()

    if (mode === 'login') {
      if (!EMAIL_RE.test(email) || psw.length < 8) {
        setErrorMsg(t('Invalid Email or Password'))
        return
      }
    } else if (mode === 'reg') {
      if (!NAME_RE.test(name)) {
        setErrorMsg(t('reg_1'))
        return
      }
      if (!EMAIL_RE.test(email)) {
        setErrorMsg(t('Invalid email'))
        return
      }
      if (psw.length < 8) {
        setErrorMsg(t('reg_3'))
        return
      }
      if (repsw !== psw) {
        setErrorMsg(t('Password missmatching'))
        return
      }
    } else if (mode === 'forget' || mode === 'change_email') {
      if (!EMAIL_RE.test(email)) {
        setErrorMsg(t('Invalid email'))
        return
      }
    } else if (mode === 'reset_psw') {
      if (psw.length < 8) {
        setErrorMsg(t('reg_3'))
        return
      }
      if (repsw !== psw) {
        setErrorMsg(t('Password missmatching'))
        return
      }
    }

    setBusy(true)
    try {
      let res: Record<string, unknown>
      if (mode === 'login') {
        res = (await login({ name: email, psw: md5(psw) })) as unknown as Record<string, unknown>
      } else if (mode === 'reg') {
        res = (await register({
          name,
          email,
          psw: md5(psw),
        })) as unknown as Record<string, unknown>
      } else if (mode === 'forget') {
        res = (await requestPasswordReset(email)) as unknown as Record<string, unknown>
      } else if (mode === 'change_email') {
        res = (await requestEmailChange(email)) as unknown as Record<string, unknown>
      } else {
        res = (await resetPassword({
          uid: resetUid,
          token: resetToken,
          psw: md5(psw),
        })) as unknown as Record<string, unknown>
      }

      const code = Number(res?.code)
      const tokenVal = String(res?.token ?? res?.key ?? '')
      if (failed(res) || (mode === 'login' && !tokenVal)) {
        let msg = String(res?.message ?? '')
        if (!msg) {
          if (mode === 'login') msg = t('Invalid Email or Password')
          else if (mode === 'forget' && code === -1) msg = t('Email address does not exist!')
          else if (mode === 'reg') {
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
      const nextTarget =
        sanitizeHref(q.get('next'), { allowExternal: false, allowHash: false })?.href ?? URLS.index
      const resolvedUid = Number(res.uid ?? 0)
      const resolvedGroups = Array.isArray(res.group)
        ? (res.group as unknown[]).map(Number).filter((g) => Number.isSafeInteger(g) && g > 0)
        : Number.isSafeInteger(Number(res.group)) && Number(res.group) > 0
          ? [Number(res.group)]
          : []

      if (mode === 'login') {
        if (!Number.isSafeInteger(resolvedUid) || resolvedUid <= 1) {
          const msg = t('Invalid Email or Password')
          setErrorMsg(msg)
          toast(msg, 'error')
          return
        }
        signIn({
          uid: resolvedUid,
          key: tokenVal,
          storeKey: (res.tokenStore ?? res.storeKey) as string | undefined,
          username: String(res.username ?? email),
          groups: resolvedGroups,
        })
        navigate(nextTarget)
        return
      }

      if (mode === 'reg') {
        if (tokenVal && Number.isSafeInteger(resolvedUid) && resolvedUid > 1) {
          signIn({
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

      if (mode === 'forget') {
        const okMsg = t('Please check your email to continue')
        setSuccessMsg(okMsg)
        toast(okMsg, 'success')
        return
      }

      if (mode === 'change_email') {
        const okMsg = t('Please check your new email for activation information')
        setSuccessMsg(okMsg)
        toast(okMsg, 'success')
        return
      }

      const okMsg = t('Please login with your new password')
      setSuccessMsg(okMsg)
      toast(okMsg, 'success')
      redirectTimer.current = window.setTimeout(() => navigate(URLS.login), 2200)
    } catch {
      const msg = mode === 'login' ? t('Invalid Email or Password') : t('Operation failed')
      setErrorMsg(msg)
      toast(msg, 'error')
    } finally {
      setBusy(false)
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

  return (
    <PageShell>
      <div className="v3-auth-wrap">
        <div className="v3-auth-card">
          <div className="v3-auth-head">
            <h1>{copy.title}</h1>
            <p>{copy.sub}</p>
          </div>

          {errorMsg && <div className="clarity-notice is-error">{errorMsg}</div>}
          {successMsg && <div className="clarity-notice is-success">{successMsg}</div>}

          <form className="v3-auth-form" onSubmit={handleSubmit}>
            {mode === 'reg' && (
              <div className="v3-field">
                <label htmlFor="auth-name">{vt(lang, 'auth.page.nickname')}</label>
                <input
                  id="auth-name"
                  className="v3-input"
                  type="text"
                  name="name"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={form.name ?? ''}
                  onChange={onField}
                />
              </div>
            )}

            {(mode === 'login' || mode === 'reg' || mode === 'forget' || mode === 'change_email') && (
              <div className="v3-field">
                <label htmlFor="auth-email">
                  {mode === 'change_email' ? vt(lang, 'auth.page.newEmail') : vt(lang, 'auth.page.email')}
                </label>
                <input
                  id="auth-email"
                  className="v3-input"
                  type="email"
                  inputMode="email"
                  name="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={form.email ?? ''}
                  onChange={onField}
                />
              </div>
            )}

            {(mode === 'login' || mode === 'reg' || mode === 'reset_psw') && (
              <div className="v3-field">
                <label htmlFor="auth-psw">{vt(lang, 'auth.page.password')}</label>
                <input
                  id="auth-psw"
                  className="v3-input"
                  type="password"
                  name="psw"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={form.psw ?? ''}
                  onChange={onField}
                />
              </div>
            )}

            {(mode === 'reg' || mode === 'reset_psw') && (
              <div className="v3-field">
                <label htmlFor="auth-repsw">{vt(lang, 'auth.page.confirmPassword')}</label>
                <input
                  id="auth-repsw"
                  className="v3-input"
                  type="password"
                  name="repsw"
                  autoComplete="new-password"
                  value={form.repsw ?? ''}
                  onChange={onField}
                />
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
              {busy ? vt(lang, 'auth.page.submitting') : copy.btn}
            </button>
          </form>

          <div className="v3-auth-links">
            {mode === 'login' && (
              <>
                <Link href="/accounts/forget">{vt(lang, 'auth.page.forgotLink')}</Link>
                <Link href="/accounts/register">{vt(lang, 'auth.page.switchToReg')}</Link>
              </>
            )}
            {mode === 'reg' && (
              <Link href="/accounts/login">{vt(lang, 'auth.page.switchToLogin')}</Link>
            )}
            {(mode === 'forget' || mode === 'reset_psw') && (
              <Link href="/accounts/login">{vt(lang, 'auth.page.switchToLogin')}</Link>
            )}
            {mode === 'change_email' && (
              <BackLink
                fallback="/accounts/config/profile"
                fallbackLabel={vt(lang, 'notify.page.backProfile')}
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
