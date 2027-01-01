export type ProfileModuleId =
  | 'bio'
  | 'dan'
  | 'recent'
  | 'activity'
  | 'badges'
  | 'achievements'
  | 'charts'

export const DEFAULT_PROFILE_MODULE_ORDER: readonly ProfileModuleId[] = [
  'bio',
  'dan',
  'recent',
  'activity',
  'badges',
  'achievements',
  'charts',
] as const

const VALID_MODULE_SET = new Set<string>(DEFAULT_PROFILE_MODULE_ORDER)

export type ProfileModuleItem = {
  id: ProfileModuleId
  visible: boolean
}

export type ProfileLayoutConfig = {
  version: 1
  modules: ProfileModuleItem[]
}

const STORAGE_PREFIX = 'malody:profile-layout:v1:'
export const PROFILE_LAYOUT_CHANGE_EVENT = 'malody:profile-layout-change'

/**
 * Official backend `/player/info` `tab` enum (0=Recent activities, 1=Recent high scores,
 * 2=Charts, 3=Profile bio). Syncing this with the top visible matching module persists
 * the player's primary focus tab to the real server across devices and legacy clients.
 */
export const BACKEND_TAB_TO_MODULE: Record<number, ProfileModuleId> = {
  0: 'activity',
  1: 'recent',
  2: 'charts',
  3: 'bio',
}

export const MODULE_TO_BACKEND_TAB: Partial<Record<ProfileModuleId, number>> = {
  activity: 0,
  recent: 1,
  charts: 2,
  bio: 3,
}

export function inferBackendTabFromLayout(
  modules: readonly ProfileModuleItem[],
): number | undefined {
  for (const mod of modules) {
    if (!mod.visible) continue
    const tab = MODULE_TO_BACKEND_TAB[mod.id]
    if (tab !== undefined) return tab
  }
  return undefined
}

export function applyServerDanVisibility(
  modules: readonly ProfileModuleItem[],
  showDanCertification?: 0 | 1 | null,
): ProfileModuleItem[] {
  if (showDanCertification === undefined) return [...modules]
  const visible = showDanCertification !== 0
  return modules.map((mod) => (mod.id === 'dan' ? { ...mod, visible } : mod))
}

export const profileLayoutStorageKey = (uid: number): string => `${STORAGE_PREFIX}${uid}`

const getLocal = (): Storage | undefined => {
  if (typeof window === 'undefined') return undefined
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const safeGet = (store: Storage | undefined, key: string): string | null => {
  if (!store) return null
  try {
    return store.getItem(key)
  } catch {
    return null
  }
}

const safeSet = (store: Storage | undefined, key: string, value: string): void => {
  if (!store) return
  try {
    store.setItem(key, value)
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

const safeRemove = (store: Storage | undefined, key: string): void => {
  if (!store) return
  try {
    store.removeItem(key)
  } catch {
    // Ignore storage restrictions
  }
}

export function createDefaultProfileLayout(): ProfileLayoutConfig {
  return {
    version: 1,
    modules: DEFAULT_PROFILE_MODULE_ORDER.map((id) => ({ id, visible: true })),
  }
}

/**
 * Normalizes any persisted or server-supplied layout payload:
 * - Drops unknown or duplicated module IDs.
 * - Appends any newly introduced default modules so schema upgrades never hide new features.
 */
export function normalizeProfileLayout(raw: unknown): ProfileLayoutConfig {
  const seen = new Set<ProfileModuleId>()
  const modules: ProfileModuleItem[] = []

  const rawModules =
    raw && typeof raw === 'object' && Array.isArray((raw as { modules?: unknown }).modules)
      ? (raw as { modules: unknown[] }).modules
      : Array.isArray(raw)
        ? raw
        : []

  for (const entry of rawModules) {
    if (typeof entry === 'string') {
      if (VALID_MODULE_SET.has(entry) && !seen.has(entry as ProfileModuleId)) {
        const id = entry as ProfileModuleId
        seen.add(id)
        modules.push({ id, visible: true })
      }
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as { id?: unknown; visible?: unknown }
    if (typeof rec.id !== 'string' || !VALID_MODULE_SET.has(rec.id)) continue
    const id = rec.id as ProfileModuleId
    if (seen.has(id)) continue
    seen.add(id)
    modules.push({ id, visible: rec.visible !== false })
  }

  for (const id of DEFAULT_PROFILE_MODULE_ORDER) {
    if (!seen.has(id)) {
      modules.push({ id, visible: true })
    }
  }

  return { version: 1, modules }
}

export function moveProfileModule(
  modules: readonly ProfileModuleItem[],
  fromIndex: number,
  toIndex: number,
): ProfileModuleItem[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= modules.length ||
    toIndex >= modules.length
  ) {
    return [...modules]
  }
  const next = [...modules]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}

export function toggleProfileModuleVisible(
  modules: readonly ProfileModuleItem[],
  id: ProfileModuleId,
): ProfileModuleItem[] {
  return modules.map((item) =>
    item.id === id ? { ...item, visible: !item.visible } : item,
  )
}

export function isDefaultProfileLayout(modules: readonly ProfileModuleItem[]): boolean {
  if (modules.length !== DEFAULT_PROFILE_MODULE_ORDER.length) return false
  return modules.every(
    (item, index) => item.id === DEFAULT_PROFILE_MODULE_ORDER[index] && item.visible === true,
  )
}

export function areProfileLayoutsEqual(
  a: readonly ProfileModuleItem[],
  b: readonly ProfileModuleItem[],
): boolean {
  if (a.length !== b.length) return false
  return a.every((item, index) => item.id === b[index].id && item.visible === b[index].visible)
}

export function loadProfileLayout(
  uid?: number,
  serverLayout?: unknown,
): ProfileLayoutConfig {
  if (serverLayout !== undefined && serverLayout !== null) {
    return normalizeProfileLayout(serverLayout)
  }
  if (!uid || !Number.isSafeInteger(uid) || uid <= 0) {
    return createDefaultProfileLayout()
  }
  const raw = safeGet(getLocal(), profileLayoutStorageKey(uid))
  if (!raw) return createDefaultProfileLayout()
  try {
    return normalizeProfileLayout(JSON.parse(raw))
  } catch {
    return createDefaultProfileLayout()
  }
}

export function saveProfileLayout(
  uid: number,
  modules: readonly ProfileModuleItem[],
): ProfileLayoutConfig {
  const normalized = normalizeProfileLayout({ version: 1, modules })
  if (uid > 0 && Number.isSafeInteger(uid)) {
    const key = profileLayoutStorageKey(uid)
    if (isDefaultProfileLayout(normalized.modules)) {
      safeRemove(getLocal(), key)
    } else {
      safeSet(getLocal(), key, JSON.stringify(normalized))
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(PROFILE_LAYOUT_CHANGE_EVENT, { detail: { uid } }),
      )
    }
  }
  return normalized
}

export function resetProfileLayout(uid: number): ProfileLayoutConfig {
  const def = createDefaultProfileLayout()
  if (uid > 0 && Number.isSafeInteger(uid)) {
    safeRemove(getLocal(), profileLayoutStorageKey(uid))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(PROFILE_LAYOUT_CHANGE_EVENT, { detail: { uid } }),
      )
    }
  }
  return def
}
