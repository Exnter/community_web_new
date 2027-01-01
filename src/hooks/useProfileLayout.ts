import { useEffect, useState } from 'react'
import {
  createDefaultProfileLayout,
  loadProfileLayout,
  PROFILE_LAYOUT_CHANGE_EVENT,
  profileLayoutStorageKey,
  type ProfileLayoutConfig,
} from '../utils/profileLayout'

export function useProfileLayout(
  uid: number | undefined,
  enabled: boolean,
  serverLayout?: unknown,
): ProfileLayoutConfig {
  const [layout, setLayout] = useState<ProfileLayoutConfig>(() =>
    enabled ? loadProfileLayout(uid, serverLayout) : createDefaultProfileLayout(),
  )

  useEffect(() => {
    if (!enabled) {
      setLayout(createDefaultProfileLayout())
      return
    }
    setLayout(loadProfileLayout(uid, serverLayout))
    if (typeof window === 'undefined' || !uid || uid <= 0) return

    const sync = () => {
      setLayout(loadProfileLayout(uid, serverLayout))
    }
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: number }>).detail
      if (!detail || detail.uid === uid) sync()
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === null || ev.key === profileLayoutStorageKey(uid)) sync()
    }
    window.addEventListener(PROFILE_LAYOUT_CHANGE_EVENT, onCustom)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(PROFILE_LAYOUT_CHANGE_EVENT, onCustom)
      window.removeEventListener('storage', onStorage)
    }
  }, [uid, enabled, serverLayout])

  return layout
}
