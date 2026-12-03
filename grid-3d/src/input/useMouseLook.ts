import { useEffect, useRef, type RefObject } from 'react'
import { CAMERA } from '../game/config'

export interface LookState {
  yaw: number // radians around Y; 0 = camera behind player looking toward -Z
  pitch: number // radians; positive = camera above player looking down
}

const looks = new Set<LookState>()
const turn = (look: LookState, dx: number, dy: number) => {
  look.yaw -= dx * CAMERA.sensitivity
  look.pitch = Math.min(CAMERA.maxPitch, Math.max(CAMERA.minPitch, look.pitch + dy * CAMERA.sensitivity))
}
/** Touch look: dx/dy in screen pixels. */
export function addLook(dx: number, dy: number): void {
  for (const l of looks) turn(l, dx * 1.6, dy * 1.6)
}

/** Accumulates mouse movement into yaw/pitch while the pointer is locked. */
export function useMouseLook(): RefObject<LookState> {
  const ref = useRef<LookState>({ yaw: 0, pitch: 0.35 })

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!document.pointerLockElement) return
      turn(ref.current, e.movementX, e.movementY)
    }
    const look = ref.current
    looks.add(look)
    document.addEventListener('mousemove', onMove)
    return () => { looks.delete(look); document.removeEventListener('mousemove', onMove) }
  }, [])

  return ref
}
