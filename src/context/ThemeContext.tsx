import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { FEATURES } from '../config/features'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

/**
 * Controlled centrally via `FEATURES.darkMode` in `src/config/features.ts`
 * (or `VITE_ENABLE_DARK_MODE=1`). Defaults to `false` (light theme locked).
 */
export const DARK_MODE_ENABLED = FEATURES.darkMode

type ThemeContextValue = {
  preference: ThemePreference
  resolvedTheme: ResolvedTheme
  setPreference: (pref: ThemePreference) => void
}

const STORAGE_KEY = 'malody-theme'
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const isPreference = (val: string | null | undefined): val is ThemePreference =>
  val === 'system' || val === 'light' || val === 'dark'

const getSystemTheme = (): ResolvedTheme => {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const resolveTheme = (pref: ThemePreference): ResolvedTheme => {
  if (!DARK_MODE_ENABLED) return 'light'
  return pref === 'system' ? getSystemTheme() : pref
}

const applyThemeToDom = (pref: ThemePreference): ResolvedTheme => {
  const effectivePref: ThemePreference = DARK_MODE_ENABLED ? pref : 'light'
  const resolved = resolveTheme(effectivePref)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.dataset.theme = resolved
    root.dataset.themePref = effectivePref
    root.style.colorScheme = resolved
  }
  return resolved
}

const readInitialPreference = (): ThemePreference => {
  if (!DARK_MODE_ENABLED || typeof window === 'undefined') return 'light'
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (isPreference(stored)) return stored
  } catch {
    // ignore storage errors
  }
  const attr = document.documentElement.dataset.themePref
  if (isPreference(attr)) return attr
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readInitialPreference)
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(readInitialPreference())
  )

  const setPreference = useCallback((next: ThemePreference) => {
    if (!DARK_MODE_ENABLED) return
    setPreferenceState(next)
  }, [])

  useEffect(() => {
    const effectivePref: ThemePreference = DARK_MODE_ENABLED ? preference : 'light'
    setResolvedTheme(applyThemeToDom(effectivePref))
    try {
      window.localStorage.setItem(STORAGE_KEY, effectivePref)
    } catch {
      // ignore storage errors
    }

    if (!DARK_MODE_ENABLED || effectivePref !== 'system' || !window.matchMedia) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => {
      setResolvedTheme(applyThemeToDom('system'))
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [preference])

  const value = useMemo(
    () => ({
      preference: DARK_MODE_ENABLED ? preference : ('light' as ThemePreference),
      resolvedTheme: DARK_MODE_ENABLED ? resolvedTheme : ('light' as ResolvedTheme),
      setPreference,
    }),
    [preference, resolvedTheme, setPreference]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}
