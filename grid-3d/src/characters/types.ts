import type { RefObject } from 'react'

// The contract between gameplay and visuals. The controller writes AnimState
// every frame; any model (procedural now, GLB later) reads it and animates.
// Swapping the model never touches movement, physics, combat, or camera code.

export type AnimationName = 'idle' | 'run' | 'jump' | 'climb'

export interface AnimState {
  state: AnimationName
  speed: number // horizontal m/s, for blending walk/run cycles
  attack: number // katana move progress 0..1, or -1 when not attacking
  combo: number // which move of COMBO is playing
  dodge: number // dodge progress 0..1, or -1
  // Vesper only (Kaito ignores these):
  aim: number // shot recoil 1 → 0 after each dart, or -1 when not firing
  aimPitch: number // radians, + = aiming up
  shield: boolean
  flip: number // air-jump flip progress 0..1, or -1
  // Bhima only:
  slam: number // Ground Slam progress 0..1, or -1
  charge: boolean
  // Nethmi only:
  fly: boolean // flapping the wings
  cast: number // Charm cast progress 0..1, or -1
}

export interface CharacterModelProps {
  anim: RefObject<AnimState>
  /** 'clone' = translucent hologram look for Triplicate copies. */
  variant?: 'default' | 'clone'
}

export const newAnimState = (): AnimState => ({ state: 'idle', speed: 0, attack: -1, combo: 0, dodge: -1, aim: -1, aimPitch: 0, shield: false, flip: -1, slam: -1, charge: false, fly: false, cast: -1 })
