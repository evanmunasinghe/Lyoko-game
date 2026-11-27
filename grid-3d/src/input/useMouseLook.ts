import { useEffect, useRef, type RefObject } from 'react'
import { CAMERA } from '../game/config'

export interface LookState {
  yaw: number // radians around Y; 0 = camera behind player looking toward -Z
  pitch: number // radians; positive = camera above player looking down
}

/** Accumulates mouse movement into yaw/pitch while the pointer is locked. */
export function useMouseLook(): RefObject<LookState> {
  const ref = useRef<LookState>({ yaw: 0, pitch: 0.35 })

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!document.pointerLockElement) return
      const look = ref.current
      look.yaw -= e.movementX * CAMERA.sensitivity
      look.pitch = Math.min(CAMERA.maxPitch, Math.max(CAMERA.minPitch, look.pitch + e.movementY * CAMERA.sensitivity))
    }
    document.addEventListener('mousemove', onMove)
    return () => document.removeEventListener('mousemove', onMove)
  }, [])

  return ref
}
