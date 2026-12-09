import { useMemo, useState, type FormEvent } from 'react'
import {
  grantPlayerLabels,
  grantPlayerRings,
  revokePlayerLabels,
  revokePlayerRings,
} from '../network/api'
import { useAuth } from '../context/AuthContext'
import { useDialog } from '../context/DialogContext'
import { useToast } from '../context/ToastContext'
import { isOrgMember } from '../utils/auth'

type GrantType = 'label' | 'ring'

const GRANT_CONFIG: Record<
  GrantType,
  {
    title: string
    itemMin: number
    itemMax: number
    placeholder: string
    itemLabel: string
    submitLabel: string
    successName: string
  }
> = {
  label: {
    title: '奖状管理',
    itemMin: 1000,
    itemMax: 3000,
    placeholder: '1000',
    itemLabel: '奖状 ID（item）',
    submitLabel: '发放奖状',
    successName: '奖状',
  },
  ring: {
    title: '头像框管理',
    itemMin: 0,
    itemMax: 1000,
    placeholder: '0',
    itemLabel: '头像框 ID（item）',
    submitLabel: '发放头像框',
    successName: '头像框',
  },
}

export function EmiriaPage() {
  const { groups } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const canManage = useMemo(() => isOrgMember(groups), [groups])
  const [serverDenied, setServerDenied] = useState(false)
  const [grantType, setGrantType] = useState<GrantType>('label')
  const [uids, setUids] = useState('')
  const [item, setItem] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const cfg = GRANT_CONFIG[grantType]
  const showNotFound = !canManage || serverDenied

  if (showNotFound) {
    return (
      <section className="page-head" style={{ paddingBlock: 64, alignItems: 'center', textAlign: 'center' }}>
        <h1 className="mono" style={{ fontSize: 56 }}>404</h1>
      </section>
    )
  }

  const executeAction = async (action: 'grant' | 'revoke') => {
    if (submitting) return
    setMessage('')
    setError('')

    const cleanUids = uids.trim()
    const cleanItem = item.trim()
    const itemId = Number(cleanItem)

    if (
      !cleanUids ||
      cleanItem === '' ||
      !Number.isFinite(itemId) ||
      itemId < cfg.itemMin ||
      itemId > cfg.itemMax
    ) {
      setError('参数错误或发放失败')
      return
    }

    setSubmitting(true)
    try {
      const payload = { uids: cleanUids, item: itemId }
      const resp =
        grantType === 'label'
          ? action === 'grant'
            ? await grantPlayerLabels(payload)
            : await revokePlayerLabels(payload)
          : action === 'grant'
            ? await grantPlayerRings(payload)
            : await revokePlayerRings(payload)

      if (resp.code === -404) {
        setServerDenied(true)
        return
      }
      if (resp.code === -2) {
        setError('存在无效 uid（目标玩家不存在）')
        return
      }
      if (resp.code !== 0) {
        setError('参数错误或发放失败')
        return
      }
      const actionLabel = action === 'grant' ? '发放成功' : '撤销成功'
      const countText = resp.count ? `，共 ${resp.count} 个玩家` : ''
      const msg = `${cfg.successName}${actionLabel}${countText}`
      setMessage(msg)
      toast(msg, 'success')
    } catch (err) {
      console.error(err)
      if (err instanceof Error && err.message.includes('404')) {
        setServerDenied(true)
      } else {
        setError('请求失败，请稍后再试')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleGrant = (e: FormEvent) => {
    e.preventDefault()
    executeAction('grant')
  }

  const handleRevoke = async () => {
    const ok = await confirm({
      title: '确认撤销',
      message: '确认撤销这些发放记录吗？',
      confirmLabel: '确认撤销',
      cancelLabel: '取消',
      danger: true,
    })
    if (!ok) return
    executeAction('revoke')
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{cfg.title}</h1>
            <p className="page-head-sub">
              ID 范围：{cfg.itemMin} – {cfg.itemMax}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="chip"
              aria-pressed={grantType === 'label'}
              onClick={() => {
                setGrantType('label')
                setItem('')
                setMessage('')
                setError('')
              }}
            >
              奖状管理
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={grantType === 'ring'}
              onClick={() => {
                setGrantType('ring')
                setItem('')
                setMessage('')
                setError('')
              }}
            >
              头像框管理
            </button>
          </div>
        </div>
      </section>

      <section className="section-block" style={{ maxInlineSize: 640 }}>
        <form className="surface-sheet form-stack" onSubmit={handleGrant}>
          <label className="form-field">
            <span className="form-label">目标玩家 UID 列表</span>
            <textarea
              className="clarity-textarea mono"
              value={uids}
              placeholder="多个 UID 用逗号或换行分隔…"
              disabled={submitting}
              onChange={(e) => setUids(e.target.value)}
              rows={4}
            />
          </label>

          <label className="form-field">
            <span className="form-label">{cfg.itemLabel}</span>
            <input
              className="dlg-input mono"
              type="number"
              min={cfg.itemMin}
              max={cfg.itemMax}
              placeholder={cfg.placeholder}
              value={item}
              disabled={submitting}
              onChange={(e) => setItem(e.target.value)}
            />
          </label>

          {error && <p className="dlg-err">{error}</p>}
          {message && <p className="dlg-ok">{message}</p>}

          <div className="form-actions">
            <button
              type="button"
              className="btn-danger-soft"
              disabled={submitting}
              onClick={handleRevoke}
            >
              撤销发放
            </button>
            <button type="submit" className="btn-ink" disabled={submitting}>
              {cfg.submitLabel}
            </button>
          </div>
        </form>
      </section>
    </>
  )
}

export default EmiriaPage
