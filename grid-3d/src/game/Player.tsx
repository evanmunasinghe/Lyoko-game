import { useEffect, useMemo, useRef, type ComponentType } from 'react'
import { useFrame } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { axis, useKeyboard } from '../input/useKeyboard'
import { useMouseLook } from '../input/useMouseLook'
import { useGameStore, type HudSync } from '../store/gameStore'
import { KaitoModel } from '../characters/KaitoModel'
import { newAnimState, type AnimState, type CharacterModelProps } from '../characters/types'
import { useThirdPersonCamera } from './useThirdPersonCamera'
import { ABILITY, COMBO, PLAYER, SPAWN, TOWER } from './config'
import { ATTACKER, gameDt, runtime } from './runtime'
import { strike } from './combat'
import { emit, FX_COLORS } from './fx'

const K = ABILITY.katana
const D = ABILITY.dodge
const S = ABILITY.sprint
const T = ABILITY.triplicate
const E = ABILITY.energy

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
}

const round2 = (n: number) => Math.round(n * 100) / 100

function hudSnapshot(a: AbilityTimers): HudSync {
  const e = runtime.energy
  const tripLeft = runtime.triplicateLeft
  return {
    energy: Math.round(e),
    sprinting: runtime.sprinting,
    abilities: {
      katana: {
        active: a.swingT < COMBO[a.combo].duration,
        cooldown: round2(a.katanaCD / K.finisherRest),
        label: a.swingT < COMBO[a.combo].duration ? `CUT ${a.combo + 1}` : 'READY',
      },
      sprint: {
        active: runtime.sprinting,
        cooldown: runtime.sprinting ? 0 : round2(a.sprintCD / S.cooldown),
        label: runtime.sprinting ? 'ACTIVE' : e < S.minEnergy ? 'NO ENERGY' : 'READY',
      },
      triplicate: {
        active: tripLeft > 0,
        cooldown: tripLeft > 0 ? 0 : round2(a.tripCD / T.cooldown),
        label: tripLeft > 0 ? `${Math.ceil(tripLeft)}s` : a.tripCD > 0 ? `${Math.ceil(a.tripCD)}s` : e < T.cost ? 'NO ENERGY' : 'READY',
      },
    },
  }
}

const towerPos = new THREE.Vector3(...TOWER.position)

/** Turn toward the nearest live enemy within the assist cone around `dir`, if any. */
function aimAssist(from: THREE.Vector3, dir: number): number {
  let best = dir
  let bestD: number = K.aimAssist.range
  for (const e of runtime.enemies) {
    if (!e.alive) continue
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
  /** Visual only. Swap for a GLB-backed component implementing CharacterModelProps. */
  model?: ComponentType<CharacterModelProps>
}

/**
 * Player controller: input → velocity on a dynamic capsule body, plus the
 * three abilities. Knows nothing about how the character looks.
 */
export function Player({ model: Model = KaitoModel }: PlayerProps) {
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  const anim = useRef<AnimState>(newAnimState())
  const facing = useRef(Math.PI) // start facing the tower (-Z)
  const timers = useRef<AbilityTimers>({
    katanaCD: 0, swingT: Infinity, swingId: 0, combo: 0, buffered: false,
    dodgeT: Infinity, dodgeCD: 0, dodgeDir: new THREE.Vector3(),
    sprintCD: 0, tripCD: 0, regenDelay: 0, hudTimer: 0,
  })
  const keys = useKeyboard()
  const look = useMouseLook()
  const { world, rapier } = useRapier()

  const groundRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier])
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
      return
    }

    a.katanaCD = Math.max(0, a.katanaCD - dt)
    a.dodgeCD = Math.max(0, a.dodgeCD - dt)
    runtime.player.invuln = Math.max(0, runtime.player.invuln - dt)
    a.sprintCD = Math.max(0, a.sprintCD - dt)
    a.tripCD = Math.max(0, a.tripCD - dt)
    runtime.triplicateLeft = Math.max(0, runtime.triplicateLeft - dt)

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

    // --- Triplicate: Q spends energy and spawns two clones (see Clones.tsx).
    if (pressed('KeyQ') && a.tripCD === 0 && runtime.triplicateLeft === 0 && runtime.energy >= T.cost) {
      runtime.energy -= T.cost
      runtime.triplicateLeft = T.duration
      a.tripCD = T.cooldown
      a.regenDelay = E.regenDelay
    }

    const t = b.translation()
    pos.set(t.x, t.y, t.z)

    // --- Dodge: right click. Quick dash with brief invulnerability; cancels an attack.
    if (pressed('Mouse2') && a.dodgeCD === 0 && a.dodgeT >= D.duration && runtime.energy >= D.cost) {
      runtime.energy -= D.cost
      a.regenDelay = E.regenDelay
      a.dodgeT = 0
      a.dodgeCD = D.duration + D.cooldown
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
    if (pressed('Mouse0') && !dodging) {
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
      // Commit to a direction: steering input, else where the camera looks; then aim-assist onto a nearby enemy.
      const dir = moving ? Math.atan2(move.x, move.z) : Math.atan2(fwd.x, fwd.z)
      facing.current = aimAssist(pos, dir)
    }

    // --- Movement
    groundRay.origin.x = t.x; groundRay.origin.y = t.y; groundRay.origin.z = t.z
    const grounded = world.castRay(groundRay, PLAYER.groundRay, true, undefined, undefined, undefined, b) !== null

    // Attacks commit you: barely any steering, plus a step-in lunge during the cut.
    const speed = PLAYER.speed * (runtime.sprinting ? S.multiplier : 1) * (attacking ? 0.1 : 1)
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
    const vy = grounded && pressed('Space') && !attacking ? PLAYER.jump : v.y
    b.setLinvel({ x: vx, y: vy, z: vz }, true)

    if (t.y < -30) { // fell off the world
      b.setTranslation(SPAWN, true)
      b.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }

    if (moving && !attacking && !dodging) facing.current = dampAngle(facing.current, Math.atan2(move.x, move.z), PLAYER.turnRate, dt)
    if (visual.current) visual.current.rotation.y = facing.current

    const hSpeed = Math.hypot(vx, vz)
    anim.current.state = !grounded ? 'jump' : hSpeed > 0.5 ? 'run' : 'idle'
    anim.current.speed = Math.min(hSpeed, PLAYER.speed * 1.3)
    anim.current.attack = attacking ? Math.min(1, a.swingT / COMBO[a.combo].duration) : -1
    anim.current.combo = a.combo
    anim.current.dodge = dodging ? a.dodgeT / D.duration : -1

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

    if (!store.mission.complete && tmp.set(t.x, 0, t.z).distanceTo(towerPos) < TOWER.reach) store.completeMission()

    // Throttled HUD sync (~10Hz), store ignores unchanged snapshots.
    a.hudTimer += dt
    if (a.hudTimer >= 0.1) { a.hudTimer = 0; store.syncHud(hudSnapshot(a)) }

    k.pressed.clear()
  })

  useThirdPersonCamera(body, look)

  return (
    <RigidBody
      ref={body}
      colliders={false}
      position={[SPAWN.x, SPAWN.y, SPAWN.z]}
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
