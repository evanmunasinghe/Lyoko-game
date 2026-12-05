import { useEffect, useMemo, useRef, type ComponentType } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { axis, useKeyboard } from '../input/useKeyboard'
import { useMouseLook } from '../input/useMouseLook'
import { useGameStore, type HudSync } from '../store/gameStore'
import { KaitoModel } from '../characters/KaitoModel'
import { VesperModel } from '../characters/VesperModel'
import { BruteModel } from '../characters/BruteModel'
import { NethmiModel } from '../characters/NethmiModel'
import { newAnimState, type AnimState, type CharacterModelProps } from '../characters/types'
import { useThirdPersonCamera } from './useThirdPersonCamera'
import { ABILITY, ARENA, BRUTE, COMBO, MAGE, MAP, PLAYER, PVP, RELICS, SPAWN, VESPER, type CharacterId } from './config'
import { enemies, enemyClones, net, send, sendCloneHit, sendHit, sendState } from '../net/net'
import { fireDart, resetDarts, type ShotKind } from './Darts'
import { activeBuff, ATTACKER, gameDt, runtime } from './runtime'
import { damageEnemy, strike } from './combat'
import { burst, emit, FX_COLORS } from './fx'
import * as sfx from '../audio/sfx'
import { useCastShadow } from '../world/shadows'
import { heightAt } from '../world/terrain'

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
  // Bhima
  slamT: number // time since the Ground Slam started; Infinity = not slamming
  slamCD: number
  chargeT: number // time since the Charge started; Infinity = not charging
  chargeCD: number
  chargeId: number // swing id for the charge's single hit
  chargeDir: THREE.Vector3
  // Nethmi
  charmCD: number
  sandCD: number
  castT: number // time since Charm was cast; Infinity = not casting
  flying: boolean
}

const SLAM_TIME = BRUTE.slam.windup + BRUTE.slam.recover

const round2 = (n: number) => Math.round(n * 100) / 100

function hudSnapshot(a: AbilityTimers, character: CharacterId): HudSync {
  const e = runtime.energy
  const tripLeft = runtime.triplicateLeft
  const sprint = {
    active: runtime.sprinting,
    cooldown: runtime.sprinting ? 0 : round2(a.sprintCD / S.cooldown),
    label: runtime.sprinting ? 'ACTIVE' : e < S.minEnergy ? 'NO ENERGY' : 'READY',
  }
  if (character === 'brute') {
    const CB = BRUTE.combo
    const slamming = a.slamT < SLAM_TIME, charging = a.chargeT < BRUTE.charge.duration
    return {
      energy: Math.round(e),
      sprinting: runtime.sprinting,
      abilities: {
        punch: { active: a.swingT < CB[a.combo].duration, cooldown: round2(a.katanaCD / BRUTE.comboRest), label: a.swingT < CB[a.combo].duration ? `PUNCH ${a.combo + 1}` : 'READY' },
        slam: { active: slamming, cooldown: slamming ? 0 : round2(a.slamCD / BRUTE.slam.cooldown), label: slamming ? 'SLAM' : a.slamCD > 0 ? `${Math.ceil(a.slamCD)}s` : e < BRUTE.slam.cost ? 'NO ENERGY' : 'READY' },
        charge: { active: charging, cooldown: charging ? 0 : round2(a.chargeCD / BRUTE.charge.cooldown), label: charging ? 'CHARGING' : a.chargeCD > 0 ? `${Math.ceil(a.chargeCD)}s` : e < BRUTE.charge.cost ? 'NO ENERGY' : 'READY' },
      },
    }
  }
  if (character === 'mage') {
    const M = MAGE, casting = a.castT < M.charm.castTime
    return {
      energy: Math.round(e),
      sprinting: runtime.sprinting,
      abilities: {
        bolts: { active: a.aimHold > 0, cooldown: 0, label: e < M.boltCost ? 'NO ENERGY' : a.aimHold > 0 ? 'CASTING' : 'READY' },
        sand: { active: false, cooldown: round2(a.sandCD / M.sand.cooldown), label: a.sandCD > 0 ? `${Math.ceil(a.sandCD)}s` : e < M.sand.cost ? 'NO ENERGY' : 'READY' },
        charm: { active: casting, cooldown: casting ? 0 : round2(a.charmCD / M.charm.cooldown), label: casting ? 'CHARM' : a.charmCD > 0 ? `${Math.ceil(a.charmCD)}s` : e < M.charm.cost ? 'NO ENERGY' : 'READY' },
        wings: { active: a.flying, cooldown: 0, label: a.flying ? 'FLYING' : e <= M.fly.minEnergy ? 'NO ENERGY' : 'HOLD' },
      },
    }
  }
  if (character === 'vesper') {
    return {
      energy: Math.round(e),
      sprinting: runtime.sprinting,
      abilities: {
        darts: { active: a.aimHold > 0, cooldown: 0, label: e < V.dartCost ? 'NO ENERGY' : a.aimHold > 0 ? 'FIRING' : 'READY' },
        shield: { active: runtime.player.shield, cooldown: 0, label: runtime.player.shield ? 'UP' : e < V.shield.minEnergy ? 'NO ENERGY' : 'READY' },
        sprint: { active: false, cooldown: 0, label: 'HOLD' }, // plain sprint: no energy, no cooldown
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
  const targets = [...runtime.enemies.filter((e) => e.alive), ...enemies()]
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

const MODELS: Record<CharacterId, ComponentType<CharacterModelProps>> = { kaito: KaitoModel, vesper: VesperModel, brute: BruteModel, mage: NethmiModel }

/**
 * Player controller: input → velocity on a dynamic capsule body, plus the
 * three abilities. Knows nothing about how the character looks.
 */
export function Player({ character }: PlayerProps) {
  const Model = MODELS[character]
  const vesper = character === 'vesper'
  const brute = character === 'brute'
  const kaito = character === 'kaito'
  const mage = character === 'mage'
  const CB = brute ? BRUTE.combo : COMBO // melee combo: katana cuts or gauntlet punches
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
    slamT: Infinity, slamCD: 0, chargeT: Infinity, chargeCD: 0, chargeId: 0, chargeDir: new THREE.Vector3(),
    charmCD: 0, sandCD: 0, castT: Infinity, flying: false,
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
    runtime.player.charm.until = 0
    runtime.player.blind.until = 0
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
    a.slamCD = Math.max(0, a.slamCD - dt)
    a.chargeCD = Math.max(0, a.chargeCD - dt)
    a.charmCD = Math.max(0, a.charmCD - dt)
    a.sandCD = Math.max(0, a.sandCD - dt)
    a.castT += dt

    // Charmed by an enemy Nethmi (online): no attacks or abilities, and we drift toward her.
    const charm = runtime.player.charm
    const charmed = performance.now() < charm.until
    if (charmed) for (const c of ['Mouse0', 'Mouse2', 'KeyQ']) { k.pressed.delete(c); k.held.delete(c) }

    // Camera-relative input
    const { yaw } = look.current
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    right.set(Math.cos(yaw), 0, -Math.sin(yaw))
    move.set(0, 0, 0)
      .addScaledVector(fwd, axis(k, 'KeyW', 'KeyS'))
      .addScaledVector(right, axis(k, 'KeyD', 'KeyA'))
    const caster = charmed ? net.remotes.get(charm.from) : undefined
    if (caster && !caster.dead) {
      const dx = caster.pos.x - runtime.player.pos.x, dz = caster.pos.z - runtime.player.pos.z, d = Math.hypot(dx, dz)
      if (d > 1.5) { if (move.lengthSq() > 0) move.normalize(); move.multiplyScalar(1 - MAGE.charm.pull).add(tmp.set(dx / d * MAGE.charm.pull, 0, dz / d * MAGE.charm.pull)) }
    }
    const moving = move.lengthSq() > 0
    if (moving) move.normalize()

    // --- Supersprint (Susantha only): Shift toggles on/off; drains energy; auto-cancels when empty.
    // Everyone else gets a plain hold-to-sprint (see the speed line below).
    const stopSprint = () => { runtime.sprinting = false; a.sprintCD = S.cooldown }
    if (kaito && pressed('ShiftLeft', 'ShiftRight')) {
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
    if (kaito && pressed('KeyQ') && a.tripCD === 0 && runtime.triplicateLeft === 0 && runtime.energy >= T.cost) {
      runtime.energy -= T.cost
      runtime.triplicateLeft = T.duration
      a.tripCD = T.cooldown
      a.regenDelay = E.regenDelay
    }

    const t = b.translation()
    pos.set(t.x, t.y, t.z)

    // --- Dodge: right click. Quick dash with brief invulnerability; cancels an attack.
    if (kaito && pressed('Mouse2') && a.dodgeCD === 0 && a.dodgeT >= D.duration && runtime.energy >= D.cost) {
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
    // --- Bhima: Ground Slam (right click) and Charge (Q). Both lock out punches while they run.
    let slamming = a.slamT < SLAM_TIME, charging = a.chargeT < BRUTE.charge.duration
    if (brute && !slamming && !charging) {
      if (pressed('Mouse2') && a.slamCD === 0 && runtime.energy >= BRUTE.slam.cost) {
        runtime.energy -= BRUTE.slam.cost
        a.regenDelay = E.regenDelay
        a.slamT = 0
        a.slamCD = BRUTE.slam.cooldown
        a.swingT = Infinity
        slamming = true
      } else if (pressed('KeyQ') && a.chargeCD === 0 && runtime.energy >= BRUTE.charge.cost) {
        runtime.energy -= BRUTE.charge.cost
        a.regenDelay = E.regenDelay
        a.chargeT = 0
        a.chargeCD = BRUTE.charge.cooldown
        a.chargeId = ++runtime.swingCounter
        a.swingT = Infinity
        a.chargeDir.set(Math.sin(facing.current = aimAssist(pos, moving ? Math.atan2(move.x, move.z) : Math.atan2(fwd.x, fwd.z))), 0, Math.cos(facing.current))
        sfx.dodge()
        charging = true
      }
    }
    if (slamming) {
      const before = a.slamT
      a.slamT += dt
      if (before < BRUTE.slam.windup && a.slamT >= BRUTE.slam.windup) groundSlam()
      slamming = a.slamT < SLAM_TIME
    }
    if (charging) {
      a.chargeT += dt
      // One hit: the first thing in front is bowled over and the rush stops.
      if (strike(ATTACKER.player, a.chargeId, pos, facing.current, BRUTE.charge.atk) > 0) {
        a.chargeT = Infinity
        runtime.hitStop = Math.max(runtime.hitStop, BRUTE.charge.atk.hitStop)
        runtime.shake = Math.max(runtime.shake, BRUTE.charge.atk.shake)
      }
      charging = a.chargeT < BRUTE.charge.duration
    }

    function groundSlam() {
      const R = BRUTE.slam.radius, atkS = BRUTE.slam.atk
      runtime.shake = Math.max(runtime.shake, atkS.shake)
      runtime.hitStop = Math.max(runtime.hitStop, atkS.hitStop)
      sfx.quake()
      tmp.set(pos.x, 0.2, pos.z)
      burst(tmp, FX_COLORS.spark, 60, 10, 0.16)
      for (let i = 0; i < 36; i++) { // dust ring along the ground
        const ang = (i / 36) * Math.PI * 2
        tmp2.set(Math.cos(ang) * 9, 0.6, Math.sin(ang) * 9)
        emit(tmp, tmp2, 0.5, FX_COLORS.spark, 0.12, 3)
      }
      for (const e of runtime.enemies) {
        if (!e.alive || e.charm > 0) continue
        const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z, d = Math.hypot(dx, dz)
        if (d > R + (e.radius ?? 0) || Math.abs(e.pos.y - pos.y) > 3 + (e.radius ?? 0)) continue
        damageEnemy(e, atkS, d > 0.01 ? dx / d : 0, d > 0.01 ? dz / d : 1)
      }
      for (const r of enemies()) {
        const dx = r.pos.x - pos.x, dz = r.pos.z - pos.z, d = Math.hypot(dx, dz)
        if (d > R || Math.abs(r.pos.y - pos.y) > 2.5) continue
        sendHit(r, atkS.damage * PVP.katanaDamage, d > 0.01 ? dx / d : 0, d > 0.01 ? dz / d : 1, atkS.knock)
      }
      for (const { r, i, pos: cp } of enemyClones()) {
        if (Math.hypot(cp.x - pos.x, cp.z - pos.z) <= R && Math.abs(cp.y - pos.y) <= 2.5) sendCloneHit(r, i, cp)
      }
    }

    const atk = CB[a.combo]
    let attacking = a.swingT < atk.duration
    if (!vesper && !mage && !slamming && !charging && pressed('Mouse0') && !dodging) {
      if (attacking) { if (a.swingT / atk.duration >= K.comboWindow) a.buffered = true }
      else if (a.katanaCD === 0) startAttack(0)
    }
    if (attacking) {
      a.swingT += dt
      const p = a.swingT / atk.duration
      if (p >= atk.hitStart && p <= atk.hitEnd) strike(ATTACKER.player, a.swingId, pos, facing.current, atk)
      const last = a.combo === CB.length - 1
      if (a.buffered && !last && p >= atk.chainAt) startAttack(a.combo + 1)
      else if (a.swingT >= atk.duration) {
        a.swingT = Infinity
        if (last) a.katanaCD = brute ? BRUTE.comboRest : K.finisherRest
      }
      attacking = a.swingT < CB[a.combo].duration
    }

    function startAttack(i: number) {
      a.combo = i
      a.swingT = 0
      a.buffered = false
      a.swingId = ++runtime.swingCounter
      sfx.swing(brute ? 0 : i)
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

      if (k.held.has('Mouse0') && !shielding && a.fireCD === 0 && runtime.energy >= V.dartCost) shoot('dart', V.dartCost, V.fireRate)
    }

    // --- Nethmi: arcane bolts (hold left click) and Charm (Q).
    if (mage) {
      if (k.held.has('Mouse0') && a.fireCD === 0 && runtime.energy >= MAGE.boltCost) shoot('bolt', MAGE.boltCost, MAGE.fireRate)
      if (pressed('Mouse2') && a.sandCD === 0 && runtime.energy >= MAGE.sand.cost) throwSand()
      if (pressed('KeyQ') && a.charmCD === 0 && runtime.energy >= MAGE.charm.cost) castCharm()
    }

    /** Facing for a cone cast (steering, else camera), and a test for points inside that cone. */
    function aimCone(range: number, arc: number) {
      const f = facing.current = moving ? Math.atan2(move.x, move.z) : Math.atan2(fwd.x, fwd.z)
      const fx = Math.sin(f), fz = Math.cos(f), minDot = Math.cos(arc / 2)
      const inCone = (p: THREE.Vector3) => {
        const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz)
        return d <= range && Math.abs(p.y - pos.y) < 4 && (d < 1e-3 || (dx * fx + dz * fz) / d >= minDot)
      }
      return { f, inCone }
    }

    /** Sand: a fistful in the face. Drones in the cone are stunned; enemy players are blinded. */
    function throwSand() {
      const S = MAGE.sand
      runtime.energy -= S.cost
      a.regenDelay = E.regenDelay
      a.sandCD = S.cooldown
      const { f, inCone } = aimCone(S.range, S.arc)
      for (const e of runtime.enemies) {
        if (!e.alive || e.boss || e.charm > 0 || !inCone(e.pos)) continue
        e.stun = Math.max(e.stun, S.droneStun)
        e.mode = 'move'
        burst(e.pos, FX_COLORS.sand, 14, 3)
      }
      for (const r of enemies()) {
        if (!inCone(r.pos)) continue
        send({ t: 'blind', to: r.id, d: S.blind })
        burst(r.pos, FX_COLORS.sand, 14, 3)
      }
      for (let i = 0; i < 30; i++) { // a spray of grit along the cone
        const ang = f + (Math.random() - 0.5) * S.arc
        tmp2.set(Math.sin(ang) * S.range * 2, Math.random() * 2, Math.cos(ang) * S.range * 2)
        emit(pos, tmp2, 0.4, FX_COLORS.sand, 0.08, 1)
      }
      sfx.dodge()
    }

    /** Fire a dart or bolt through the crosshair, from the right wrist / staff. */
    function shoot(kind: ShotKind, cost: number, rate: number) {
      runtime.energy -= cost
      a.regenDelay = E.regenDelay
      a.fireCD = rate
      a.aimHold = 0.5
      // Aim through the crosshair: first thing the camera ray hits, else far out along it.
      camera.getWorldDirection(aimDir)
      const c = camera.position
      aimRay.origin.x = c.x; aimRay.origin.y = c.y; aimRay.origin.z = c.z
      aimRay.dir.x = aimDir.x; aimRay.dir.y = aimDir.y; aimRay.dir.z = aimDir.z
      const hit = world.castRay(aimRay, V.aimRange, true, undefined, undefined, undefined, b ?? undefined)
      tmp2.copy(c).addScaledVector(aimDir, hit ? hit.timeOfImpact : V.aimRange)
      facing.current = Math.atan2(aimDir.x, aimDir.z)
      // Right wrist: ahead and to the +X side of the facing, at chest height.
      const f = facing.current
      tmp.set(t.x + Math.sin(f) * 0.45 - Math.cos(f) * 0.22, t.y + 0.45, t.z + Math.cos(f) * 0.45 + Math.sin(f) * 0.22)
      fireDart(tmp, tmp2, true, kind)
      sfx.dart()
      if (net.online) send({ t: 'dart', a: tmp.toArray(), b: tmp2.toArray(), k: kind })
      anim.current.aim = 1
      anim.current.aimPitch = Math.asin(THREE.MathUtils.clamp(tmp2.sub(tmp).normalize().y, -1, 1))
    }

    /** Charm: everything in a cone ahead. Drones fight for us; enemy players can't attack for a moment. */
    function castCharm() {
      const C = MAGE.charm
      runtime.energy -= C.cost
      a.regenDelay = E.regenDelay
      a.charmCD = C.cooldown
      a.castT = 0
      a.swingT = Infinity
      const { f, inCone } = aimCone(C.range, C.arc)
      let n = 0
      for (const e of runtime.enemies) {
        if (!e.alive || e.boss || !inCone(e.pos)) continue
        e.charm = C.droneTime
        e.mode = 'move'
        e.stun = 0
        burst(e.pos, FX_COLORS.charm, 20, 4)
        n++
      }
      for (const r of enemies()) {
        if (!inCone(r.pos)) continue
        send({ t: 'charm', to: r.id, d: C.pvpTime })
        burst(r.pos, FX_COLORS.charm, 20, 4)
        n++
      }
      for (let i = 0; i < 24; i++) { // a fan of pink sparks along the cone
        const ang = f + (Math.random() - 0.5) * C.arc
        tmp2.set(Math.sin(ang) * C.range * 1.6, Math.random() * 1.5, Math.cos(ang) * C.range * 1.6)
        emit(pos, tmp2, 0.6, FX_COLORS.charm, 0.1, 2)
      }
      sfx.shield(false)
      if (n > 0) sfx.score()
    }

    // --- Movement
    groundRay.origin.x = t.x; groundRay.origin.y = t.y; groundRay.origin.z = t.z
    const grounded = world.castRay(groundRay, PLAYER.groundRay, true, undefined, undefined, undefined, b) !== null

    // Attacks commit you: barely any steering, plus a step-in lunge during the cut.
    const wading = Math.hypot(t.x - MAP.pond.x, t.z - MAP.pond.z) < MAP.pond.r && t.y < 1.5
    const speed = PLAYER.speed * (runtime.sprinting ? S.multiplier : !kaito && (k.held.has('ShiftLeft') || k.held.has('ShiftRight')) ? S.normal : 1) * (attacking ? 0.1 : 1) * (shielding ? V.shield.moveScale : 1) * (wading ? 0.6 : 1) * (activeBuff() === 'haste' ? RELICS.kinds.haste.speed! : 1) * (brute ? BRUTE.speed : 1) * (slamming ? 0.05 : 1) * (mage && !grounded ? MAGE.fly.airSpeed : 1)
    let pushX = 0, pushZ = 0
    if (attacking) {
      const cur = CB[a.combo]
      const p = a.swingT / cur.duration
      const lunge = p > cur.hitStart - 0.12 && p < cur.hitEnd ? cur.lunge : 0
      pushX = Math.sin(facing.current) * lunge
      pushZ = Math.cos(facing.current) * lunge
    }
    if (charging) { pushX = a.chargeDir.x * BRUTE.charge.speed; pushZ = a.chargeDir.z * BRUTE.charge.speed }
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
    const steer = dodging || charging ? 0 : 1
    const vx = THREE.MathUtils.lerp(v.x, move.x * speed * steer + pushX, blend)
    const vz = THREE.MathUtils.lerp(v.z, move.z * speed * steer + pushZ, blend)
    let vy = grounded && pressed('Space') && !attacking && !slamming && !charging ? (vesper ? V.jump : PLAYER.jump) : v.y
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
    // Nethmi's wings: hold Space in the air to flap upward (drains energy); otherwise glide down slowly.
    a.flying = false
    if (mage && !grounded) {
      const F = MAGE.fly
      if (k.held.has('Space') && runtime.energy > F.minEnergy) {
        a.flying = true
        vy = THREE.MathUtils.lerp(vy, F.lift, 1 - Math.exp(-6 * dt))
        runtime.energy = Math.max(0, runtime.energy - F.drain * dt)
        a.regenDelay = E.regenDelay
      } else vy = Math.max(vy, -F.glideFall)
      if (t.y > heightAt(t.x, t.z) + F.maxHeight) vy = Math.min(vy, 0) // height cap: no hiding in the sky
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

    if ((vesper || mage) && a.aimHold > 0) {
      camera.getWorldDirection(aimDir)
      facing.current = dampAngle(facing.current, Math.atan2(aimDir.x, aimDir.z), 25, dt) // strafe while shooting
    } else if (moving && !attacking && !dodging && !slamming && !charging && !a.climbing) facing.current = dampAngle(facing.current, Math.atan2(move.x, move.z), PLAYER.turnRate, dt)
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
    anim.current.attack = attacking ? Math.min(1, a.swingT / CB[a.combo].duration) : -1
    anim.current.slam = slamming ? Math.min(1, a.slamT / SLAM_TIME) : -1
    anim.current.charge = charging
    anim.current.combo = a.combo
    anim.current.dodge = dodging ? a.dodgeT / D.duration : -1
    anim.current.shield = shielding
    anim.current.flip = a.flipT < V.flipTime ? a.flipT / V.flipTime : -1
    anim.current.fly = a.flying
    anim.current.cast = a.castT < MAGE.charm.castTime ? a.castT / MAGE.charm.castTime : -1
    if (a.aimHold <= 0) anim.current.aim = -1
    else if (anim.current.aim > 0) anim.current.aim = Math.max(0, anim.current.aim - dt / (mage ? MAGE.fireRate : V.fireRate))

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
    const { health, maxHealth } = useGameStore.getState()
    sendState(runtime.player.pos, facing.current, anim.current, Math.round((health / maxHealth) * 100)) // hp as % of max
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
        body.current?.setTranslation({ x, y: heightAt(x, z) + 0.9, z }, true)
        runtime.player.pos.set(x, heightAt(x, z) + 0.9, z)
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
