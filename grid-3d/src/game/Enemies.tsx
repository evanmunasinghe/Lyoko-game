import { heightAt } from '../world/terrain'
import { killClone } from './Clones'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useGameStore } from '../store/gameStore'
import { ENEMY, SPAWN, TOWER, VESPER, type AttackDef } from './config'
import { damageEnemy } from './combat'
import { gameDt, runtime, screenAngle, type EnemyState } from './runtime'
import { burst, emit, FX_COLORS } from './fx'
import * as sfx from '../audio/sfx'
import { useCastShadow } from '../world/shadows'
import { seeded } from '../world/random'
import { hdr, radialTexture } from '../world/glow'

function makeEnemies(): EnemyState[] {
  const rand = seeded(99)
  const list: EnemyState[] = []
  while (list.length < ENEMY.count) {
    const x = (rand() - 0.5) * 60
    const z = SPAWN.z - 15 - rand() * (SPAWN.z - TOWER.position[2] - 15) // between spawn and tower
    const home = new THREE.Vector3(x, heightAt(x, z) + ENEMY.hover, z)
    list.push({
      id: list.length, home, pos: home.clone(), knock: new THREE.Vector3(),
      hp: ENEMY.hp, alive: true, respawnIn: 0, flash: 0, lastSwing: [-1, -1, -1],
      stun: 0, mode: 'move', modeT: 0, attackCD: 0, dashDir: new THREE.Vector3(), dashHit: false, charm: 0,
    })
  }
  return list
}

const flashColor = hdr('#ffffff', 6)
const coreEmissive = new THREE.Color('#ff2a3a')
const charmEmissive = new THREE.Color('#ff4fd0')

/** A charmed drone's charge into another drone. */
const CHARM_HIT: AttackDef = { duration: 0, hitStart: 0, hitEnd: 0, chainAt: 0, lunge: 0, range: 0, arc: 0, damage: 1, knock: 8, stun: 0.5, hitStop: 0, shake: 0 }

/** Nearest live drone that isn't charmed (never the event boss). */
function nearestFoe(e: EnemyState, all: EnemyState[]): EnemyState | null {
  let best: EnemyState | null = null, bestD: number = ENEMY.aggro
  for (const o of all) {
    if (o === e || !o.alive || o.charm > 0 || o.boss) continue
    const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z)
    if (d < bestD) { bestD = d; best = o }
  }
  return best
}

/** One merged geometry for a ring of parts, so each part type costs one draw call per drone. */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return g
}

/** Shared geometry + materials for every drone (only the body material is per-drone, for hit flashes). */
export function droneLook() {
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

const toPlayer = new THREE.Vector3()
const trail = new THREE.Vector3()

/**
 * Drone AI. Chase within aggro; near the player, stop and wind up (telegraph),
 * then charge in a straight line. Only the charge deals damage, so a well-timed
 * dodge or sidestep beats it. Hits stagger the drone and cancel its charge.
 */
function think(e: EnemyState, p: THREE.Vector3, dt: number, all: EnemyState[]) {
  e.attackCD = Math.max(0, e.attackCD - dt)
  if (e.stun > 0) { e.stun -= dt; return }

  // Charmed by Nethmi: hunt the other drones instead of the player; with none near, tag along behind her.
  let foe: EnemyState | null = null
  if (e.charm > 0) {
    e.charm = Math.max(0, e.charm - dt)
    foe = nearestFoe(e, all)
    if (!foe) {
      e.mode = 'move'
      const mx = p.x - e.pos.x, mz = p.z - e.pos.z, md = Math.hypot(mx, mz)
      if (md > 3) { const s = ENEMY.speed * dt / md; e.pos.x += mx * s; e.pos.z += mz * s }
      return
    }
    p = foe.pos
  }

  toPlayer.set(p.x - e.pos.x, 0, p.z - e.pos.z)
  const d = toPlayer.length()
  e.modeT -= dt

  switch (e.mode) {
    case 'move': {
      const chasing = !!foe || d < ENEMY.aggro
      const tx = chasing ? p.x : e.home.x
      const tz = chasing ? p.z : e.home.z
      const mx = tx - e.pos.x
      const mz = tz - e.pos.z
      const md = Math.hypot(mx, mz)
      // Keep a little distance instead of overlapping the player.
      if (md > (chasing ? 2 : 0.8)) {
        const s = (chasing ? ENEMY.speed : 1.5) * dt / md
        e.pos.x += mx * s
        e.pos.z += mz * s
      }
      if (chasing && d < ENEMY.attackRange && e.attackCD === 0) { e.mode = 'windup'; e.modeT = ENEMY.windup }
      break
    }
    case 'windup':
      // Pull back while charging up.
      if (d > 0.01) e.pos.addScaledVector(toPlayer, (-1.2 * dt) / d)
      if (e.modeT <= 0) {
        e.mode = 'dash'
        e.modeT = ENEMY.dashTime
        e.dashHit = false
        e.dashDir.copy(toPlayer).normalize() // locked in: sidestepping works
      }
      break
    case 'dash': {
      e.pos.addScaledVector(e.dashDir, ENEMY.dashSpeed * dt)
      emit(e.pos, trail.copy(e.dashDir).multiplyScalar(-2), 0.3, FX_COLORS.virus, 0.1, 3)
      const pl = runtime.player
      if (foe) {
        if (!e.dashHit && d < ENEMY.contactRange + 0.4) { e.dashHit = true; damageEnemy(foe, CHARM_HIT, e.dashDir.x, e.dashDir.z) }
      } else if (!e.dashHit && d < ENEMY.contactRange && Math.abs(p.y - e.pos.y) < 1.5 && pl.shield) {
        // Charge into a raised shield: the drone bounces off, stunned, and the player takes nothing.
        e.dashHit = true
        e.mode = 'move'
        e.stun = VESPER.shield.stun
        e.knock.copy(e.dashDir).multiplyScalar(-VESPER.shield.bounce)
        burst(e.pos, FX_COLORS.dart, 24, 7)
        runtime.shake = Math.max(runtime.shake, 0.3)
      } else if (!e.dashHit && d < ENEMY.contactRange && Math.abs(p.y - e.pos.y) < 1.5 && pl.invuln === 0) {
        e.dashHit = true
        pl.invuln = ENEMY.hurtInvuln
        pl.knock.copy(e.dashDir).multiplyScalar(ENEMY.playerKnock)
        runtime.shake = Math.max(runtime.shake, 0.5)
        useGameStore.getState().damage(ENEMY.damage)
        sfx.hurt()
        useGameStore.getState().markHurt(screenAngle(Math.atan2(-e.dashDir.x, -e.dashDir.z)))
      }
      // Clones caught in the charge die instantly.
      if (!e.dashHit && !foe) for (const c of runtime.clones) {
        if (c.visible && Math.hypot(c.pos.x - e.pos.x, c.pos.z - e.pos.z) < ENEMY.contactRange) { e.dashHit = true; killClone(c); break }
      }
      if (e.modeT <= 0) { e.mode = 'recover'; e.modeT = ENEMY.recover }
      break
    }
    case 'recover':
      if (e.modeT <= 0) { e.mode = 'move'; e.attackCD = ENEMY.attackCooldown }
      break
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
  const root = useRef<THREE.Group>(null)
  useCastShadow(root)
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

  useFrame(({ clock }, realDt) => {
    const playing = useGameStore.getState().phase === 'playing'
    const dt = gameDt(realDt)
    const t = clock.elapsedTime
    const p = runtime.player.pos

    enemies.forEach((e, i) => {
      const g = groups.current[i]
      if (!g) return

      if (playing && dt > 0) {
        if (!e.alive) {
          e.respawnIn -= dt
          // A deactivated tower frees the sector: no more drones.
          if (e.respawnIn <= 0 && runtime.tower.state === 'active') {
            e.alive = true
            e.hp = ENEMY.hp
            e.pos.copy(e.home)
            e.knock.set(0, 0, 0)
            e.mode = 'move'
            e.charm = 0
            burst(e.pos, FX_COLORS.virus, 20, 4)
          }
        } else {
          think(e, p, dt, enemies)
          e.pos.addScaledVector(e.knock, dt)
          e.knock.multiplyScalar(Math.exp(-6 * dt))
          // Hover bob; a charging drone drops to the player's height.
          const bob = e.mode === 'dash' ? 0 : Math.sin(t * 2 + e.id) * 0.25
          e.pos.y = THREE.MathUtils.damp(e.pos.y, heightAt(e.pos.x, e.pos.z) + ENEMY.hover + bob, 10, dt)
          e.flash = Math.max(0, e.flash - dt)
          if (e.mode !== 'dash') g.rotation.y = Math.atan2(p.x - e.pos.x, p.z - e.pos.z) // eye tracks the player
        }
      }

      g.visible = e.alive
      g.position.copy(e.pos)
      // children: [body+eye, spikes, ring, shards, halo, ground glow]
      const [, spikes, ring, shards, , ground] = g.children
      // Telegraph: while winding up, spikes spin faster and the body heats up.
      const charge = e.mode === 'windup' ? 1 - e.modeT / ENEMY.windup : e.mode === 'dash' ? 1 : 0
      spikes.rotation.set(t * (0.4 + charge * 6) + e.id, t * 0.6, 0)
      ring.rotation.set(Math.PI / 2 + Math.sin(t * 1.7 + e.id) * 0.35, 0, t * 2)
      shards.rotation.y = t * 2.5
      ground.position.y = heightAt(e.pos.x, e.pos.z) + 0.03 - e.pos.y // stays on the floor while the drone bobs
      const flashing = e.flash > 0
      coreMats[i].emissive.copy(flashing ? flashColor : e.charm > 0 ? charmEmissive : coreEmissive)
      coreMats[i].emissiveIntensity = flashing ? 1 : e.charm > 0 ? 0.35 : charge > 0 ? charge * 0.5 : (Math.sin(t * 6 + e.id) * 0.5 + 0.5) * 0.03 // faint heartbeat; dark metal shows even a little
      // Staggered drones wobble; charging ones swell slightly.
      const wobble = e.stun > 0 ? Math.sin(t * 40) * 0.25 * Math.min(1, e.stun * 3) : 0
      g.rotation.z = wobble
      g.scale.setScalar(flashing ? 1.2 : 1 + charge * 0.12)
    })
  })

  return (
    <group ref={root}>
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
    </group>
  )
}
