import { useCallback, useEffect, useRef, useState } from 'react'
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

  useEffect(() => {
    if (!dragging) return

    const update = (clientX: number) => {
      const next = valueFromClientX(clientX)
      if (dragging === 'min') {
        onMinChange(String(Math.min(next, currentMax)))
      } else {
        onMaxChange(String(Math.max(next, currentMin)))
      }
    }

    const onMouseMove = (e: MouseEvent) => update(e.clientX)
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        e.preventDefault()
        update(e.touches[0].clientX)
      }
    }
    const onEnd = () => setDragging(null)

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onEnd)
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', onEnd)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onEnd)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [currentMax, currentMin, dragging, onMaxChange, onMinChange, valueFromClientX])

  const handleTrackClick = (clientX: number) => {
    const next = valueFromClientX(clientX)
    const distToMin = Math.abs(next - currentMin)
    const distToMax = Math.abs(next - currentMax)
    if (distToMin <= distToMax) {
      onMinChange(String(Math.min(next, currentMax)))
    } else {
      onMaxChange(String(Math.max(next, currentMin)))
    }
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
        onClick={(e) => handleTrackClick(e.clientX)}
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
          aria-label={minAria}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={currentMin}
          className={`clarity-range-thumb${dragging === 'min' ? ' is-active' : ''}`}
          style={{ insetInlineStart: `${minPercent}%` }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            e.stopPropagation()
            setDragging('min')
          }}
          onTouchStart={(e) => {
            e.stopPropagation()
            setDragging('min')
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
          aria-label={maxAria}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={currentMax}
          className={`clarity-range-thumb${dragging === 'max' ? ' is-active' : ''}`}
          style={{ insetInlineStart: `${maxPercent}%` }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            e.stopPropagation()
            setDragging('max')
          }}
          onTouchStart={(e) => {
            e.stopPropagation()
            setDragging('max')
          }}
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
