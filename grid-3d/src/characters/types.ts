import type { RefObject } from 'react'

// The contract between gameplay and visuals. The controller writes AnimState
// every frame; any model (procedural now, GLB later) reads it and animates.
// Swapping the model never touches movement, physics, combat, or camera code.

export type AnimationName = 'idle' | 'run' | 'jump'

export interface AnimState {
  state: AnimationName
  speed: number // horizontal m/s, for blending walk/run cycles
  attack: number // katana swing progress 0..1, or -1 when not attacking
}

export interface CharacterModelProps {
  anim: RefObject<AnimState>
  /** 'clone' = translucent hologram look for Triplicate copies. */
  variant?: 'default' | 'clone'
}

export const newAnimState = (): AnimState => ({ state: 'idle', speed: 0, attack: -1 })
