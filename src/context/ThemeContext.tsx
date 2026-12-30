import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { FEATURES, useFeatureFlag } from '../config/features'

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
  darkModeEnabled: boolean
}

const STORAGE_KEY = 'malody-theme'
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const isPreference = (val: string | null | undefined): val is ThemePreference =>
  val === 'system' || val === 'light' || val === 'dark'

const getSystemTheme = (): ResolvedTheme => {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const resolveTheme = (pref: ThemePreference, enabled: boolean): ResolvedTheme => {
  if (!enabled) return 'light'
  return pref === 'system' ? getSystemTheme() : pref
}

const applyThemeToDom = (pref: ThemePreference, enabled: boolean): ResolvedTheme => {
  const effectivePref: ThemePreference = enabled ? pref : 'light'
  const resolved = resolveTheme(effectivePref, enabled)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.dataset.theme = resolved
    root.dataset.themePref = effectivePref
    root.style.colorScheme = resolved
  }
  return resolved
}

const readInitialPreference = (enabled: boolean): ThemePreference => {
  if (!enabled || typeof window === 'undefined') return 'light'
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (isPreference(stored)) return stored
  } catch {
    // ignore storage errors
  }
  const attr = typeof document !== 'undefined' ? document.documentElement?.dataset?.themePref : undefined
  if (isPreference(attr)) return attr
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const darkModeEnabled = useFeatureFlag('darkMode')
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readInitialPreference(darkModeEnabled)
  )
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(readInitialPreference(darkModeEnabled), darkModeEnabled)
  )

  const setPreference = useCallback(
    (next: ThemePreference) => {
      if (!darkModeEnabled) return
      setPreferenceState(next)
    },
    [darkModeEnabled]
  )

  useEffect(() => {
    const effectivePref: ThemePreference = darkModeEnabled ? preference : 'light'
    setResolvedTheme(applyThemeToDom(effectivePref, darkModeEnabled))
    try {
      window.localStorage.setItem(STORAGE_KEY, effectivePref)
    } catch {
      // ignore storage errors
    }

    if (!darkModeEnabled || effectivePref !== 'system' || !window.matchMedia) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => {
      setResolvedTheme(applyThemeToDom('system', true))
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [preference, darkModeEnabled])

  const value = useMemo(
    () => ({
      preference: darkModeEnabled ? preference : ('light' as ThemePreference),
      resolvedTheme: darkModeEnabled ? resolvedTheme : ('light' as ResolvedTheme),
      setPreference,
      darkModeEnabled,
    }),
    [darkModeEnabled, preference, resolvedTheme, setPreference]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}
