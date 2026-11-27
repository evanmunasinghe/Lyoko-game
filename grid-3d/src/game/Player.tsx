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
import { ABILITY, PLAYER, SPAWN, TOWER } from './config'
import { ATTACKER, runtime } from './runtime'
import { strike } from './combat'
import { emit, FX_COLORS } from './fx'
import { SlashArc } from './SlashArc'

const K = ABILITY.katana
const S = ABILITY.sprint
const T = ABILITY.triplicate
const E = ABILITY.energy

// Shortest-path angle damping (handles the -PI/PI wrap).
function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return current + delta * (1 - Math.exp(-lambda * dt))
}

interface AbilityTimers {
  katanaCD: number
  swingT: number // time since swing start; Infinity = not swinging
  swingId: number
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
      katana: { active: a.swingT < K.duration, cooldown: round2(a.katanaCD / K.cooldown), label: a.katanaCD > 0 ? 'SWING' : 'READY' },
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
  const timers = useRef<AbilityTimers>({ katanaCD: 0, swingT: Infinity, swingId: 0, sprintCD: 0, tripCD: 0, regenDelay: 0, hudTimer: 0 })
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

  useFrame((_, dt) => {
    const b = body.current
    const k = keys.current
    const store = useGameStore.getState()
    if (!b || store.phase !== 'playing') { k.pressed.clear(); return }
    const a = timers.current
    const pressed = (...codes: string[]) => codes.some((c) => k.pressed.has(c))

    a.katanaCD = Math.max(0, a.katanaCD - dt)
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

    // --- Katana: left click. With no movement input, cut toward where the camera looks.
    if (pressed('Mouse0') && a.katanaCD === 0) {
      a.katanaCD = K.cooldown
      a.swingT = 0
      a.swingId = ++runtime.swingCounter
      if (!moving) facing.current = Math.atan2(fwd.x, fwd.z)
    }
    const swinging = a.swingT < K.duration
    const t = b.translation()
    pos.set(t.x, t.y, t.z)
    if (swinging) {
      a.swingT += dt
      if (a.swingT >= K.hitStart && a.swingT <= K.hitEnd) strike(ATTACKER.player, a.swingId, pos, facing.current, K)
    }

    // --- Movement
    groundRay.origin.x = t.x; groundRay.origin.y = t.y; groundRay.origin.z = t.z
    const grounded = world.castRay(groundRay, PLAYER.groundRay, true, undefined, undefined, undefined, b) !== null

    const speed = PLAYER.speed * (runtime.sprinting ? S.multiplier : 1) * (swinging ? 0.6 : 1)
    const v = b.linvel()
    const blend = 1 - Math.exp(-PLAYER.accel * dt)
    const vx = THREE.MathUtils.lerp(v.x, move.x * speed, blend)
    const vz = THREE.MathUtils.lerp(v.z, move.z * speed, blend)
    const vy = grounded && pressed('Space') ? PLAYER.jump : v.y
    b.setLinvel({ x: vx, y: vy, z: vz }, true)

    if (t.y < -30) { // fell off the world
      b.setTranslation(SPAWN, true)
      b.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }

    if (moving && !swinging) facing.current = dampAngle(facing.current, Math.atan2(move.x, move.z), PLAYER.turnRate, dt)
    if (visual.current) visual.current.rotation.y = facing.current

    const hSpeed = Math.hypot(vx, vz)
    anim.current.state = !grounded ? 'jump' : hSpeed > 0.5 ? 'run' : 'idle'
    anim.current.speed = Math.min(hSpeed, PLAYER.speed * 1.3)
    anim.current.attack = swinging ? Math.min(1, a.swingT / K.duration) : -1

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
        <SlashArc anim={anim} />
      </group>
    </RigidBody>
  )
}
