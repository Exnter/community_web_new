import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import ClarityDialog from '../components/ClarityDialog'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'

type ConfirmOptions = {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

type PromptOptions = {
  title: string
  message?: string
  initialValue?: string
  placeholder?: string
  confirmLabel?: string
  cancelLabel?: string
}

type DialogContextValue = {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  prompt: (options: PromptOptions) => Promise<string | null>
}

const DialogContext = createContext<DialogContextValue | undefined>(undefined)

export function DialogProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n()
  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { resolve: (val: boolean) => void }) | null
  >(null)
  const [renderedConfirm, setRenderedConfirm] = useState<ConfirmOptions | null>(null)

  const [promptState, setPromptState] = useState<
    (PromptOptions & { resolve: (val: string | null) => void }) | null
  >(null)
  const [renderedPrompt, setRenderedPrompt] = useState<PromptOptions | null>(null)
  const [promptValue, setPromptValue] = useState('')

  const confirmResolverRef = useRef<((val: boolean) => void) | null>(null)
  const promptResolverRef = useRef<((val: string | null) => void) | null>(null)

  const confirm = useCallback((options: ConfirmOptions) => {
    if (confirmResolverRef.current) {
      const prevResolve = confirmResolverRef.current
      confirmResolverRef.current = null
      prevResolve(false)
    }
    setRenderedConfirm(options)
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve
      setConfirmState({ ...options, resolve })
    })
  }, [])

  const prompt = useCallback((options: PromptOptions) => {
    if (promptResolverRef.current) {
      const prevResolve = promptResolverRef.current
      promptResolverRef.current = null
      prevResolve(null)
    }
    setRenderedPrompt(options)
    setPromptValue(options.initialValue ?? '')
    return new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve
      setPromptState({ ...options, resolve })
    })
  }, [])

  const closeConfirm = (accepted: boolean) => {
    if (!confirmState) return
    const resolver = confirmState.resolve
    if (confirmResolverRef.current === resolver) confirmResolverRef.current = null
    setConfirmState(null)
    resolver(accepted)
  }

  const closePrompt = (value: string | null) => {
    if (!promptState) return
    const resolver = promptState.resolve
    if (promptResolverRef.current === resolver) promptResolverRef.current = null
    setPromptState(null)
    resolver(value)
  }

  const handlePromptSubmit = (e: FormEvent) => {
    e.preventDefault()
    closePrompt(promptValue)
  }

  return (
    <DialogContext.Provider value={{ confirm, prompt }}>
      {children}

      <ClarityDialog
        open={Boolean(confirmState)}
        onClose={() => closeConfirm(false)}
        onExited={() => setRenderedConfirm(null)}
      >
        {renderedConfirm && (
          <>
            <div className="dlg-head">
              <h2>{renderedConfirm.title}</h2>
              <button
                type="button"
                className="circle-pill"
                style={{
                  inlineSize: 32,
                  blockSize: 32,
                  boxShadow: 'none',
                  background: 'var(--canvas)',
                }}
                onClick={() => closeConfirm(false)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              <p style={{ color: 'var(--ink-500)', lineHeight: 1.65 }}>
                {renderedConfirm.message}
              </p>
            </div>
            <div className="dlg-foot">
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => closeConfirm(false)}
              >
                {renderedConfirm.cancelLabel ?? ct(lang, 'common.cancel')}
              </button>
              <button
                type="button"
                className={renderedConfirm.danger ? 'btn-danger-soft' : 'btn-ink btn-sm'}
                onClick={() => closeConfirm(true)}
                autoFocus
              >
                {renderedConfirm.confirmLabel ?? ct(lang, 'common.confirm')}
              </button>
            </div>
          </>
        )}
      </ClarityDialog>

      <ClarityDialog
        open={Boolean(promptState)}
        onClose={() => closePrompt(null)}
        onExited={() => setRenderedPrompt(null)}
      >
        {renderedPrompt && (
          <form onSubmit={handlePromptSubmit}>
            <div className="dlg-head">
              <h2>{renderedPrompt.title}</h2>
              <button
                type="button"
                className="circle-pill"
                style={{
                  inlineSize: 32,
                  blockSize: 32,
                  boxShadow: 'none',
                  background: 'var(--canvas)',
                }}
                onClick={() => closePrompt(null)}
                aria-label={ct(lang, 'common.close')}
              >
                ✕
              </button>
            </div>
            <div className="dlg-body">
              {renderedPrompt.message && (
                <p style={{ color: 'var(--ink-500)', lineHeight: 1.6 }}>
                  {renderedPrompt.message}
                </p>
              )}
              <input
                className="dlg-input"
                type="text"
                value={promptValue}
                onChange={(e) => setPromptValue(e.target.value)}
                placeholder={renderedPrompt.placeholder}
                autoFocus
              />
            </div>
            <div className="dlg-foot">
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => closePrompt(null)}
              >
                {renderedPrompt.cancelLabel ?? ct(lang, 'common.cancel')}
              </button>
              <button type="submit" className="btn-ink btn-sm">
                {renderedPrompt.confirmLabel ?? ct(lang, 'common.save')}
              </button>
            </div>
          </form>
        )}
      </ClarityDialog>
    </DialogContext.Provider>
  )
}

export const useDialog = () => {
  const ctx = useContext(DialogContext)
  if (!ctx) throw new Error('useDialog must be used within DialogProvider')
  return ctx
}
