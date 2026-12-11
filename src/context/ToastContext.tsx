import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useI18n } from '../i18n'
import { setNotifyListener } from '../lib/notify'
import { ct } from '../utils/clarityText'

export type ToastTone = 'default' | 'success' | 'error' | 'warning'

type ToastItem = {
  id: number
  message: string
  tone: ToastTone
}

type ToastContextValue = {
  toast: (message: string, tone?: ToastTone) => void
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined)

export function ToastProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n()
  const [items, setItems] = useState<ToastItem[]>([])
  const counterRef = useRef(0)
  const timersRef = useRef<Map<number, number>>(new Map())

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      timers.forEach((handle) => window.clearTimeout(handle))
      timers.clear()
    }
  }, [])

  const dismiss = useCallback((id: number) => {
    const handle = timersRef.current.get(id)
    if (handle !== undefined) {
      window.clearTimeout(handle)
      timersRef.current.delete(id)
    }
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const toast = useCallback(
    (message: string, tone: ToastTone = 'default') => {
      const id = ++counterRef.current
      setItems((prev) => [...prev.slice(-3), { id, message, tone }])
      const handle = window.setTimeout(() => {
        timersRef.current.delete(id)
        dismiss(id)
      }, 3200)
      timersRef.current.set(id, handle)
    },
    [dismiss]
  )

  useEffect(() => {
    return setNotifyListener((msg, type) => {
      toast(msg, type === 'err' ? 'error' : 'success')
    })
  }, [toast])

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        className="toast-region"
        role="region"
        aria-label={ct(lang, 'notify.title')}
        aria-live="polite"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="toast-pill"
            role="status"
            data-tone={item.tone}
          >
            <span>{item.message}</span>
            <button
              type="button"
              className="toast-x"
              onClick={() => dismiss(item.id)}
              aria-label={ct(lang, 'common.close')}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
