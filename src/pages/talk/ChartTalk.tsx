import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link, useRouter } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchChartTalk, saveTalk } from '../../network/pageAccount'
import { vt } from '../../utils/v3Text'

type ChartTalkState = {
  cid: number | string
  uid: number | string
  key: string
}

const EMPTY: ChartTalkState = { cid: 0, uid: 0, key: '' }

const unwrap = (res: unknown): Record<string, unknown> => {
  if (!res || typeof res !== 'object') return {}
  const d = (res as { data?: unknown }).data
  return (d && typeof d === 'object' ? d : res) as Record<string, unknown>
}

export default function ChartTalk() {
  const { lang } = useI18n()
  const { isLoggedIn, openAuth } = useAuth()
  const { navigate } = useRouter()
  const { toast } = useToast()
  const [sp] = useSearchParams()
  const rawCid = sp.get('cid') ?? ''
  const validCid = /^\d+$/.test(rawCid) && Number(rawCid) > 0 ? Number(rawCid) : 0
  const cid = String(validCid)

  useEffect(() => {
    document.title = `${vt(lang, 'talk.chart.title')} · Malody V`
  }, [lang])

  const { data } = useLoad<ChartTalkState>(
    async () => {
      if (!isLoggedIn || validCid <= 0) return EMPTY
      const res = await fetchChartTalk(cid)
      const d = unwrap(res)
      return {
        cid: (d.cid as number | string | undefined) ?? cid,
        uid: (d.uid as number | string | undefined) ?? 0,
        key: String(d.key ?? ''),
      }
    },
    [cid, validCid, isLoggedIn],
    EMPTY,
  )

  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const content = text.trim()
    if (!isLoggedIn || validCid <= 0 || !content || submitting) return
    setSubmitting(true)
    try {
      const target = /^\d+$/.test(String(data.cid)) && Number(data.cid) > 0 ? String(data.cid) : cid
      await saveTalk({ key: `chart_${target}`, content })
      toast(vt(lang, 'talk.chart.submitted'), 'success')
      navigate(`/chart/${target}`)
    } catch {
      toast(vt(lang, 'talk.chart.failed'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const targetCid =
    /^\d+$/.test(String(data.cid)) && Number(data.cid) > 0 ? String(data.cid) : cid

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={validCid > 0 ? `/chart/${targetCid}` : '/page/all/chart'}
            fallbackLabel={vt(lang, 'talk.chart.back')}
          />
        </div>
        <h1>{vt(lang, 'talk.chart.title')}</h1>
        {validCid > 0 && <p className="page-head-sub">{vt(lang, 'talk.chart.sub', { cid: targetCid })}</p>}
      </section>

      <section className="section-block">
        {!isLoggedIn ? (
          <div className="empty-state">
            <p>{vt(lang, 'talk.chart.failed')}</p>
            <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
              {vt(lang, 'auth.page.loginBtn')}
            </button>
          </div>
        ) : (
          <form className="v3-composer-sheet" onSubmit={handleSubmit}>
            <textarea
              className="v3-composer-textarea"
              rows={8}
              value={text}
              placeholder={vt(lang, 'talk.chart.placeholder')}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="v3-composer-foot">
              <Link href={validCid > 0 ? `/chart/${targetCid}` : '/page/all/chart'} className="btn-white btn-sm">
                {vt(lang, 'talk.thread.cancel')}
              </Link>
              <button
                type="submit"
                className="btn-ink btn-sm"
                disabled={submitting || validCid <= 0 || !text.trim()}
              >
                {vt(lang, 'talk.chart.submit')}
              </button>
            </div>
          </form>
        )}
      </section>
    </PageShell>
  )
}
