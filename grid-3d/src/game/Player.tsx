import { useEffect, useMemo, useRef, type ComponentType } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { axis, useKeyboard } from '../input/useKeyboard'
import { useMouseLook } from '../input/useMouseLook'
import { useGameStore, type HudSync } from '../store/gameStore'
import { KaitoModel } from '../characters/KaitoModel'
import { VesperModel } from '../characters/VesperModel'
import { newAnimState, type AnimState, type CharacterModelProps } from '../characters/types'
import { useThirdPersonCamera } from './useThirdPersonCamera'
import { ABILITY, ARENA, COMBO, MAP, PLAYER, PVP, RELICS, SPAWN, VESPER, type CharacterId } from './config'
import { net, send, sendState } from '../net/net'
import { fireDart, resetDarts } from './Darts'
import { activeBuff, ATTACKER, gameDt, runtime } from './runtime'
import { strike } from './combat'
import { emit, FX_COLORS } from './fx'
import * as sfx from '../audio/sfx'
import { useCastShadow } from '../world/shadows'

const K = ABILITY.katana
const D = ABILITY.dodge
const S = ABILITY.sprint
const T = ABILITY.triplicate
const E = ABILITY.energy
const V = VESPER

// Shortest-path angle damping (handles the -PI/PI wrap).
function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return current + delta * (1 - Math.exp(-lambda * dt))
}

interface AbilityTimers {
  katanaCD: number // rest after a finished combo
  swingT: number // time since the current move started; Infinity = not attacking
  swingId: number
  combo: number // index into COMBO of the current / last move
  buffered: boolean // attack pressed during a move: chain into the next one
  dodgeT: number // time since dodge start; Infinity = not dodging
  dodgeCD: number
  dodgeDir: THREE.Vector3
  sprintCD: number
  tripCD: number
  regenDelay: number
  hudTimer: number
  netTimer: number
  splashT: number
  // Vesper
  fireCD: number
  aimHold: number // keep facing the aim direction this long after a shot
  airJumps: number
  flipT: number // time since the flip jump; Infinity = not flipping
  climbing: boolean
  mantleT: number // forward hop after topping a wall
}

const round2 = (n: number) => Math.round(n * 100) / 100

function hudSnapshot(a: AbilityTimers, character: CharacterId): HudSync {
  const e = runtime.energy
  const tripLeft = runtime.triplicateLeft
  const sprint = {
    active: runtime.sprinting,
    cooldown: runtime.sprinting ? 0 : round2(a.sprintCD / S.cooldown),
    label: runtime.sprinting ? 'ACTIVE' : e < S.minEnergy ? 'NO ENERGY' : 'READY',
  }
  if (character === 'vesper') {
    return {
      energy: Math.round(e),
      sprinting: runtime.sprinting,
      abilities: {
        darts: { active: a.aimHold > 0, cooldown: 0, label: e < V.dartCost ? 'NO ENERGY' : a.aimHold > 0 ? 'FIRING' : 'READY' },
        shield: { active: runtime.player.shield, cooldown: 0, label: runtime.player.shield ? 'UP' : e < V.shield.minEnergy ? 'NO ENERGY' : 'READY' },
        sprint,
      },
    }
  }
  return {
    energy: Math.round(e),
    sprinting: runtime.sprinting,
    abilities: {
      katana: {
        active: a.swingT < COMBO[a.combo].duration,
        cooldown: round2(a.katanaCD / K.finisherRest),
        label: a.swingT < COMBO[a.combo].duration ? `CUT ${a.combo + 1}` : 'READY',
      },
      sprint,
      triplicate: {
        active: tripLeft > 0,
        cooldown: tripLeft > 0 ? 0 : round2(a.tripCD / T.cooldown),
        label: tripLeft > 0 ? `${Math.ceil(tripLeft)}s` : a.tripCD > 0 ? `${Math.ceil(a.tripCD)}s` : e < T.cost ? 'NO ENERGY' : 'READY',
      },
    },
  }
}

/** Turn toward the nearest live enemy (or other player, online) within the assist cone around `dir`, if any. */
function aimAssist(from: THREE.Vector3, dir: number): number {
  let best = dir
  let bestD: number = K.aimAssist.range
  const targets = [...runtime.enemies.filter((e) => e.alive), ...[...net.remotes.values()].filter((r) => !r.dead)]
  for (const e of targets) {
    const dx = e.pos.x - from.x
    const dz = e.pos.z - from.z
    const d = Math.hypot(dx, dz)
    const ang = Math.atan2(dx, dz)
    const off = Math.abs(Math.atan2(Math.sin(ang - dir), Math.cos(ang - dir)))
    if (d < bestD && off < K.aimAssist.angle) { bestD = d; best = ang }
  }
  return best
}

interface PlayerProps {
  character: CharacterId
}

const MODELS: Record<CharacterId, ComponentType<CharacterModelProps>> = { kaito: KaitoModel, vesper: VesperModel }

/**
 * Player controller: input → velocity on a dynamic capsule body, plus the
 * three abilities. Knows nothing about how the character looks.
 */
export function Player({ character }: PlayerProps) {
  const Model = MODELS[character]
  const vesper = character === 'vesper'
  const camera = useThree((st) => st.camera)
  const gl = useThree((st) => st.gl)
  const scene = useThree((st) => st.scene)
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  useCastShadow(visual)
  const anim = useRef<AnimState>(newAnimState())
  const facing = useRef(Math.PI) // start facing the tower (-Z)
  const timers = useRef<AbilityTimers>({
    katanaCD: 0, swingT: Infinity, swingId: 0, combo: 0, buffered: false,
    dodgeT: Infinity, dodgeCD: 0, dodgeDir: new THREE.Vector3(),
    sprintCD: 0, tripCD: 0, regenDelay: 0, hudTimer: 0, netTimer: 0, splashT: 0,
    fireCD: 0, aimHold: 0, airJumps: 1, flipT: Infinity, climbing: false, mantleT: 0,
  })
  // Online: spread players over a few spawn points.
  const spawn = useMemo(() => (net.online ? PVP.spawns[Math.floor(Math.random() * PVP.spawns.length)] : SPAWN), [])
  const keys = useKeyboard()
  const look = useMouseLook()
  const { world, rapier } = useRapier()

  const groundRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier])
  const wallRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier])
  const aimRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier])
  const aimDir = useMemo(() => new THREE.Vector3(), [])
  const fwd = useMemo(() => new THREE.Vector3(), [])
  const right = useMemo(() => new THREE.Vector3(), [])
  const move = useMemo(() => new THREE.Vector3(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const tmp = useMemo(() => new THREE.Vector3(), [])
  const tmp2 = useMemo(() => new THREE.Vector3(), [])

  // Fresh run: reset shared ability state.
  useEffect(() => {
    runtime.energy = E.max
    runtime.sprinting = false
    runtime.triplicateLeft = 0
    runtime.tower.state = 'active'
    runtime.tower.progress = 0
    runtime.player.shield = false
    resetDarts()
    sfx.respawn()
    return () => sfx.shield(false)
  }, [])

  useFrame((_, realDt) => {
    const b = body.current
    const k = keys.current
    const store = useGameStore.getState()
    if (!b || store.phase !== 'playing') { k.pressed.clear(); return }
    const a = timers.current
    const pressed = (...codes: string[]) => codes.some((c) => k.pressed.has(c))

    // Hit-stop: the player owns the countdown; every system reads gameDt().
    const dt = gameDt(realDt)
    runtime.hitStop = Math.max(0, runtime.hitStop - realDt)
    if (dt === 0) {
      b.setLinvel({ x: 0, y: 0, z: 0 }, true) // freeze mid-cut; inputs stay queued for after
      netTick(realDt)
      return
    }

    a.katanaCD = Math.max(0, a.katanaCD - dt)
    a.dodgeCD = Math.max(0, a.dodgeCD - dt)
    runtime.player.invuln = Math.max(0, runtime.player.invuln - dt)
    a.sprintCD = Math.max(0, a.sprintCD - dt)
    a.tripCD = Math.max(0, a.tripCD - dt)
    runtime.triplicateLeft = Math.max(0, runtime.triplicateLeft - dt)
    a.fireCD = Math.max(0, a.fireCD - dt)
    a.aimHold = Math.max(0, a.aimHold - dt)
    a.mantleT = Math.max(0, a.mantleT - dt)

    // Camera-relative input
    const { yaw } = look.current
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    right.set(Math.cos(yaw), 0, -Math.sin(yaw))
    move.set(0, 0, 0)
      .addScaledVector(fwd, axis(k, 'KeyW', 'KeyS'))
      .addScaledVector(right, axis(k, 'KeyD', 'KeyA'))
    const moving = move.lengthSq() > 0
    if (moving) move.normalize()

    // --- Supersprint: Shift toggles on/off; drains energy; auto-cancels when empty.
    const stopSprint = () => { runtime.sprinting = false; a.sprintCD = S.cooldown }
    if (pressed('ShiftLeft', 'ShiftRight')) {
      if (runtime.sprinting) stopSprint()
      else if (a.sprintCD === 0 && runtime.energy >= S.minEnergy) runtime.sprinting = true
    }
    if (runtime.sprinting) {
      runtime.energy -= S.drain * dt
      a.regenDelay = E.regenDelay
      if (runtime.energy <= 0) { runtime.energy = 0; stopSprint() }
    } else {
      a.regenDelay -= dt
      if (a.regenDelay <= 0) runtime.energy = Math.min(E.max, runtime.energy + E.regen * dt)
    }

    if (pressed('KeyM')) store.toggleMute()

    // --- Triplicate: Q spends energy and spawns two clones (see Clones.tsx).
    if (!vesper && pressed('KeyQ') && a.tripCD === 0 && runtime.triplicateLeft === 0 && runtime.energy >= T.cost) {
      runtime.energy -= T.cost
      runtime.triplicateLeft = T.duration
      a.tripCD = T.cooldown
      a.regenDelay = E.regenDelay
    }

    const t = b.translation()
    pos.set(t.x, t.y, t.z)

    // --- Dodge: right click. Quick dash with brief invulnerability; cancels an attack.
    if (!vesper && pressed('Mouse2') && a.dodgeCD === 0 && a.dodgeT >= D.duration && runtime.energy >= D.cost) {
      runtime.energy -= D.cost
      a.regenDelay = E.regenDelay
      a.dodgeT = 0
      a.dodgeCD = D.duration + D.cooldown
      sfx.dodge()
      a.swingT = Infinity
      a.buffered = false
      runtime.player.invuln = Math.max(runtime.player.invuln, D.invuln)
      // Dash where you're steering, or straight back if standing still.
      if (moving) a.dodgeDir.copy(move)
      else a.dodgeDir.set(-Math.sin(facing.current), 0, -Math.cos(facing.current))
    }
    const dodging = a.dodgeT < D.duration
    if (dodging) a.dodgeT += dt

    // --- Katana: left click. A 3-hit combo; presses during a move are buffered and chain into the next.
    const atk = COMBO[a.combo]
    let attacking = a.swingT < atk.duration
    if (!vesper && pressed('Mouse0') && !dodging) {
      if (attacking) { if (a.swingT / atk.duration >= K.comboWindow) a.buffered = true }
      else if (a.katanaCD === 0) startAttack(0)
    }
    if (attacking) {
      a.swingT += dt
      const p = a.swingT / atk.duration
      if (p >= atk.hitStart && p <= atk.hitEnd) strike(ATTACKER.player, a.swingId, pos, facing.current, atk)
      const last = a.combo === COMBO.length - 1
      if (a.buffered && !last && p >= atk.chainAt) startAttack(a.combo + 1)
      else if (a.swingT >= atk.duration) {
        a.swingT = Infinity
        if (last) a.katanaCD = K.finisherRest
      }
      attacking = a.swingT < COMBO[a.combo].duration
    }

    function startAttack(i: number) {
      a.combo = i
      a.swingT = 0
      a.buffered = false
      a.swingId = ++runtime.swingCounter
      sfx.swing(i)
      // Commit to a direction: steering input, else where the camera looks; then aim-assist onto a nearby enemy.
      const dir = moving ? Math.atan2(move.x, move.z) : Math.atan2(fwd.x, fwd.z)
      facing.current = aimAssist(pos, dir)
    }

    // --- Vesper: shield (hold right click) and wrist darts (hold left click).
    let shielding = false
    if (vesper) {
      const minE = runtime.player.shield ? 0.5 : V.shield.minEnergy
      shielding = k.held.has('Mouse2') && runtime.energy >= minE
      if (shielding) { runtime.energy -= V.shield.drain * dt; a.regenDelay = E.regenDelay }
      if (shielding !== runtime.player.shield) sfx.shield(shielding)
      runtime.player.shield = shielding

      if (k.held.has('Mouse0') && !shielding && a.fireCD === 0 && runtime.energy >= V.dartCost) {
        runtime.energy -= V.dartCost
        a.regenDelay = E.regenDelay
        a.fireCD = V.fireRate
        a.aimHold = 0.5
        // Aim through the crosshair: first thing the camera ray hits, else far out along it.
        camera.getWorldDirection(aimDir)
        const c = camera.position
        aimRay.origin.x = c.x; aimRay.origin.y = c.y; aimRay.origin.z = c.z
        aimRay.dir.x = aimDir.x; aimRay.dir.y = aimDir.y; aimRay.dir.z = aimDir.z
        const hit = world.castRay(aimRay, V.aimRange, true, undefined, undefined, undefined, b)
        tmp2.copy(c).addScaledVector(aimDir, hit ? hit.timeOfImpact : V.aimRange)
        facing.current = Math.atan2(aimDir.x, aimDir.z)
        // Right wrist: ahead and to the +X side of the facing, at chest height.
        const f = facing.current
        tmp.set(t.x + Math.sin(f) * 0.45 - Math.cos(f) * 0.22, t.y + 0.45, t.z + Math.cos(f) * 0.45 + Math.sin(f) * 0.22)
        fireDart(tmp, tmp2)
        sfx.dart()
        if (net.online) send({ t: 'dart', a: tmp.toArray(), b: tmp2.toArray() })
        anim.current.aim = 1
        anim.current.aimPitch = Math.asin(THREE.MathUtils.clamp(tmp2.sub(tmp).normalize().y, -1, 1))
      }
    }

    // --- Movement
    groundRay.origin.x = t.x; groundRay.origin.y = t.y; groundRay.origin.z = t.z
    const grounded = world.castRay(groundRay, PLAYER.groundRay, true, undefined, undefined, undefined, b) !== null

    // Attacks commit you: barely any steering, plus a step-in lunge during the cut.
    const wading = Math.hypot(t.x - MAP.pond.x, t.z - MAP.pond.z) < MAP.pond.r && t.y < 1.5
    const speed = PLAYER.speed * (runtime.sprinting ? S.multiplier : 1) * (attacking ? 0.1 : 1) * (shielding ? V.shield.moveScale : 1) * (wading ? 0.6 : 1) * (activeBuff() === 'haste' ? RELICS.kinds.haste.speed! : 1)
    let pushX = 0, pushZ = 0
    if (attacking) {
      const cur = COMBO[a.combo]
      const p = a.swingT / cur.duration
      const lunge = p > cur.hitStart - 0.12 && p < cur.hitEnd ? cur.lunge : 0
      pushX = Math.sin(facing.current) * lunge
      pushZ = Math.cos(facing.current) * lunge
    }
    if (dodging) {
      const f = 1 - a.dodgeT / D.duration
      pushX = a.dodgeDir.x * D.speed * f
      pushZ = a.dodgeDir.z * D.speed * f
    }
    // Enemy hits shove the player back.
    const kn = runtime.player.knock
    pushX += kn.x; pushZ += kn.z
    kn.multiplyScalar(Math.exp(-8 * dt))

    const v = b.linvel()
    const blend = 1 - Math.exp(-PLAYER.accel * dt)
    const steer = dodging ? 0 : 1
    const vx = THREE.MathUtils.lerp(v.x, move.x * speed * steer + pushX, blend)
    const vz = THREE.MathUtils.lerp(v.z, move.z * speed * steer + pushZ, blend)
    let vy = grounded && pressed('Space') && !attacking ? (vesper ? V.jump : PLAYER.jump) : v.y
    let fx = vx, fz = vz

    if (vesper) {
      if (grounded) { a.airJumps = 1; a.flipT = Infinity }
      else if (pressed('Space') && a.airJumps > 0 && !a.climbing) { a.airJumps--; vy = V.airJump; a.flipT = 0 }
      if (a.flipT < V.flipTime) a.flipT += dt

      // Wall climb: holding Space while pushing toward a wall right in front.
      const f = facing.current
      const dirX = Math.sin(f), dirZ = Math.cos(f)
      wallRay.origin.x = t.x; wallRay.origin.y = t.y; wallRay.origin.z = t.z
      wallRay.dir.x = dirX; wallRay.dir.y = 0; wallRay.dir.z = dirZ
      const pushing = moving && move.x * dirX + move.z * dirZ > 0.3
      const nearEdge = Math.hypot(t.x - ARENA.center[0], t.z - ARENA.center[1]) > ARENA.radius - 2 // the arena wall isn't climbable
      const wall = pushing && k.held.has('Space') && !shielding && !nearEdge &&
        world.castRay(wallRay, PLAYER.capsuleRadius + V.climbReach, true, undefined, undefined, undefined, b) !== null
      if (wall) {
        vy = V.climbSpeed
        fx = dirX * 1.5; fz = dirZ * 1.5 // hug the wall
        a.airJumps = 1
        a.flipT = Infinity
      } else if (a.climbing && k.held.has('Space')) {
        a.mantleT = 0.3 // topped out: hop up and over the edge
        vy = V.mantle.up
      }
      a.climbing = wall
      if (a.mantleT > 0) { fx = dirX * V.mantle.forward; fz = dirZ * V.mantle.forward }
    }
    b.setLinvel({ x: fx, y: vy, z: fz }, true)

    // Arena backstop: whatever happens (knockback, dodges, low frame rate), stay inside the wall.
    const ox = t.x - ARENA.center[0], oz = t.z - ARENA.center[1]
    const od = Math.hypot(ox, oz)
    if (od > ARENA.radius) {
      const nx = ox / od, nz = oz / od
      b.setTranslation({ x: ARENA.center[0] + nx * ARENA.radius, y: t.y, z: ARENA.center[1] + nz * ARENA.radius }, true)
      const out = Math.max(0, fx * nx + fz * nz)
      b.setLinvel({ x: fx - nx * out, y: vy, z: fz - nz * out }, true)
    }

    if (t.y < -30) { // fell off the world
      b.setTranslation(spawn, true)
      b.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }

    if (vesper && a.aimHold > 0) {
      camera.getWorldDirection(aimDir)
      facing.current = dampAngle(facing.current, Math.atan2(aimDir.x, aimDir.z), 25, dt) // strafe while shooting
    } else if (moving && !attacking && !dodging && !a.climbing) facing.current = dampAngle(facing.current, Math.atan2(move.x, move.z), PLAYER.turnRate, dt)
    if (visual.current) visual.current.rotation.y = facing.current

    const hSpeed = Math.hypot(vx, vz)

    // Wading through the pond: splashes at your feet and a splash sound per stride.
    a.splashT -= dt
    if (wading && grounded && hSpeed > 1 && a.splashT <= 0) {
      a.splashT = 0.32
      sfx.splash()
      for (let i = 0; i < 8; i++) {
        tmp.set(t.x + (Math.random() - 0.5) * 0.6, 0.1, t.z + (Math.random() - 0.5) * 0.6)
        tmp2.set((Math.random() - 0.5) * 2, 2 + Math.random() * 2, (Math.random() - 0.5) * 2)
        emit(tmp, tmp2, 0.5, FX_COLORS.water, 0.06, 1)
      }
    }
    anim.current.state = a.climbing ? 'climb' : !grounded ? 'jump' : hSpeed > 0.5 ? 'run' : 'idle'
    anim.current.speed = Math.min(hSpeed, PLAYER.speed * 1.3)
    anim.current.attack = attacking ? Math.min(1, a.swingT / COMBO[a.combo].duration) : -1
    anim.current.combo = a.combo
    anim.current.dodge = dodging ? a.dodgeT / D.duration : -1
    anim.current.shield = shielding
    anim.current.flip = a.flipT < V.flipTime ? a.flipT / V.flipTime : -1
    if (a.aimHold <= 0) anim.current.aim = -1
    else if (anim.current.aim > 0) anim.current.aim = Math.max(0, anim.current.aim - dt / V.fireRate)

    // --- Supersprint energy trail: particles shed behind the body.
    if (runtime.sprinting && hSpeed > 2) {
      for (let i = 0; i < 3; i++) {
        tmp.set(t.x + (Math.random() - 0.5) * 0.5, t.y - 0.8 + Math.random() * 1.5, t.z + (Math.random() - 0.5) * 0.5)
        tmp2.set(-vx * 0.08, 0.3 + Math.random() * 0.5, -vz * 0.08)
        emit(tmp, tmp2, 0.45, FX_COLORS.energy, 0.09, 1)
      }
    }

    runtime.player.pos.copy(pos)
    runtime.player.facing = facing.current
    runtime.player.interact = k.held.has('KeyE')

    netTick(realDt)

    // Throttled HUD sync (~10Hz), store ignores unchanged snapshots.
    a.hudTimer += dt
    if (a.hudTimer >= 0.1) { a.hudTimer = 0; store.syncHud(hudSnapshot(a, character)) }

    k.pressed.clear()
  })

  /** Online: broadcast our state at a steady 20Hz (fixed-step accumulator, not frame-rate dependent). */
  function netTick(realDt: number) {
    const a = timers.current
    if (!net.online) return
    a.netTimer = Math.min(a.netTimer + realDt, 0.1)
    if (a.netTimer < 0.05) return
    a.netTimer -= 0.05
    sendState(runtime.player.pos, facing.current, anim.current, useGameStore.getState().health)
  }

  // Dev only: window.__dev.tp(x, z, yaw, pitch) jumps the player/camera somewhere (used for screenshots).
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __dev: object }).__dev = {
      store: useGameStore,
      /** Per-frame render stats, plus the heaviest meshes in the scene by triangles × instances. */
      stats() {
        const heavy: { name: string; tris: number; inst: number; total: number; shadow: boolean }[] = []
        scene.traverse((o) => {
          const m = o as THREE.Mesh
          if (!m.isMesh || !m.visible) return
          const g = m.geometry
          const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3
          const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1
          heavy.push({ name: m.name || (m.parent?.name ?? '') || m.type, tris: Math.round(tris), inst, total: Math.round(tris * inst), shadow: m.castShadow })
        })
        heavy.sort((x, y) => y.total - x.total)
        return { render: { ...gl.info.render }, heavy: heavy.slice(0, 12) }
      },
      tp(x: number, z: number, yaw = 0, pitch = 0.35) {
        body.current?.setTranslation({ x, y: 0.9, z }, true)
        runtime.player.pos.set(x, 0.9, z)
        look.current.yaw = yaw
        look.current.pitch = pitch
      },
    }
  }, [look])

  useThirdPersonCamera(body, look)

  return (
    <RigidBody
      ref={body}
      colliders={false}
      position={[spawn.x, spawn.y, spawn.z]}
      enabledRotations={[false, false, false]}
      canSleep={false}
      ccd
    >
      {/* Zero friction so we don't stick to walls; movement is velocity-driven. */}
      <CapsuleCollider args={[PLAYER.capsuleHalfHeight, PLAYER.capsuleRadius]} friction={0} />
      <group ref={visual} position={[0, -(PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius), 0]}>
        <Model anim={anim} />
      </group>
    </RigidBody>
  )
}
