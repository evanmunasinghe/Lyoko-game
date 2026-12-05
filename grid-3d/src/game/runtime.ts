import * as THREE from 'three'
import type { AnimState } from '../characters/types'
import type { RelicKind } from './config'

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
  radius?: number // body radius for hit tests (the event boss is big)
  boss?: boolean // hits go to the relay instead of local hp
  charm: number // seconds left fighting for the player (Nethmi's Charm)
}

/** What other systems (networking) need to know about one Triplicate clone. */
export interface CloneView {
  visible: boolean
  dead: boolean // cut down this Triplicate (one hit kills); back next cast
  pos: THREE.Vector3 // body center
  facing: number
  anim: { current: AnimState }
}

export const runtime = {
  player: {
    pos: new THREE.Vector3(),
    facing: 0,
    knock: new THREE.Vector3(), // pushback from enemy hits, decays
    invuln: 0, // seconds of invulnerability left (dodge, after being hit)
    interact: false, // E held
    shield: false, // Vesper's shield is up
    blind: { until: 0 }, // online: sand in the eyes (Nethmi) until performance.now() > until
    charm: { until: 0, from: 0 }, // online: charmed by player `from` until performance.now() > until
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
  clones: [] as CloneView[], // Kaito's live clones (Clones.tsx), empty for Vesper
  cameraYaw: 0, // for sound panning and the damage-direction indicator
  swingCounter: 0, // unique id generator for swings
  buff: null as { kind: RelicKind; until: number } | null, // online relic effect (performance.now() ms)
}

/** The active relic buff, or null once it has run out. */
export function activeBuff(): RelicKind | null {
  const b = runtime.buff
  if (b && performance.now() > b.until) runtime.buff = null
  return runtime.buff?.kind ?? null
}

/** Attacker ids for one-hit-per-swing bookkeeping. */
export const ATTACKER = { player: 0, clone1: 1, clone2: 2 } as const

/**
 * Where a world direction (model convention: (sin a, 0, cos a)) appears on screen,
 * in degrees clockwise from straight ahead. The camera looks along yaw + PI.
 */
export function screenAngle(worldAngle: number): number {
  const rel = worldAngle - (runtime.cameraYaw + Math.PI)
  return (-Math.atan2(Math.sin(rel), Math.cos(rel)) * 180) / Math.PI
}

/** Frame delta for gameplay + animation: zero during hit-stop, so a hit lands with weight. */
export const gameDt = (dt: number): number => (runtime.hitStop > 0 ? 0 : dt)
