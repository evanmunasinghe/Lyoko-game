import * as THREE from 'three'
import { ABILITY, ENEMY } from './config'
import { runtime, type EnemyState } from './runtime'
import { burst, FX_COLORS } from './fx'
import { useGameStore } from '../store/gameStore'

type StrikeOpts = Pick<typeof ABILITY.katana, 'range' | 'arc' | 'damage'>

/**
 * Cone hit test in front of an attacker. Each enemy can be hit once per swing
 * per attacker, so a swing whose hit window spans several frames deals damage once.
 * `facing` uses the model convention: direction = (sin f, 0, cos f).
 */
export function strike(attacker: number, swingId: number, origin: THREE.Vector3, facing: number, opts: StrikeOpts): number {
  const fx = Math.sin(facing)
  const fz = Math.cos(facing)
  const minDot = Math.cos(opts.arc / 2)
  let hits = 0

  for (const e of runtime.enemies) {
    if (!e.alive || e.lastSwing[attacker] === swingId) continue
    const dx = e.pos.x - origin.x
    const dz = e.pos.z - origin.z
    const d = Math.hypot(dx, dz)
    if (d > opts.range || Math.abs(e.pos.y - origin.y) > 2) continue
    const nx = d > 1e-3 ? dx / d : fx
    const nz = d > 1e-3 ? dz / d : fz
    if (nx * fx + nz * fz < minDot) continue

    e.lastSwing[attacker] = swingId
    damageEnemy(e, opts.damage, nx, nz)
    hits++
  }
  return hits
}

export function damageEnemy(e: EnemyState, amount: number, nx: number, nz: number): void {
  e.hp -= amount
  e.flash = 0.15
  e.knock.set(nx * 9, 0, nz * 9)
  burst(e.pos, FX_COLORS.spark, 10, 6)
  if (e.hp <= 0) {
    e.alive = false
    e.respawnIn = ENEMY.respawn
    burst(e.pos, FX_COLORS.virus, 40, 9, 0.18)
    useGameStore.getState().addKill()
  }
}
