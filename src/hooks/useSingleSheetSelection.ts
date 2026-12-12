import { useCallback, useEffect, useState } from 'react'

export type SheetSelection<K extends string | number = number> = {
  sheet: K
  index: number
} | null

/**
 * Page-wide single-row selection hook shared by editable `.v3-config-sheet`
 * panels (`Running`, `SkinHash`, etc.). Ensures at most one row can remain
 * selected across all sheet blocks on the page at any time.
 */
export function useSingleSheetSelection<K extends string | number = number>() {
  const [selection, setSelection] = useState<SheetSelection<K>>(null)

  const getSelectedIndex = useCallback(
    (sheet: K): number => (selection && selection.sheet === sheet ? selection.index : -1),
    [selection],
  )

  const selectRow = useCallback((sheet: K, index: number) => {
    setSelection(index < 0 ? null : { sheet, index })
  }, [])

  const clearSelection = useCallback(() => {
    setSelection(null)
  }, [])

  useEffect(() => {
    if (!selection) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelection(null)
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (target.closest('.v3-config-sheet, dialog, [role="dialog"], .clarity-dialog')) return
      setSelection(null)
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [selection])

  return { selection, getSelectedIndex, selectRow, clearSelection }
}
