/**
 * Lightweight bounded in-memory LRU cache for preserving parent list/page
 * state (loaded infinite-scroll pages, cursors, active filters/tabs) across
 * forward child navigation and Back/Return restoration.
 *
 * Purely in-memory so snapshots never pollute `localStorage` / `sessionStorage`,
 * auto-expire after TTL, and stay SSR-safe.
 */

type SnapshotEntry = {
  data: unknown
  savedAt: number
}

const SNAPSHOT_TTL_MS = 10 * 60 * 1000
const SNAPSHOT_MAX_ENTRIES = 28

const snapshotStore = new Map<string, SnapshotEntry>()

export function readPageSnapshot<T>(key: string): T | undefined {
  if (!key) return undefined
  const entry = snapshotStore.get(key)
  if (!entry) return undefined
  if (Date.now() - entry.savedAt > SNAPSHOT_TTL_MS) {
    snapshotStore.delete(key)
    return undefined
  }
  // Refresh LRU recency
  snapshotStore.delete(key)
  snapshotStore.set(key, entry)
  return entry.data as T
}

export function writePageSnapshot<T>(key: string, data: T): void {
  if (!key) return
  if (snapshotStore.has(key)) {
    snapshotStore.delete(key)
  } else if (snapshotStore.size >= SNAPSHOT_MAX_ENTRIES) {
    const oldest = snapshotStore.keys().next().value
    if (oldest !== undefined) snapshotStore.delete(oldest)
  }
  snapshotStore.set(key, { data, savedAt: Date.now() })
}

export function clearPageSnapshot(key: string): void {
  if (!key) return
  snapshotStore.delete(key)
}
