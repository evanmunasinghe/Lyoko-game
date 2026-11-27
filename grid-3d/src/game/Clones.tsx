import { useMemo, useRef, type ComponentType, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { KaitoModel } from '../characters/KaitoModel'
import { newAnimState, type AnimState, type CharacterModelProps } from '../characters/types'
import { useGameStore } from '../store/gameStore'
import { ABILITY, CLONE, PLAYER } from './config'
import { ATTACKER, runtime, type EnemyState } from './runtime'
import { strike } from './combat'
import { burst, FX_COLORS } from './fx'
import { SlashArc } from './SlashArc'

const K = ABILITY.katana
const FEET = PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius

interface CloneState {
  attacker: number
  side: -1 | 1 // formation slot: left / right of the player
  pos: THREE.Vector3 // body center, same convention as the player
  facing: number
  anim: RefObject<AnimState>
  swingT: number
  swingId: number
  attackCD: number
  visible: boolean
  spawnT: number
}

function nearestEnemy(from: THREE.Vector3, maxDist: number): EnemyState | null {
  let best: EnemyState | null = null
  let bestD = maxDist
  for (const e of runtime.enemies) {
    if (!e.alive) continue
    const d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z)
    if (d < bestD) { bestD = d; best = e }
  }
  return best
}

/**
 * Triplicate copies. Always mounted (no React churn); shown while
 * runtime.triplicateLeft > 0. Each clone flanks the player, and breaks
 * formation to chase and cut any enemy within CLONE.aggro.
 */
export function Clones({ model: Model = KaitoModel }: { model?: ComponentType<CharacterModelProps> }) {
  const groups = useRef<(THREE.Group | null)[]>([])
  const clones = useMemo<CloneState[]>(
    () => ([[ATTACKER.clone1, -1], [ATTACKER.clone2, 1]] as const).map(([attacker, side]) => ({
      attacker, side,
      pos: new THREE.Vector3(),
      facing: 0,
      anim: { current: newAnimState() },
      swingT: Infinity, swingId: 0, attackCD: 0,
      visible: false, spawnT: 0,
    })),
    [],
  )
  const desired = useMemo(() => new THREE.Vector3(), [])
  const step = useMemo(() => new THREE.Vector3(), [])

  useFrame((_, dt) => {
    if (useGameStore.getState().phase !== 'playing') return
    const active = runtime.triplicateLeft > 0
    const p = runtime.player

    clones.forEach((c, i) => {
      const g = groups.current[i]
      if (!g) return

      // Spawn / despawn with a burst of energy.
      if (active && !c.visible) {
        c.visible = true
        c.spawnT = 0
        c.pos.set(p.pos.x + Math.cos(p.facing) * c.side * 1.4, p.pos.y, p.pos.z - Math.sin(p.facing) * c.side * 1.4)
        c.facing = p.facing
        burst(c.pos, FX_COLORS.energy, 30, 5)
      } else if (!active && c.visible) {
        c.visible = false
        burst(c.pos, FX_COLORS.energy, 30, 5)
      }
      g.visible = c.visible
      if (!c.visible) return

      c.spawnT += dt
      c.attackCD = Math.max(0, c.attackCD - dt)

      // Pick a target near the clone or near the player.
      const target = nearestEnemy(c.pos, CLONE.aggro) ?? nearestEnemy(p.pos, CLONE.aggro)
      if (target) {
        const dx = target.pos.x - c.pos.x
        const dz = target.pos.z - c.pos.z
        const d = Math.hypot(dx, dz) || 1
        desired.set(target.pos.x - (dx / d) * 1.3, p.pos.y, target.pos.z - (dz / d) * 1.3)
        c.facing = Math.atan2(dx, dz)
        if (d < CLONE.attackRange && c.attackCD === 0) {
          c.attackCD = CLONE.attackCooldown
          c.swingT = 0
          c.swingId = ++runtime.swingCounter
        }
      } else {
        // Formation: beside and slightly behind the player.
        const sx = Math.cos(p.facing) * c.side * 1.6 - Math.sin(p.facing) * 1.0
        const sz = -Math.sin(p.facing) * c.side * 1.6 - Math.cos(p.facing) * 1.0
        desired.set(p.pos.x + sx, p.pos.y, p.pos.z + sz)
      }

      // Move toward the desired spot.
      step.subVectors(desired, c.pos)
      step.y = 0
      const dist = step.length()
      const speed = runtime.sprinting ? CLONE.sprintSpeed : CLONE.speed
      const moveBy = Math.min(dist, speed * dt)
      if (dist > 0.05) {
        step.multiplyScalar(moveBy / dist)
        c.pos.add(step)
        if (!target) c.facing = Math.atan2(step.x, step.z)
      }
      c.pos.y = THREE.MathUtils.damp(c.pos.y, p.pos.y, 10, dt)

      // Swing + hit window, same timing as the player.
      const swinging = c.swingT < K.duration
      if (swinging) {
        c.swingT += dt
        if (c.swingT >= K.hitStart && c.swingT <= K.hitEnd) strike(c.attacker, c.swingId, c.pos, c.facing, K)
      }

      const a = c.anim.current
      const hSpeed = dist > 0.05 ? moveBy / dt : 0
      a.state = hSpeed > 0.5 ? 'run' : 'idle'
      a.speed = Math.min(hSpeed, PLAYER.speed * 1.3)
      a.attack = swinging ? Math.min(1, c.swingT / K.duration) : -1

      g.position.set(c.pos.x, c.pos.y - FEET, c.pos.z)
      g.rotation.y = c.facing
      g.scale.setScalar(Math.min(1, c.spawnT * 5)) // pop in
    })
  })

  return (
    <>
      {clones.map((c, i) => (
        <group key={c.attacker} ref={(el) => { groups.current[i] = el }} visible={false}>
          <Model anim={c.anim} variant="clone" />
          <SlashArc anim={c.anim} />
        </group>
      ))}
    </>
  )
}
