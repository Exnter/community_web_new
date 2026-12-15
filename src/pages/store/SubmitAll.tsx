import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchSubmissionPage } from '../../network/pageContent'
import { coverUrl, modeLabel } from '../../utils/formatters'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { MODE_OPTIONS } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import ModeIcon from '../../components/ModeIcon'

type SubmissionRow = {
  chart?: Record<string, any>
  status?: number | string | Record<string, any>
}

type SubmissionData = { items: SubmissionRow[]; total: number }

export default function SubmitAll() {
  const { lang, t } = useI18n()
  const [page, setPage] = useState(1)
  const [mode, setMode] = useState(-1)
  const [status, setStatus] = useState(0)
  const modeRowRef = useRef<HTMLDivElement>(null)
  const [modeScrollCue, setModeScrollCue] = useState({ left: false, right: false })

  useEffect(() => {
    const el = modeRowRef.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 4
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
      setModeScrollCue((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      )
    }
    update()
    const raf = window.requestAnimationFrame(update)
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => {
      window.cancelAnimationFrame(raf)
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      ro?.disconnect()
    }
  }, [lang])

  const modeCueClass = [
    modeScrollCue.left ? 'has-scroll-left' : '',
    modeScrollCue.right ? 'has-scroll-right' : '',
  ]
    .filter(Boolean)
    .join(' ')

  useEffect(() => {
    document.title = `${vt(lang, 'submitAll.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<SubmissionData>(
    async () => {
      const d = payloadOf(await fetchSubmissionPage(page))
      return {
        items: asArray<SubmissionRow>(d.items ?? d.list ?? d),
        total: Math.max(1, num(d.total, 1)),
      }
    },
    [page],
    { items: [] as SubmissionRow[], total: 1 },
  )

  const visible = data.items.filter((row) => {
    const m: Record<string, any> = row.chart ?? row
    if (mode >= 0 && num(m.mode, -1) !== mode) return false
    if (status === 1 && num(row.status, 0) !== 1) return false
    return true
  })

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'submitAll.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'submitAll.sub')}</p>
          </div>
        </div>

        <div className="v3-toolbar">
          <div
            ref={modeRowRef}
            className={`v3-chip-row${modeCueClass ? ` ${modeCueClass}` : ''}`}
          >
            <button
              type="button"
              className="chip"
              aria-pressed={mode === -1}
              onClick={() => {
                setMode(-1)
                setPage(1)
              }}
            >
              {t('All')}
            </button>
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className="chip"
                aria-pressed={mode === m.value}
                onClick={() => {
                  setMode(m.value)
                  setPage(1)
                }}
              >
                <ModeIcon mode={m.value} size={14} />
                {t(m.key)}
              </button>
            ))}
          </div>

          <div className="v3-chip-row">
            <button
              type="button"
              className="chip"
              aria-pressed={status === 0}
              onClick={() => {
                setStatus(0)
                setPage(1)
              }}
            >
              {t('All')}
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={status === 1}
              onClick={() => {
                setStatus(1)
                setPage(1)
              }}
            >
              {t('Submitted')}
            </button>
          </div>
        </div>
      </section>

      <section className="section-block">
        {loading ? (
          <div className="v3-daily-grid" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="v3-daily-card">
                <div className="skel-block" style={{ inlineSize: 72, blockSize: 72, borderRadius: 12 }} />
                <div className="v3-daily-body">
                  <div className="skel-block" style={{ inlineSize: '65%', blockSize: 15 }} />
                  <div className="skel-block" style={{ inlineSize: '42%', blockSize: 12 }} />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="empty-state">
            <p>{vt(lang, 'submitAll.empty')}</p>
          </div>
        ) : (
          <div className="v3-daily-grid">
            {visible.map((row, idx) => {
              const m: Record<string, any> = row.chart ?? row
              const cid = num(m.id ?? m.cid, 0)
              const modeId = num(m.mode, 0)
              const cover = String(m.cover ?? m.song?.cover_url ?? m.song?.cover ?? '')
              const title = String(m.title ?? m.song?.title ?? `Chart #${cid}`)
              const version = String(m.version ?? m.display_version ?? '')

              const cardInner = (
                <>
                  <img
                    className="v3-daily-cover"
                    src={coverUrl(cover)}
                    alt={title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="v3-daily-body">
                    <div className="v3-daily-title">{title}</div>
                    <div className="v3-daily-meta">
                      <span className="pill-tag">
                        <ModeIcon mode={modeId} size={12} />
                        {modeLabel(modeId)}
                      </span>
                      {version && <span>{version}</span>}
                    </div>
                  </div>
                </>
              )
              return cid > 0 ? (
                <Link href={`/chart/${cid}`} className="v3-daily-card" key={`${cid}-${idx}`}>
                  {cardInner}
                </Link>
              ) : (
                <article className="v3-daily-card" key={`submit-${idx}`}>
                  {cardInner}
                </article>
              )
            })}
          </div>
        )}

        {data.total > 1 && !loading && (
          <div className="v3-pager">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {vt(lang, 'talk.inbox.prev')}
            </button>
            <span className="v3-pager-info num">
              {page} / {data.total}
            </span>
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={page >= data.total}
              onClick={() => setPage((p) => Math.min(data.total, p + 1))}
            >
              {vt(lang, 'talk.inbox.next')}
            </button>
          </div>
        )}
      </section>
    </PageShell>
  )
}
