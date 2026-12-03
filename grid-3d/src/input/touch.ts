// Touch devices drive the same input paths as desktop: buttons dispatch the keyboard/mouse events
// useKeyboard already listens for, so Player.tsx doesn't know the difference.

export const isTouch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** 'Mouse0' / 'Mouse2' → mouse button events, anything else → KeyboardEvent.code. */
export function press(code: string, down: boolean): void {
  if (code.startsWith('Mouse')) window.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button: Number(code.slice(5)) }))
  else window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
}

/** Best effort: Android goes fullscreen + landscape, iOS ignores both. */
export function goFullscreen(): void {
  if (isTouch) enterFullscreen()
}

function enterFullscreen(): void {
  Promise.resolve(document.documentElement.requestFullscreen?.())
    .then(() => { if (isTouch) return (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape') })
    .catch(() => {})
}

/** Settings / pause menu button. iPhone Safari has no Fullscreen API (fullscreenEnabled is false there). */
export function toggleFullscreen(): void {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else enterFullscreen()
}
