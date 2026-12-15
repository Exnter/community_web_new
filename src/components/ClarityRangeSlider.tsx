import { useCallback, useRef, useState, type PointerEvent } from 'react'
import { useI18n } from '../i18n'
import { ct } from '../utils/clarityText'

type RangeSliderProps = {
  label: string
  min: number
  max: number
  step?: number
  /** Allow typing uncommon values beyond the slider's visual `max` (adds `+` to max placeholder) */
  allowExceedMax?: boolean
  minValue: string
  maxValue: string
  onMinChange: (value: string) => void
  onMaxChange: (value: string) => void
  minPlaceholder?: string
  maxPlaceholder?: string
}

export function RangeSlider({
  label,
  min,
  max,
  step = 1,
  allowExceedMax = true,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  minPlaceholder,
  maxPlaceholder,
}: RangeSliderProps) {
  const { lang } = useI18n()
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef<'min' | 'max' | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const [dragging, setDragging] = useState<'min' | 'max' | null>(null)
  const span = Math.max(1, max - min)

  const parseValue = useCallback(
    (raw: string, fallback: number) => {
      if (raw.trim() === '') return fallback
      const num = Number(raw)
      if (!Number.isFinite(num)) return fallback
      return Math.min(max, Math.max(min, num))
    },
    [max, min]
  )

  const rawMin = parseValue(minValue, min)
  const rawMax = parseValue(maxValue, max)
  const currentMin = Math.min(rawMin, rawMax)
  const currentMax = Math.max(rawMin, rawMax)

  // Keep live bounds & callbacks in a ref so pointer drag never thrashes event listeners
  const stateRef = useRef({
    currentMin,
    currentMax,
    onMinChange,
    onMaxChange,
  })
  stateRef.current = {
    currentMin,
    currentMax,
    onMinChange,
    onMaxChange,
  }

  const minPercent = ((currentMin - min) / span) * 100
  const maxPercent = ((currentMax - min) / span) * 100
  const fillLeft = Math.min(minPercent, maxPercent)
  const fillWidth = Math.max(0, maxPercent - minPercent)

  const minAria = ct(lang, 'range.ariaMin').replace('{{label}}', label)
  const maxAria = ct(lang, 'range.ariaMax').replace('{{label}}', label)

  const normalizePairOnBlur = () => {
    const a = minValue.trim() === '' ? undefined : Number(minValue)
    const b = maxValue.trim() === '' ? undefined : Number(maxValue)
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && a > b) {
      if (allowExceedMax) {
        onMinChange(String(Math.max(0, b)))
        onMaxChange(String(Math.max(0, a)))
      } else {
        onMinChange(String(Math.min(max, Math.max(min, b))))
        onMaxChange(String(Math.min(max, Math.max(min, a))))
      }
    }
  }

  const valueFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect()
      if (!rect || rect.width === 0) return min
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
      const raw = min + ratio * (max - min)
      const snapped = min + Math.round((raw - min) / step) * step
      return Math.min(max, Math.max(min, snapped))
    },
    [max, min, step]
  )

  const applyClientX = useCallback(
    (thumb: 'min' | 'max', clientX: number) => {
      const next = valueFromClientX(clientX)
      const {
        currentMin: cMin,
        currentMax: cMax,
        onMinChange: setMin,
        onMaxChange: setMax,
      } = stateRef.current
      if (thumb === 'min') {
        setMin(String(Math.min(next, cMax)))
      } else {
        setMax(String(Math.max(next, cMin)))
      }
    },
    [valueFromClientX]
  )

  const handleTrackPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const targetEl = e.target as HTMLElement | null
    const explicitThumb = targetEl?.closest<HTMLElement>('[data-thumb]')?.dataset.thumb as
      | 'min'
      | 'max'
      | undefined

    let which: 'min' | 'max'
    if (explicitThumb === 'min' || explicitThumb === 'max') {
      which = explicitThumb
    } else {
      const next = valueFromClientX(e.clientX)
      const { currentMin: cMin, currentMax: cMax } = stateRef.current
      const distToMin = Math.abs(next - cMin)
      const distToMax = Math.abs(next - cMax)
      if (distToMin === distToMax) {
        if (next < cMin) {
          which = 'min'
        } else if (next > cMax) {
          which = 'max'
        } else {
          which = cMin >= max - step ? 'min' : 'max'
        }
      } else {
        which = distToMin < distToMax ? 'min' : 'max'
      }
    }

    e.preventDefault()
    draggingRef.current = which
    activePointerIdRef.current = e.pointerId
    setDragging(which)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic events where pointer capture is unavailable
    }

    // Pressing anywhere on the track snaps & immediately starts sliding the nearest thumb
    if (!explicitThumb) {
      applyClientX(which, e.clientX)
    }
  }

  const handleTrackPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || activePointerIdRef.current !== e.pointerId) return
    applyClientX(draggingRef.current, e.clientX)
  }

  const handleTrackPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore already-released pointer capture
      }
    }
    draggingRef.current = null
    activePointerIdRef.current = null
    setDragging(null)
  }

  const isFiltered = minValue.trim() !== '' || maxValue.trim() !== ''

  return (
    <div
      className={`clarity-range${isFiltered ? ' is-filtered' : ''}${dragging ? ' is-dragging' : ''}`}
    >
      <div className="clarity-range-head">
        <span className="clarity-range-label">{label}</span>
        <div className="clarity-range-inputs">
          <input
            type="number"
            inputMode="numeric"
            pattern="[0-9]*"
            min={0}
            max={allowExceedMax ? undefined : max}
            step={1}
            value={minValue}
            placeholder={minPlaceholder ?? String(min)}
            onChange={(e) => onMinChange(e.target.value)}
            onBlur={normalizePairOnBlur}
            aria-label={minAria}
          />
          <span className="clarity-range-dash" aria-hidden="true">–</span>
          <input
            type="number"
            inputMode="numeric"
            pattern="[0-9]*"
            min={0}
            max={allowExceedMax ? undefined : max}
            step={1}
            value={maxValue}
            placeholder={maxPlaceholder ?? (allowExceedMax ? `${max}+` : String(max))}
            onChange={(e) => onMaxChange(e.target.value)}
            onBlur={normalizePairOnBlur}
            aria-label={maxAria}
          />
        </div>
      </div>

      <div
        ref={trackRef}
        className="clarity-range-track"
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerEnd}
        onPointerCancel={handleTrackPointerEnd}
        onLostPointerCapture={handleTrackPointerEnd}
      >
        <div className="clarity-range-rail" />
        <div
          className="clarity-range-fill"
          style={{
            insetInlineStart: `${fillLeft}%`,
            inlineSize: `${fillWidth}%`,
          }}
        />
        <button
          type="button"
          role="slider"
          data-thumb="min"
          aria-label={minAria}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={currentMin}
          className={`clarity-range-thumb${dragging === 'min' ? ' is-active' : ''}`}
          style={{
            insetInlineStart: `${minPercent}%`,
            zIndex: currentMin >= max - step ? 3 : undefined,
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault()
              onMinChange(String(Math.max(min, currentMin - step)))
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault()
              onMinChange(String(Math.min(currentMax, currentMin + step)))
            }
          }}
        />
        <button
          type="button"
          role="slider"
          data-thumb="max"
          aria-label={maxAria}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={currentMax}
          className={`clarity-range-thumb${dragging === 'max' ? ' is-active' : ''}`}
          style={{ insetInlineStart: `${maxPercent}%` }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault()
              onMaxChange(String(Math.max(currentMin, currentMax - step)))
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault()
              onMaxChange(String(Math.min(max, currentMax + step)))
            }
          }}
        />
      </div>
    </div>
  )
}

export default RangeSlider
