import { useEffect, useRef, type RefObject } from 'react'

export interface KeyboardState {
  held: Set<string> // KeyboardEvent.code values currently down
  pressed: Set<string> // went down since last consumed (edge-triggered)
}

/** Ref-based keyboard + mouse-button state: zero React re-renders. Read it inside useFrame. */
export function useKeyboard(): RefObject<KeyboardState> {
  const ref = useRef<KeyboardState>({ held: new Set(), pressed: new Set() })

  useEffect(() => {
    const state = ref.current
    const onDown = (e: KeyboardEvent) => {
      if (!state.held.has(e.code)) state.pressed.add(e.code)
      state.held.add(e.code)
      if (e.code === 'Space') e.preventDefault() // stop page scroll
    }
    const onUp = (e: KeyboardEvent) => state.held.delete(e.code)
    const onBlur = () => state.held.clear() // avoid stuck keys on alt-tab
    // Mouse buttons are folded in as pseudo-codes: 'Mouse0' = left button.
    const onMouseDown = (e: MouseEvent) => {
      const code = `Mouse${e.button}`
      if (!state.held.has(code)) state.pressed.add(code)
      state.held.add(code)
    }
    const onMouseUp = (e: MouseEvent) => state.held.delete(`Mouse${e.button}`)
    const onContextMenu = (e: MouseEvent) => e.preventDefault() // right click = dodge

    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('contextmenu', onContextMenu)
    return () => {
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  return ref
}

export const axis = (k: KeyboardState, positive: string, negative: string): number =>
  (k.held.has(positive) ? 1 : 0) - (k.held.has(negative) ? 1 : 0)
