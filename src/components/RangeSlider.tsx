import { useCallback, useEffect, useRef, useState } from 'react'

type RangeSliderProps = {
  label: string
  min: number
  max: number
  step?: number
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
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  minPlaceholder,
  maxPlaceholder,
}: RangeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<'min' | 'max' | null>(null)

  const parseValue = useCallback(
    (raw: string, fallback: number) => {
      if (raw.trim() === '') return fallback
      const num = Number(raw)
      if (!Number.isFinite(num)) return fallback
      return Math.min(max, Math.max(min, num))
    },
    [max, min]
  )

  const currentMin = parseValue(minValue, min)
  const currentMax = parseValue(maxValue, max)

  const minPercent = ((currentMin - min) / (max - min)) * 100
  const maxPercent = ((currentMax - min) / (max - min)) * 100
  const fillLeft = Math.min(minPercent, maxPercent)
  const fillWidth = Math.max(0, maxPercent - minPercent)

  const valueFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect()
      if (!rect || rect.width === 0) return min
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
      const raw = min + ratio * (max - min)
      const snapped = Math.round(raw / step) * step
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
      if (e.touches[0]) update(e.touches[0].clientX)
    }
    const onEnd = () => setDragging(null)

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onEnd)
    document.addEventListener('touchmove', onTouchMove, { passive: true })
    document.addEventListener('touchend', onEnd)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onEnd)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onEnd)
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

  return (
    <div className="clarity-range">
      <div className="clarity-range-head">
        <span>{label}</span>
        <div className="clarity-range-inputs">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={minValue}
            placeholder={minPlaceholder ?? String(min)}
            onChange={(e) => onMinChange(e.target.value)}
            aria-label={`${label} min`}
          />
          <span style={{ color: 'var(--ink-300)' }}>–</span>
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={maxValue}
            placeholder={maxPlaceholder ?? String(max)}
            onChange={(e) => onMaxChange(e.target.value)}
            aria-label={`${label} max`}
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
        <div
          className="clarity-range-thumb"
          style={{ insetInlineStart: `${minPercent}%` }}
          onMouseDown={(e) => {
            e.stopPropagation()
            setDragging('min')
          }}
          onTouchStart={(e) => {
            e.stopPropagation()
            setDragging('min')
          }}
        />
        <div
          className="clarity-range-thumb"
          style={{ insetInlineStart: `${maxPercent}%` }}
          onMouseDown={(e) => {
            e.stopPropagation()
            setDragging('max')
          }}
          onTouchStart={(e) => {
            e.stopPropagation()
            setDragging('max')
          }}
        />
      </div>
    </div>
  )
}

export default RangeSlider
