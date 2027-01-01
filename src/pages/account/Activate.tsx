import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { activateAccount, confirmEmail } from '../../network/pageAccount'
import { vt } from '../../utils/v3Text'

const safeDecode = (raw: string): string => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

// Short-lived deduplication for one-time token redemptions across React StrictMode double-effects.
// Entries are evicted shortly after settlement (and immediately on network failure) so tokens are
// never retained indefinitely in memory and transient network failures remain retryable.
const REDEMPTION_DEDUPE_MS = 2500
const redemptionPromises = new Map<string, Promise<boolean>>()

const redeemOnce = (kind: 'activate' | 'confirm_email', key: string): Promise<boolean> => {
  const cacheKey = `${kind}:${key}`
  const existing = redemptionPromises.get(cacheKey)
  if (existing) return existing
  let settledByNetworkError = false
  const promise = (async () => {
    try {
      const res = kind === 'confirm_email' ? await confirmEmail(key) : await activateAccount(key)
      return typeof res === 'object' && res !== null && res.code !== undefined && Number(res.code) === 0
    } catch {
      settledByNetworkError = true
      return false
    }
  })()
  redemptionPromises.set(cacheKey, promise)
  void promise.finally(() => {
    if (settledByNetworkError || typeof window === 'undefined') {
      if (redemptionPromises.get(cacheKey) === promise) {
        redemptionPromises.delete(cacheKey)
      }
      return
    }
    window.setTimeout(() => {
      if (redemptionPromises.get(cacheKey) === promise) {
        redemptionPromises.delete(cacheKey)
      }
    }, REDEMPTION_DEDUPE_MS)
  })
  return promise
}

export default function Activate() {
  const { lang } = useI18n()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const segs = pathname.split('/').filter(Boolean).map((s) => safeDecode(s))
  const lowerSegs = segs.map((s) => s.toLowerCase())
  const kind: 'activate' | 'confirm_email' =
    lowerSegs[0] === 'accounts' && lowerSegs[1] === 'confirm_email' ? 'confirm_email' : 'activate'
  const rawKey =
    lowerSegs[0] === 'accounts' && (lowerSegs[1] === 'activate' || lowerSegs[1] === 'confirm_email') && segs[2]
      ? segs[2].trim()
      : ''

  const [captured, setCaptured] = useState(() => ({ kind, key: rawKey }))
  const [loading, setLoading] = useState(() => Boolean(rawKey))
  const [ok, setOk] = useState(false)

  useEffect(() => {
    document.title = `${vt(lang, 'activate.title')} · Malody V`
  }, [lang])

  useEffect(() => {
    if (rawKey) {
      setCaptured((prev) => (prev.kind === kind && prev.key === rawKey ? prev : { kind, key: rawKey }))
      navigate(`/accounts/${kind}`, { replace: true })
    } else if (captured.kind !== kind) {
      setCaptured({ kind, key: '' })
    }
  }, [kind, rawKey, captured.kind, navigate])

  useEffect(() => {
    if (!captured.key) {
      setLoading(false)
      setOk(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setOk(false)
    redeemOnce(captured.kind, captured.key).then((result) => {
      if (cancelled) return
      setOk(result)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [captured.key, captured.kind])

  return (
    <PageShell>
      <div className="v3-status-wrap">
        <span className="v3-status-code">
          {loading ? 'VERIFY' : ok ? 'OK' : 'INVALID'}
        </span>
        <h1>{vt(lang, 'activate.title')}</h1>
        <p>
          {loading
            ? vt(lang, 'activate.loading')
            : ok
              ? vt(lang, captured.kind === 'confirm_email' ? 'activate.emailOk' : 'activate.accountOk')
              : vt(lang, 'activate.failed')}
        </p>
        {!loading && (
          <div className="v3-status-actions">
            <Link href="/accounts/login" className="btn-ink btn-sm">
              {vt(lang, 'activate.goLogin')}
            </Link>
            <Link href="/" className="btn-white btn-sm">
              {vt(lang, 'activate.goHome')}
            </Link>
          </div>
        )}
      </div>
    </PageShell>
  )
}
