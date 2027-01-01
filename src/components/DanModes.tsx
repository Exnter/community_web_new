import { useState } from 'react'
import { useI18n } from '../i18n'
import type { DanSet } from '../network/api'
import { DanProfile } from './DanProfile'

const KEY_SERIES_ORDER = ['v3', '6k', 'v4']

const KEY_SERIES_LABELS: Record<string, string> = {
  v3: '4K v3',
  '6k': '6K v1',
  v4: '4K v4',
}

export type DanModesProps = {
  sets: DanSet[]
  mode: number
  rating: boolean
  isPreview?: boolean
}

export function DanModes({
  sets,
  mode,
  rating,
  isPreview = false,
}: DanModesProps) {
  const { t } = useI18n()
  const [chosen, choose] = useState<string>()

  const items = sets
    .filter((s) => s.mode === mode)
    .map((s) =>
      mode === 0 && !s.series
        ? {
            ...s,
            series: (s.keyCount === 6
              ? '6k'
              : s.version === 'v4'
                ? 'v4'
                : 'v3') as DanSet['series'],
          }
        : s,
    )

  // Key mode: hide series not yet opened by backend (closed leaderboard or empty courses)
  // whenever at least one open Key series has playable courses.
  const openKeyItems =
    mode === 0
      ? items.filter((s) => s.leaderboardOpen !== false && s.courses.length > 0)
      : items
  const keyPool = mode === 0 ? (openKeyItems.length > 0 ? openKeyItems : items) : items

  const group =
    mode === 0
      ? KEY_SERIES_ORDER.flatMap((id) =>
          keyPool
            .filter((s) => s.series === id)
            .map((s) => ({
              ...s,
              name: KEY_SERIES_LABELS[id] ?? s.name,
            })),
        )
      : keyPool

  const index = mode === 0 ? Math.max(0, group.findIndex((s) => s.series === chosen)) : 0

  return (
    <div id="player-dan" tabIndex={-1}>
      {group.length ? (
        <DanProfile
          key={mode}
          sets={group}
          index={index}
          select={(i) => {
            if (mode === 0) choose(group[i]?.series)
          }}
          rating={rating}
          isPreview={isPreview}
        />
      ) : (
        <section className="section-block dan-section">
          <div className="section-bar">
            <h2>{t('dan.title')}</h2>
          </div>
          <div className="surface-sheet dan-sheet" role="status">
            <div className="dan-empty-state">
              <p className="dan-empty-copy">
                {t([0, 3, 6].includes(mode) ? 'dan.none' : 'dan.unsupported')}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
