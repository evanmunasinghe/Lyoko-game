import * as THREE from 'three'

// Shared per-frame game state. Plain mutable objects, never React state:
// systems (player, clones, enemies, fx) read and write this every frame
// without triggering renders. The HUD gets a throttled copy via the store.

export interface EnemyState {
  id: number
  home: THREE.Vector3
  pos: THREE.Vector3
  knock: THREE.Vector3 // knockback velocity, decays
  hp: number
  alive: boolean
  respawnIn: number
  flash: number // hit-flash timer
  touchCD: number // contact-damage cooldown
  lastSwing: number[] // per attacker: last swing id that hit us (one hit per swing)
}

export const runtime = {
  player: { pos: new THREE.Vector3(), facing: 0 },
  energy: 100,
  sprinting: false,
  triplicateLeft: 0, // seconds of clones remaining
  enemies: [] as EnemyState[],
  swingCounter: 0, // unique id generator for swings
}

/** Attacker ids for one-hit-per-swing bookkeeping. */
export const ATTACKER = { player: 0, clone1: 1, clone2: 2 } as const
