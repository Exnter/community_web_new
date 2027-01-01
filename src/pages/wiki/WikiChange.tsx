import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageShell } from '../../components/PageShell'
import { Link } from '../../context/RouterContext'
import BackLink from '../../components/BackLink'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import { useLoad } from '../../lib/useLoad'
import { fetchWikiChange, fetchWikiBackup, saveWikiBackup } from '../../network/pageWeb'
import { isEditor } from '../../utils/auth'
import { avatarUidUrl } from '../../utils/formatters'
import { num } from '../../utils/data'
import { listOf } from '../../utils/response'
import { vt } from '../../utils/v3Text'
import { localizePlayerActivity } from '../../utils/serverText'
import AvatarImage from '../../components/AvatarImage'
import { changeKeyOf, nameOf, uidOf, type ChangeItem } from './wikiChangeModel'

type Tab = 'changes' | 'backup'
const FALLBACK: ChangeItem[] = []

export default function WikiChange() {
  const { lang, t } = useI18n()
  const { isLoggedIn, groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const [sp, setSp] = useSearchParams()
  const rawPid = sp.get('pid') ?? '0'
  const pid = /^\d+$/.test(rawPid) ? rawPid : '0'
  const canManageBackup = isLoggedIn && isEditor(groups)
  const [tab, setTab] = useState<Tab>('changes')
  const [backupContent, setBackupContent] = useState('')
  const [busy, setBusy] = useState(false)

  const activeTab: Tab = canManageBackup ? tab : 'changes'

  useEffect(() => {
    document.title = `${vt(lang, 'wikiChange.title')} · Malody V`
  }, [lang])

  const { data, loading } = useLoad<ChangeItem[]>(
    async () => listOf<ChangeItem>(await fetchWikiChange(pid), ['content', 'items', 'list']),
    [pid],
    FALLBACK,
  )

  const items = data ?? []

  const readBackup = async () => {
    if (!canManageBackup) return
    setBusy(true)
    try {
      const resp: any = await fetchWikiBackup(pid)
      setBackupContent(String(resp?.data?.content ?? resp?.content ?? resp?.data ?? ''))
      toast(vt(lang, 'wikiChange.backupLoaded'))
    } catch {
      toast(vt(lang, 'wikiChange.backupReadFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const writeBackup = async () => {
    if (!canManageBackup) return
    const ok = await confirm({
      title: t('Backup'),
      message: vt(lang, 'wikiChange.recoverConfirm'),
      confirmLabel: t('Confirm'),
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await saveWikiBackup(pid, backupContent)
      toast(vt(lang, 'wikiChange.recoverSuccess'), 'success')
    } catch {
      toast(vt(lang, 'wikiChange.recoverFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const numericPid = num(pid, 0)

  return (
    <PageShell>
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={numericPid > 0 ? `/wiki/${numericPid}` : '/page/latest'}
            fallbackLabel={vt(lang, 'wikiChange.backPage')}
          />
        </div>

        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'wikiChange.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'wikiChange.sub')}</p>
          </div>
        </div>

        <div className="v3-toolbar">
          <div className="v3-chip-row">
            <button
              type="button"
              className="chip"
              aria-pressed={activeTab === 'changes'}
              onClick={() => setTab('changes')}
            >
              {vt(lang, 'wikiChange.tabChanges')}
            </button>
            {canManageBackup && (
              <button
                type="button"
                className="chip"
                aria-pressed={activeTab === 'backup'}
                onClick={() => setTab('backup')}
              >
                {t('Backup')}
              </button>
            )}
          </div>

          <input
            className="v3-input num"
            style={{ maxInlineSize: 160, blockSize: 32, fontSize: 13 }}
            type="text"
            inputMode="numeric"
            value={pid}
            placeholder="PID"
            onChange={(e) => setSp({ pid: e.target.value.replace(/\D+/g, '') || '0' })}
          />
        </div>
      </section>

      <section className="section-block">
        {activeTab === 'changes' ? (
          loading ? (
            <div className="v3-list-sheet" aria-busy="true">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="v3-row-card">
                  <div className="skel-block" style={{ inlineSize: '55%', blockSize: 15 }} />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <p>{t('No Active Edit')}</p>
            </div>
          ) : (
            <div className="v3-list-sheet">
              {items.map((it, i) => {
                const editorUid = num(uidOf(it), 0)
                const editorName = nameOf(it) || 'Editor'
                const rawMsg = String(it.msg || '').trim()
                const strippedMsg =
                  editorName && rawMsg.startsWith(`${editorName} `)
                    ? rawMsg.slice(editorName.length).trimStart()
                    : rawMsg
                const displayMsg = localizePlayerActivity(lang, strippedMsg)
                return (
                  <div className="v3-row-card" key={changeKeyOf(it, i)}>
                    <AvatarImage
                      src={avatarUidUrl(editorUid)}
                      seed={editorUid || editorName}
                      ringUid={editorUid}
                      showRing
                      alt={editorName}
                      width={34}
                      height={34}
                      className="avatar-img"
                    />
                    <div className="v3-row-main">
                      <div className="v3-row-title">
                        <Link
                          href={editorUid > 0 ? `/accounts/user/${editorUid}` : '#'}
                          style={{ color: 'var(--ink-900)', textDecoration: 'none' }}
                        >
                          <strong>{editorName}</strong>
                        </Link>
                        <span style={{ color: 'var(--ink-700)' }}>{displayMsg}</span>
                      </div>
                    </div>
                    <span className="v3-row-sub num">{it.create_time_str || '—'}</span>
                  </div>
                )
              })}
            </div>
          )
        ) : (
          <div className="v3-editor-sheet">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14, color: 'var(--ink-900)' }}>{t('Backup')} · #{pid}</strong>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-white btn-sm" disabled={busy} onClick={() => void readBackup()}>
                  {vt(lang, 'wikiChange.readBackup')}
                </button>
                <button type="button" className="btn-ink btn-sm" disabled={busy} onClick={() => void writeBackup()}>
                  {vt(lang, 'wikiChange.recoverBackup')}
                </button>
              </div>
            </div>
            <textarea
              className="v3-code-editor"
              value={backupContent}
              onChange={(e) => setBackupContent(e.target.value)}
            />
          </div>
        )}
      </section>
    </PageShell>
  )
}
