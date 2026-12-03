import { useEffect } from 'react'
import { useGameStore } from '../store/gameStore'
import { isTouch } from './touch'

/** Request pointer lock. Browsers reject re-locking ~1s after Esc; we swallow that and the player can click to retry. */
export function lockPointer(): void {
  if (isTouch || !document.body.requestPointerLock) return // iOS has no pointer lock; touch doesn't need it
  Promise.resolve(document.body.requestPointerLock()).catch(() => {})
}

export function unlockPointer(): void {
  if (document.pointerLockElement) document.exitPointerLock()
}

/** Pauses the game whenever the pointer is released (Esc) during play. */
export function usePointerLockPause(): void {
  useEffect(() => {
    const pauseIfPlaying = () => {
      const { phase, setPhase } = useGameStore.getState()
      if (phase === 'playing') setPhase('paused')
    }
    const onChange = () => {
      if (!document.pointerLockElement) pauseIfPlaying()
    }
    // Esc while not locked (e.g. lock was refused) still pauses.
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !document.pointerLockElement) pauseIfPlaying()
    }
    document.addEventListener('pointerlockchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerlockchange', onChange)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}
