import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useGameStore } from '../store/gameStore'
import { ENEMY, SPAWN, TOWER } from './config'
import { runtime, type EnemyState } from './runtime'
import { burst, FX_COLORS } from './fx'
import { seeded } from '../world/random'
import { hdr, radialTexture } from '../world/glow'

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

const flashColor = hdr('#ffffff', 6)
const coreEmissive = new THREE.Color('#ff2a3a')

/** One merged geometry for a ring of parts, so each part type costs one draw call per drone. */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return g
}

/** Shared geometry + materials for every drone (only the body material is per-drone, for hit flashes). */
function droneLook() {
  // Virus-capsid spikes: one per icosahedron vertex, pointing outward.
  const dirs: THREE.Vector3[] = []
  const ico = new THREE.IcosahedronGeometry(1, 0).toNonIndexed().getAttribute('position')
  for (let i = 0; i < ico.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(ico, i).normalize()
    if (!dirs.some((d) => d.distanceTo(v) < 0.01)) dirs.push(v)
  }
  const up = new THREE.Vector3(0, 1, 0)
  const along = (g: THREE.BufferGeometry, dir: THREE.Vector3, dist: number) =>
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)).translate(dir.x * dist, dir.y * dist, dir.z * dist)

  const stalks = merged(dirs.map((d) => along(new THREE.CylinderGeometry(0.025, 0.06, 0.3, 6), d, 0.62)))
  const tips = merged(dirs.map((d) => along(new THREE.SphereGeometry(0.055, 8, 6), d, 0.8)))
  const shards = merged([0, 1, 2].map((k) => {
    const a = (k * Math.PI * 2) / 3
    return new THREE.OctahedronGeometry(0.06, 0).scale(1, 2, 1).translate(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15)
  }))

  return {
    body: new THREE.SphereGeometry(0.5, 32, 20),
    ring: new THREE.TorusGeometry(0.56, 0.035, 8, 48),
    lens: new THREE.SphereGeometry(0.19, 20, 14),
    iris: new THREE.CircleGeometry(0.11, 20),
    stalks, tips, shards,
    plane: new THREE.PlaneGeometry(1, 1),
    metal: new THREE.MeshStandardMaterial({ color: '#2a2f36', metalness: 0.9, roughness: 0.35 }),
    glow: new THREE.MeshBasicMaterial({ color: hdr('#ff4a2a', 1.8), toneMapped: false }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#160304', metalness: 0, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.55 }),
    irisMat: new THREE.MeshBasicMaterial({ color: hdr('#ffb070', 6), toneMapped: false }),
    halo: new THREE.SpriteMaterial({
      map: radialTexture('rgba(255,70,40,0.2)', 'rgba(255,40,20,0)'),
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }),
    groundGlow: new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(255,60,30,0.35)', 'rgba(255,40,20,0)'),
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }),
  }
}

/**
 * Virus drones: hover toward the player inside ENEMY.aggro, deal contact damage,
 * take katana hits with knockback, and respawn at home after dying.
 * AI and visuals both run in one useFrame over the runtime list.
 */
export function Enemies() {
  const enemies = useMemo(makeEnemies, [])
  const groups = useRef<(THREE.Group | null)[]>([])
  const look = useMemo(droneLook, [])
  // Armored body: dark metal plates with a red glow pulsing through.
  const coreMats = useMemo(
    () => enemies.map(() => new THREE.MeshStandardMaterial({ color: '#1a1d22', metalness: 0.85, roughness: 0.3, emissive: coreEmissive, emissiveIntensity: 0 })),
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
      // children: [body+eye, spikes, ring, shards, halo, ground glow]
      const [, spikes, ring, shards, , ground] = g.children
      spikes.rotation.set(t * 0.4 + e.id, t * 0.6, 0)
      ring.rotation.set(Math.PI / 2 + Math.sin(t * 1.7 + e.id) * 0.35, 0, t * 2)
      shards.rotation.y = t * 2.5
      ground.position.y = 0.03 - e.pos.y // stays on the floor while the drone bobs
      const flashing = e.flash > 0
      coreMats[i].emissive.copy(flashing ? flashColor : coreEmissive)
      coreMats[i].emissiveIntensity = flashing ? 1 : (Math.sin(t * 6 + e.id) * 0.5 + 0.5) * 0.03 // faint heartbeat; dark metal shows even a little
      g.scale.setScalar(flashing ? 1.2 : 1)
    })
  })

  return (
    <>
      {enemies.map((e, i) => (
        <group key={e.id} ref={(el) => { groups.current[i] = el }}>
          {/* children order matters, see useFrame: [body+eye, spikes, ring, shards, halo, ground glow] */}
          <group>
            <mesh geometry={look.body} material={coreMats[i]} />
            <mesh geometry={look.lens} material={look.glass} position={[0, 0, 0.4]} />
            <mesh geometry={look.iris} material={look.irisMat} position={[0, 0, 0.5]} />
          </group>
          <group>
            <mesh geometry={look.stalks} material={look.metal} />
            <mesh geometry={look.tips} material={look.glow} />
          </group>
          <mesh geometry={look.ring} material={look.glow} />
          <mesh geometry={look.shards} material={look.glow} />
          <sprite material={look.halo} scale={2.2} />
          <mesh geometry={look.plane} material={look.groundGlow} rotation-x={-Math.PI / 2} scale={3} />
        </group>
      ))}
    </>
  )
}
