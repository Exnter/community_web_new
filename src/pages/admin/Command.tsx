import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { PageShell } from '../../components/PageShell'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useI18n } from '../../i18n'
import Error404 from '../errors/Error404'
import { useLoad } from '../../lib/useLoad'
import { execCommand, fetchCommandAccess } from '../../network/api'
import { vt } from '../../utils/v3Text'

const ERROR_MSG_KEY: Record<number, string> = {
  '-1': 'common.paramsError',
  '-2': 'common.paramsError',
  '-3': 'common.permissionDenied',
  '-4': 'common.permissionDenied',
  '-1000': 'common.loginAgain',
}

type LineKind = 'cmd' | 'res' | 'err'
type RecordLine = { id: number; text: string; kind: LineKind }

export default function Command() {
  const { lang, t } = useI18n()
  const { isLoggedIn, uid } = useAuth()
  const { toast } = useToast()
  // 融合页面 /emiri/command 同时承接管理员 (/lolicon/command) 与社区组 (/lolicon/judgement:
  // Admin G2 / Publisher G3 / Assistant G8 / Organizer G9)。权限完全交由服务端
  // GET /api/emiria/command/access 裁决，不在前端按 isAdmin 预拦截。
  const [input, setInput] = useState('')
  const [isMultiline, setIsMultiline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<RecordLine[]>([
    { id: 1, text: 'Ready. Type (+/-)command:param,param', kind: 'res' },
  ])
  const [cmdHistory, setCmdHistory] = useState<string[]>([])
  const histIdxRef = useRef(-1)
  const draftBackupRef = useRef('')
  const seq = useRef(10)
  const inFlight = useRef(false)
  const logRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const { data: allowed, loading } = useLoad<boolean>(
    async () => {
      if (!isLoggedIn) return false
      return (await fetchCommandAccess()).data?.allowed === true
    },
    [isLoggedIn, uid],
    false,
  )

  useEffect(() => {
    if (allowed) {
      document.title = `${vt(lang, 'admin.command.title')} · Malody V`
    }
  }, [lang, allowed])

  // Auto-resize command textarea as content grows
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextH = Math.min(el.scrollHeight, 168)
    el.style.height = `${Math.max(26, nextH)}px`
    setIsMultiline(nextH > 34 || input.includes('\n'))
  }, [input])

  // Auto-scroll terminal log to bottom on new output
  useEffect(() => {
    const el = logRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [lines])

  const append = useCallback((items: { text: string; kind: LineKind }[]) => {
    if (items.length === 0) return
    const base = seq.current
    seq.current += items.length
    setLines((prev) => [
      ...prev,
      ...items.map((item, i) => ({ ...item, id: base + i })),
    ])
  }, [])

  const setInputAndCaret = (nextVal: string, caretPos?: number) => {
    setInput(nextVal)
    if (caretPos !== undefined) {
      window.requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        const pos = Math.max(0, Math.min(nextVal.length, caretPos))
        el.setSelectionRange(pos, pos)
      })
    }
  }

  const runCommand = async () => {
    const cmd = input.trim()
    if (!cmd || inFlight.current) return

    setCmdHistory((prev) => (prev[prev.length - 1] === cmd ? prev : [...prev.slice(-99), cmd]))
    histIdxRef.current = -1
    draftBackupRef.current = ''
    setInput('')

    if (cmd.toLowerCase() === 'clear') {
      setLines([])
      return
    }

    inFlight.current = true
    setBusy(true)
    append([{ text: `$ ${cmd}`, kind: 'cmd' }])
    try {
      const raw: unknown = await execCommand(cmd)
      if (typeof raw === 'string') {
        toast(vt(lang, 'common.unexpectedResponse'), 'error')
        append([{ text: raw.length > 0 ? raw : vt(lang, 'common.emptyResponse'), kind: 'err' }])
        return
      }
      const res = (raw ?? {}) as { code?: number; data?: string }
      const code = res.code ?? 0
      if (code < 0) {
        toast(vt(lang, ERROR_MSG_KEY[code] ?? 'common.tryAgainLater'), 'error')
        append([{ text: `Error ${code}`, kind: 'err' }])
        return
      }
      const rows = String(res.data ?? '').split('\n').filter((line) => line.length > 0)
      append(
        rows.length > 0
          ? rows.map((text) => ({ text, kind: 'res' as LineKind }))
          : [{ text: vt(lang, 'common.done'), kind: 'res' }],
      )
    } catch {
      toast(vt(lang, 'common.tryAgainLater'), 'error')
      append([{ text: vt(lang, 'common.requestFailed'), kind: 'err' }])
    } finally {
      inFlight.current = false
      setBusy(false)
      window.requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void runCommand()
  }

  const navigateHistory = (dir: -1 | 1) => {
    if (cmdHistory.length === 0) return
    if (dir === -1) {
      if (histIdxRef.current === -1) {
        draftBackupRef.current = input
        histIdxRef.current = cmdHistory.length - 1
      } else if (histIdxRef.current > 0) {
        histIdxRef.current -= 1
      }
      const target = cmdHistory[histIdxRef.current] ?? ''
      setInputAndCaret(target, target.length)
    } else {
      if (histIdxRef.current === -1) return
      if (histIdxRef.current < cmdHistory.length - 1) {
        histIdxRef.current += 1
        const target = cmdHistory[histIdxRef.current] ?? ''
        setInputAndCaret(target, target.length)
      } else {
        histIdxRef.current = -1
        const restored = draftBackupRef.current
        setInputAndCaret(restored, restored.length)
      }
    }
  }

  // Linux / GNU Readline terminal keyboard shortcuts
  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    const val = input

    // Enter executes command; Shift+Enter inserts newline
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      void runCommand()
      return
    }

    // History navigation: ArrowUp (when on first line) / ArrowDown (when on last line)
    if (e.key === 'ArrowUp' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const beforeCursor = val.slice(0, start)
      if (!beforeCursor.includes('\n')) {
        e.preventDefault()
        navigateHistory(-1)
      }
      return
    }
    if (e.key === 'ArrowDown' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const afterCursor = val.slice(end)
      if (!afterCursor.includes('\n')) {
        e.preventDefault()
        navigateHistory(1)
      }
      return
    }

    // Ctrl+* Linux / Readline bindings (do not hijack Meta/Cmd shortcuts on macOS)
    if (e.ctrlKey && !e.metaKey && !e.altKey) {
      const key = e.key.toLowerCase()

      // Ctrl+L: Clear terminal screen
      if (key === 'l') {
        e.preventDefault()
        setLines([])
        return
      }

      // Ctrl+C: Abort current command line (preserve normal copy when text is selected)
      if (key === 'c' && start === end) {
        e.preventDefault()
        append([{ text: `$ ${val}^C`, kind: 'err' }])
        histIdxRef.current = -1
        draftBackupRef.current = ''
        setInput('')
        return
      }

      // Ctrl+P / Ctrl+N: Previous / next command history
      if (key === 'p') {
        e.preventDefault()
        navigateHistory(-1)
        return
      }
      if (key === 'n') {
        e.preventDefault()
        navigateHistory(1)
        return
      }

      // Ctrl+A: Jump to beginning of current line
      if (key === 'a') {
        e.preventDefault()
        const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1
        el.setSelectionRange(lineStart, lineStart)
        return
      }

      // Ctrl+E: Jump to end of current line
      if (key === 'e') {
        e.preventDefault()
        const nl = val.indexOf('\n', end)
        const lineEnd = nl === -1 ? val.length : nl
        el.setSelectionRange(lineEnd, lineEnd)
        return
      }

      // Ctrl+U: Kill from cursor back to start of current line
      if (key === 'u') {
        e.preventDefault()
        const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1
        const nextVal = val.slice(0, lineStart) + val.slice(end)
        setInputAndCaret(nextVal, lineStart)
        return
      }

      // Ctrl+K: Kill from cursor to end of current line
      if (key === 'k') {
        e.preventDefault()
        const nl = val.indexOf('\n', end)
        const lineEnd = nl === -1 ? val.length : nl
        const nextVal = val.slice(0, start) + val.slice(lineEnd)
        setInputAndCaret(nextVal, start)
        return
      }

      // Ctrl+W: Delete previous word before cursor
      if (key === 'w') {
        e.preventDefault()
        const left = val.slice(0, start)
        const trimmed = left.replace(/[^\s]+\s*$/, '')
        const nextVal = trimmed + val.slice(end)
        setInputAndCaret(nextVal, trimmed.length)
        return
      }

      // Ctrl+D: Delete character under cursor when non-empty
      if (key === 'd' && start === end && start < val.length) {
        e.preventDefault()
        const nextVal = val.slice(0, start) + val.slice(start + 1)
        setInputAndCaret(nextVal, start)
      }
    }
  }

  if (!isLoggedIn) return <Error404 />
  if (loading) {
    return (
      <PageShell>
        <section className="page-head">
          <h1>{vt(lang, 'admin.command.title')}</h1>
        </section>
      </PageShell>
    )
  }
  if (!allowed) return <Error404 />

  return (
    <PageShell>
      <section className="page-head">
        <div className="page-head-row">
          <div>
            <h1>{vt(lang, 'admin.command.title')}</h1>
            <p className="page-head-sub">{vt(lang, 'admin.command.sub')}</p>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="v3-editor-sheet">
          <div className="v3-terminal-screen">
            <div className="v3-terminal-bar" aria-hidden="true">
              <div className="v3-terminal-bar-left">
                <span className="v3-terminal-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="v3-terminal-title">Malody Console</span>
              </div>
              <span className="v3-terminal-meta num">
                ↑↓ · Ctrl+L · Ctrl+C · {lines.length} lines
              </span>
            </div>
            <div
              ref={logRef}
              className="v3-terminal-log"
              onClick={() => {
                if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return
                if (!window.getSelection()?.toString()) {
                  textareaRef.current?.focus()
                }
              }}
            >
              {lines.map((line) => (
                <div
                  key={line.id}
                  className={`v3-terminal-line${line.kind === 'cmd' ? ' is-cmd' : line.kind === 'err' ? ' is-err' : ''}`}
                >
                  {line.text}
                </div>
              ))}
            </div>
          </div>

          <form className="v3-cmd-composer" onSubmit={handleSubmit}>
            <div className={`v3-cmd-input-shell${isMultiline ? ' is-multiline' : ''}`}>
              <span className="v3-cmd-prompt" aria-hidden="true">$</span>
              <textarea
                ref={textareaRef}
                rows={1}
                className="v3-cmd-textarea"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={input}
                placeholder="(+/-)command:param,param"
                disabled={busy}
                onChange={(e) => {
                  histIdxRef.current = -1
                  setInput(e.target.value)
                }}
                onKeyDown={handleKeyDown}
              />
            </div>
            <button
              type="submit"
              className="btn-ink v3-cmd-send-btn"
              disabled={busy || !input.trim()}
            >
              {t('Send')}
            </button>
          </form>
        </div>
      </section>
    </PageShell>
  )
}
