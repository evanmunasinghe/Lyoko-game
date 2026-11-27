import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useGameStore } from '../store/gameStore'
import { ENEMY, SPAWN, TOWER } from './config'
import { runtime, type EnemyState } from './runtime'
import { burst, FX_COLORS } from './fx'
import { seeded } from '../world/random'
import { hdr } from '../world/glow'

function makeEnemies(): EnemyState[] {
  const rand = seeded(99)
  const list: EnemyState[] = []
  while (list.length < ENEMY.count) {
    const x = (rand() - 0.5) * 60
    const z = SPAWN.z - 15 - rand() * (SPAWN.z - TOWER.position[2] - 15) // between spawn and tower
    const home = new THREE.Vector3(x, ENEMY.hover, z)
    list.push({
      id: list.length, home, pos: home.clone(), knock: new THREE.Vector3(),
      hp: ENEMY.hp, alive: true, respawnIn: 0, flash: 0, touchCD: 0, lastSwing: [-1, -1, -1],
    })
  }
  return list
}

const shellColor = hdr('#ff5a3c', 2.6)
const eyeColor = hdr('#ffd0a0', 5)
const flashColor = hdr('#ffffff', 6)
const coreEmissive = new THREE.Color('#ff2a3a')

/**
 * Virus drones: hover toward the player inside ENEMY.aggro, deal contact damage,
 * take katana hits with knockback, and respawn at home after dying.
 * AI and visuals both run in one useFrame over the runtime list.
 */
export function Enemies() {
  const enemies = useMemo(makeEnemies, [])
  const groups = useRef<(THREE.Group | null)[]>([])
  const coreMats = useMemo(
    () => enemies.map(() => new THREE.MeshStandardMaterial({ color: '#2a0508', metalness: 0.6, roughness: 0.3, emissive: coreEmissive, emissiveIntensity: 0.5 })),
    [enemies],
  )

  useEffect(() => {
    runtime.enemies = enemies
    return () => { runtime.enemies = [] }
  }, [enemies])

  useFrame(({ clock }, dt) => {
    const playing = useGameStore.getState().phase === 'playing'
    const t = clock.elapsedTime
    const p = runtime.player.pos

    enemies.forEach((e, i) => {
      const g = groups.current[i]
      if (!g) return

      if (playing) {
        if (!e.alive) {
          e.respawnIn -= dt
          if (e.respawnIn <= 0) {
            e.alive = true
            e.hp = ENEMY.hp
            e.pos.copy(e.home)
            e.knock.set(0, 0, 0)
            burst(e.pos, FX_COLORS.virus, 20, 4)
          }
        } else {
          const dx = p.x - e.pos.x
          const dz = p.z - e.pos.z
          const d = Math.hypot(dx, dz)
          const chasing = d < ENEMY.aggro
          const tx = chasing ? p.x : e.home.x
          const tz = chasing ? p.z : e.home.z
          const mx = tx - e.pos.x
          const mz = tz - e.pos.z
          const md = Math.hypot(mx, mz)
          if (md > 0.8) {
            const s = (chasing ? ENEMY.speed : 1.5) * dt / md
            e.pos.x += mx * s
            e.pos.z += mz * s
          }
          e.pos.addScaledVector(e.knock, dt)
          e.knock.multiplyScalar(Math.exp(-6 * dt))
          e.pos.y = ENEMY.hover + Math.sin(t * 2 + e.id) * 0.25

          e.flash = Math.max(0, e.flash - dt)
          e.touchCD = Math.max(0, e.touchCD - dt)
          if (d < ENEMY.contactRange && Math.abs(p.y - e.pos.y) < 1.5 && e.touchCD === 0) {
            e.touchCD = ENEMY.touchCooldown
            e.knock.set(-dx / (d || 1) * 7, 0, -dz / (d || 1) * 7)
            useGameStore.getState().damage(ENEMY.damage)
          }
          g.rotation.y = Math.atan2(dx, dz) // eye tracks the player
        }
      }

      g.visible = e.alive
      g.position.copy(e.pos)
      const shell = g.children[1]
      shell.rotation.x = t * 1.3 + e.id
      shell.rotation.z = t * 0.9
      g.children[3].rotation.y = t * 2.5 // orbiting shards
      const flashing = e.flash > 0
      coreMats[i].emissive.copy(flashing ? flashColor : coreEmissive)
      coreMats[i].emissiveIntensity = flashing ? 1 : 0.5 + Math.sin(t * 6 + e.id) * 0.3
      g.scale.setScalar(flashing ? 1.25 : 1)
    })
  })

  return (
    <>
      {enemies.map((e, i) => (
        <group key={e.id} ref={(el) => { groups.current[i] = el }}>
          {/* children order matters: [core, shell, eye, shards] */}
          <mesh material={coreMats[i]}><octahedronGeometry args={[0.38, 0]} /></mesh>
          <mesh>
            <icosahedronGeometry args={[0.62, 0]} />
            <meshBasicMaterial color={shellColor} wireframe toneMapped={false} />
          </mesh>
          <mesh position={[0, 0, 0.32]}>
            <sphereGeometry args={[0.11, 12, 8]} />
            <meshBasicMaterial color={eyeColor} toneMapped={false} />
          </mesh>
          <group>
            {[0, 1, 2].map((k) => (
              <mesh key={k} position={[Math.cos((k * Math.PI * 2) / 3) * 0.9, 0, Math.sin((k * Math.PI * 2) / 3) * 0.9]}>
                <tetrahedronGeometry args={[0.1, 0]} />
                <meshBasicMaterial color={shellColor} toneMapped={false} />
              </mesh>
            ))}
          </group>
        </group>
      ))}
    </>
  )
}
