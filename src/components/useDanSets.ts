import { useEffect, useState } from 'react'
import { fetchPlayerDan } from '../network/api'
import { prepareDan } from './danDisplay'

function isDanDebugQuery(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location?.search ?? '').get('danDebug') === '1'
  } catch {
    return false
  }
}

export function useDanSets(uid?: number) {
  const [attempt, change] = useState(0)
  const [response, save] = useState<{
    uid: number
    result?: ReturnType<typeof prepareDan>
    raw?: unknown
  }>()
  const debug = isDanDebugQuery()

  useEffect(() => {
    save(undefined)
    if (!uid) return
    let active = true
    fetchPlayerDan(uid)
      .then((payload) => {
        if (!active) return
        const { code, data } = payload
        if (code !== 0 || data?.uid !== uid || !Array.isArray(data.sets)) {
          save({ uid })
          return
        }
        save({ uid, result: prepareDan(data.sets), raw: debug ? payload : undefined })
      })
      .catch(() => {
        if (active) save({ uid })
      })
    return () => {
      active = false
    }
  }, [uid, attempt, debug])

  const current = uid && response?.uid === uid ? response : undefined
  const state: 'off' | 'loading' | 'error' | 'ready' | 'empty' = !uid
    ? 'off'
    : !current
      ? 'loading'
      : !current.result
        ? 'error'
        : current.result.sets.length
          ? 'ready'
          : 'empty'

  return {
    sets: current?.result?.sets ?? [],
    skipped: current?.result?.skipped ?? [],
    raw: current?.raw,
    retry: () => change((n) => n + 1),
    state,
  }
}
