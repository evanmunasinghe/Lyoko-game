import * as THREE from 'three'
import { ATTACKER, runtime, type EnemyState } from './runtime'
import { ENEMY, PVP, type AttackDef } from './config'
import { enemies, enemyClones, send, sendCloneHit, sendHit } from '../net/net'
import { burst, FX_COLORS } from './fx'
import { useGameStore } from '../store/gameStore'
import { spawnDamageNumber } from './DamageNumbers'
import * as sfx from '../audio/sfx'

/**
 * Cone hit test in front of an attacker. Each enemy can be hit once per swing
 * per attacker, so a swing whose hit window spans several frames deals damage once.
 * `facing` uses the model convention: direction = (sin f, 0, cos f).
 */
export function strike(attacker: number, swingId: number, origin: THREE.Vector3, facing: number, atk: AttackDef): number {
  const fx = Math.sin(facing)
  const fz = Math.cos(facing)
  const minDot = Math.cos(atk.arc / 2)
  let hits = 0

  for (const e of runtime.enemies) {
    if (!e.alive || e.charm > 0 || e.lastSwing[attacker] === swingId) continue
    const dx = e.pos.x - origin.x
    const dz = e.pos.z - origin.z
    const d = Math.hypot(dx, dz)
    const r = e.radius ?? 0
    if (d > atk.range + r || Math.abs(e.pos.y - origin.y) > 2 + r) continue
    const nx = d > 1e-3 ? dx / d : fx
    const nz = d > 1e-3 ? dz / d : fz
    if (nx * fx + nz * fz < minDot && d > r) continue

    e.lastSwing[attacker] = swingId
    damageEnemy(e, atk, nx, nz)
    hits++
  }

  // Online: the same cone test against other players; the victim applies the damage.
  for (const r of enemies()) {
    if (r.lastSwing[attacker] === swingId) continue
    const dx = r.pos.x - origin.x
    const dz = r.pos.z - origin.z
    const d = Math.hypot(dx, dz)
    if (d > atk.range || Math.abs(r.pos.y - origin.y) > 2) continue
    const nx = d > 1e-3 ? dx / d : fx
    const nz = d > 1e-3 ? dz / d : fz
    if (nx * fx + nz * fz < minDot) continue
    r.lastSwing[attacker] = swingId
    sendHit(r, atk.damage * PVP.katanaDamage, nx, nz, atk.knock)
    hits++
  }

  // Other players' clones: one hit kills.
  for (const { r, i, pos } of enemyClones()) {
    const dx = pos.x - origin.x, dz = pos.z - origin.z, d = Math.hypot(dx, dz)
    if (d > atk.range || Math.abs(pos.y - origin.y) > 2) continue
    if (d > 1e-3 && (dx * fx + dz * fz) / d < minDot) continue
    sendCloneHit(r, i, pos)
    hits++
  }

  // Only the player's own hits freeze time and shake the camera; clone hits would stutter the game.
  if (hits > 0 && attacker === ATTACKER.player) {
    runtime.hitStop = Math.max(runtime.hitStop, atk.hitStop)
    runtime.shake = Math.max(runtime.shake, atk.shake)
  }
  return hits
}

export function damageEnemy(e: EnemyState, atk: AttackDef, nx: number, nz: number): void {
  if (e.boss) { // online event boss: the relay owns its hp
    send({ t: 'bossHit', d: atk.damage })
    spawnDamageNumber(e.pos, atk.damage)
    useGameStore.getState().markHit()
    sfx.hit(e.pos)
    e.flash = 0.15
    burst(e.pos, FX_COLORS.spark, 14 + atk.damage * 6, 6 + atk.knock * 0.3)
    return
  }
  e.hp -= atk.damage
  spawnDamageNumber(e.pos, atk.damage)
  const store = useGameStore.getState()
  if (e.hp <= 0) { store.markKill(''); sfx.kill() } else { store.markHit(); sfx.hit(e.pos) }
  e.flash = 0.15
  e.knock.set(nx * atk.knock, 0, nz * atk.knock)
  // Staggered: any charge in progress is cancelled.
  e.stun = atk.stun
  e.mode = 'move'
  // Heavier hits throw more, faster sparks.
  burst(e.pos, FX_COLORS.spark, 14 + atk.damage * 6, 6 + atk.knock * 0.3)
  if (e.hp <= 0) killEnemy(e)
}

export function killEnemy(e: EnemyState): void {
  e.alive = false
  e.hp = 0
  e.respawnIn = ENEMY.respawn
  burst(e.pos, FX_COLORS.virus, 40, 9, 0.18)
  useGameStore.getState().addKill()
}
