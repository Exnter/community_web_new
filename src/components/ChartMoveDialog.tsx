import { useEffect, useState, type FormEvent } from 'react'
import { BizError, fetchSongInfo, getSession, type RespSongInfo } from '../network/api'
import { operateWikiPage } from '../network/pageWeb'
import { useI18n } from '../i18n'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { coverUrl } from '../utils/formatters'
import { getOrgParam } from '../utils/locale'
import { parseTargetSongId } from '../utils/security'
import { ct } from '../utils/clarityText'
import { vt } from '../utils/v3Text'
import ClarityDialog from './ClarityDialog'

export { parseTargetSongId }

export type ChartMoveDialogProps = {
  open: boolean
  onClose: () => void
  chartId: number
  chartLabel: string
  currentSid?: number
  currentSongTitle?: string
  onMoved?: (newSid: number) => void
}

export function ChartMoveDialog({
  open,
  onClose,
  chartId,
  chartLabel,
  currentSid,
  currentSongTitle,
  onMoved,
}: ChartMoveDialogProps) {
  const { lang } = useI18n()
  const { openAuth } = useAuth()
  const { toast } = useToast()

  const [rawInput, setRawInput] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [targetSong, setTargetSong] = useState<RespSongInfo | undefined>()
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  useEffect(() => {
    if (!open) return
    setRawInput('')
    setLookingUp(false)
    setLookupError('')
    setTargetSong(undefined)
    setSubmitError('')
  }, [open, chartId])

  const parsedSid = parseTargetSongId(rawInput)
  const isSameSong = Boolean(parsedSid && currentSid && parsedSid === currentSid)

  useEffect(() => {
    if (!open) return
    setSubmitError('')
    const trimmed = rawInput.trim()
    if (!trimmed) {
      setTargetSong(undefined)
      setLookupError('')
      setLookingUp(false)
      return
    }
    if (!parsedSid) {
      setTargetSong(undefined)
      setLookupError(vt(lang, 'chart.action.moveInvalid'))
      setLookingUp(false)
      return
    }
    if (isSameSong) {
      setTargetSong(undefined)
      setLookupError(vt(lang, 'chart.action.moveSameSong'))
      setLookingUp(false)
      return
    }

    let cancelled = false
    setLookingUp(true)
    setLookupError('')
    setTargetSong(undefined)

    const timer = window.setTimeout(() => {
      fetchSongInfo({ sid: parsedSid, org: getOrgParam(lang) })
        .then((resp) => {
          if (cancelled) return
          const songTitle = (resp.titleOrg || resp.title || '').trim()
          if (resp.code !== 0 || !resp.sid || !songTitle) {
            setLookupError(vt(lang, 'chart.action.moveNotFound'))
            setTargetSong(undefined)
            return
          }
          setTargetSong(resp)
        })
        .catch(() => {
          if (!cancelled) {
            setLookupError(vt(lang, 'chart.action.moveNotFound'))
            setTargetSong(undefined)
          }
        })
        .finally(() => {
          if (!cancelled) setLookingUp(false)
        })
    }, 260)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, rawInput, parsedSid, isSameSong, lang])

  const canSubmit = Boolean(
    parsedSid &&
      !isSameSong &&
      targetSong &&
      Number(targetSong.sid) === parsedSid &&
      !lookingUp &&
      !submitting,
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit || !parsedSid) return
    setSubmitError('')

    const session = getSession()
    if (!session || session.uid === 1) {
      openAuth('signin')
      return
    }

    setSubmitting(true)
    try {
      const resp = await operateWikiPage('merge', {
        key: `chart_${chartId}`,
        new_song: parsedSid,
      })
      if (resp && typeof resp.code === 'number' && resp.code < 0) {
        setSubmitError(String(resp.message || vt(lang, 'chart.action.moveFailed')))
        return
      }
      toast(vt(lang, 'chart.action.moveOk', { sid: parsedSid }), 'success')
      onClose()
      onMoved?.(parsedSid)
    } catch (err) {
      if (err instanceof BizError && err.code === -1000) {
        openAuth('signin')
        return
      }
      setSubmitError(
        err instanceof Error && err.message ? err.message : vt(lang, 'chart.action.moveFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ClarityDialog open={open} onClose={onClose} ariaLabel={vt(lang, 'chart.action.moveTitle')}>
      <div className="dlg-head">
        <h2>{vt(lang, 'chart.action.moveTitle')}</h2>
        <button
          type="button"
          className="circle-pill dlg-close-btn"
          onClick={onClose}
          aria-label={ct(lang, 'common.close')}
        >
          ✕
        </button>
      </div>
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dlg-body">
          <p className="dlg-msg">{vt(lang, 'chart.action.moveDesc')}</p>

          <div className="chart-move-current">
            <span>{vt(lang, 'chart.action.moveCurrent')}</span>
            <strong title={currentSongTitle || chartLabel}>
              {currentSid ? `s${currentSid}` : '—'}
              {currentSongTitle ? ` · ${currentSongTitle}` : ''}
            </strong>
          </div>

          <div className="v3-field">
            <label htmlFor="chart-move-sid-input">{vt(lang, 'chart.action.moveTargetLabel')}</label>
            <input
              id="chart-move-sid-input"
              className="v3-input mono"
              type="text"
              autoFocus
              value={rawInput}
              placeholder={vt(lang, 'chart.action.moveTargetPlaceholder')}
              onChange={(e) => setRawInput(e.target.value)}
            />
          </div>

          {lookingUp && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--ink-500)' }}>
              <span className="loading-spinner" aria-hidden="true" />
              <span>{vt(lang, 'chart.action.moveChecking')}</span>
            </div>
          )}

          {targetSong && !lookingUp && (
            <div className="chart-move-preview">
              <img
                src={coverUrl(targetSong.cover)}
                alt={targetSong.titleOrg || targetSong.title}
                referrerPolicy="no-referrer"
              />
              <div className="chart-move-preview-meta">
                <strong>{targetSong.titleOrg || targetSong.title}</strong>
                <span>
                  {targetSong.artistOrg || targetSong.artist} · s{targetSong.sid}
                  {targetSong.bpm ? ` · ${targetSong.bpm} BPM` : ''}
                </span>
              </div>
            </div>
          )}

          {(lookupError || submitError) && (
            <p className="dlg-err">{submitError || lookupError}</p>
          )}
        </div>

        <div className="dlg-foot">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={submitting}>
            {ct(lang, 'common.cancel')}
          </button>
          <button type="submit" className="btn-ink" disabled={!canSubmit}>
            {submitting && <span className="loading-spinner" aria-hidden="true" />}
            {submitting ? vt(lang, 'chart.action.moving') : vt(lang, 'chart.action.moveConfirm')}
          </button>
        </div>
      </form>
    </ClarityDialog>
  )
}

export default ChartMoveDialog
