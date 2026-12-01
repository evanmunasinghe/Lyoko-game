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
  lastSwing: number[] // per attacker: last swing id that hit us (one hit per swing)
  stun: number // staggered: no movement or attacks
  mode: 'move' | 'windup' | 'dash' | 'recover'
  modeT: number // time left in the current mode
  attackCD: number
  dashDir: THREE.Vector3
  dashHit: boolean // already hit the player during this charge
}

export const runtime = {
  player: {
    pos: new THREE.Vector3(),
    facing: 0,
    knock: new THREE.Vector3(), // pushback from enemy hits, decays
    invuln: 0, // seconds of invulnerability left (dodge, after being hit)
    interact: false, // E held
    shield: false, // Vesper's shield is up
  },
  tower: {
    state: 'active' as 'active' | 'off',
    progress: 0, // 0..1 while holding E on the plate
  },
  hitStop: 0, // freeze-frame seconds left: game systems skip time while > 0
  shake: 0, // camera shake strength, decays
  energy: 100,
  sprinting: false,
  triplicateLeft: 0, // seconds of clones remaining
  enemies: [] as EnemyState[],
  swingCounter: 0, // unique id generator for swings
}

/** Attacker ids for one-hit-per-swing bookkeeping. */
export const ATTACKER = { player: 0, clone1: 1, clone2: 2 } as const

/** Frame delta for gameplay + animation: zero during hit-stop, so a hit lands with weight. */
export const gameDt = (dt: number): number => (runtime.hitStop > 0 ? 0 : dt)
