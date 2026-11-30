import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { AnimState, CharacterModelProps } from './types'
import { COMBO, PLAYER } from '../game/config'
import { gameDt } from '../game/runtime'
import { hdr, PALETTE, radialTexture } from '../world/glow'

// Kaito: an original digital samurai. Feet at y=0, faces +Z, ~1.85 m tall.
// A jointed rig (hips → spine → chest → arms/head, hips → legs) posed every frame:
// the sword is placed by the pose, both hands are pulled onto its hilt and both
// feet onto the ground with two-bone IK, so grips and footing always look right.
// Purely visual: reads AnimState only.

// ---------- Proportions (metres) ----------
const HIP_Y = 0.95
const THIGH = 0.44
const SHIN = 0.44
const ANKLE_Y = 0.07 // ankle height with the foot flat
const UPPER_ARM = 0.3
const FOREARM = 0.29
const SHOULDER = new THREE.Vector3(0.2, 0.3, 0) // from the chest joint, ±x
const REAR_GRIP = -0.2 // second hand's spot along the hilt (sword local Y)
const BLADE = { base: 0.07, tip: 0.82 }

// ---------- Poses ----------
type V3 = [number, number, number]

/** Everything in character space. Sword side is +X; its local +Y is the blade direction. */
interface Pose {
  grip: THREE.Vector3 // the hand at the guard
  blade: THREE.Quaternion
  twist: number // torso yaw (+ turns the chest toward +X)
  lean: number // torso pitch (+ forward)
  hip: number // hip drop (negative = crouch)
  footL: THREE.Vector3 // ankle targets, -X / +X foot
  footR: THREE.Vector3
  rear: number // 1 = second hand on the hilt (two-handed grip)
}

const UP = new THREE.Vector3(0, 1, 0)
/** Blade orientation from a direction: yaw 0 = forward (+Z), + toward +X; pitch + = up. */
function bladeQ(yaw: number, pitch: number): THREE.Quaternion {
  const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  return new THREE.Quaternion().setFromUnitVectors(UP, d)
}

interface PoseSpec {
  grip: V3; yaw: number; pitch: number
  twist?: number; lean?: number; hip?: number
  step?: number // front (+X) foot forward; rear foot slides back a little
  feet?: [V3, V3]
  rear?: number
}
function pose(p: PoseSpec): Pose {
  const step = p.step ?? 0
  const [fl, fr] = p.feet ?? [[-0.15, ANKLE_Y, -0.14 - step * 0.35], [0.14, ANKLE_Y, 0.14 + step]]
  return {
    grip: new THREE.Vector3(...p.grip), blade: bladeQ(p.yaw, p.pitch),
    twist: p.twist ?? 0, lean: p.lean ?? 0, hip: p.hip ?? 0,
    footL: new THREE.Vector3(...fl), footR: new THREE.Vector3(...fr), rear: p.rear ?? 1,
  }
}

// Chudan-no-kamae: two hands on the hilt, tip pointing at the opponent's throat.
const GUARD = pose({ grip: [0.04, 1.12, 0.3], yaw: 0, pitch: 0.55, twist: 0.12, lean: 0.08, hip: -0.05 })
// Running: one-handed, blade trailing low behind.
const RUN = pose({ grip: [0.3, 0.98, 0.02], yaw: Math.PI, pitch: -0.5, lean: 0.28, hip: -0.04, rear: 0 })
const JUMP = pose({ grip: [0.24, 1.38, 0.12], yaw: 2.8, pitch: 1, lean: 0.1, feet: [[-0.13, 0.42, 0.08], [0.13, 0.3, -0.06]], rear: 0 })
const DODGE = pose({ grip: [0.28, 0.85, -0.05], yaw: Math.PI, pitch: -0.3, lean: 0.55, hip: -0.32, feet: [[-0.2, ANKLE_Y, -0.32], [0.2, ANKLE_Y, 0.25]], rear: 0 })

// Where each move ends, so a chained move starts from it (guard with the front foot still forward).
const CHAIN_START = pose({ grip: [0.04, 1.12, 0.3], yaw: 0, pitch: 0.55, twist: 0.12, lean: 0.1, hip: -0.07, step: 0.15 })

/** Keyframes per combo move, t = 0..1 of the move. Wind-up → cut (fast) → follow-through → back to guard. */
const MOVES: [number, Pose][][] = [
  // 1. Kesa-giri: diagonal cut from high on the sword side down across the body.
  [
    [0, GUARD],
    [0.3, pose({ grip: [0.22, 1.72, 0.06], yaw: 2.4, pitch: 0.9, twist: 0.55, lean: -0.05, hip: -0.03 })],
    [0.45, pose({ grip: [0.02, 1.22, 0.5], yaw: -0.5, pitch: -0.15, twist: -0.2, lean: 0.25, hip: -0.14, step: 0.3 })],
    [0.62, pose({ grip: [-0.22, 0.96, 0.3], yaw: -1.9, pitch: -0.55, twist: -0.6, lean: 0.3, hip: -0.16, step: 0.3 })],
    [1, CHAIN_START],
  ],
  // 2. Yoko-giri: horizontal cut back across, from the far side to the sword side.
  [
    [0, CHAIN_START],
    [0.3, pose({ grip: [-0.3, 1.3, 0.12], yaw: -2.2, pitch: 0.1, twist: -0.7, lean: 0.05, hip: -0.08, step: 0.1 })],
    [0.45, pose({ grip: [0.0, 1.3, 0.5], yaw: 0.2, pitch: 0.05, twist: 0.1, lean: 0.15, hip: -0.12, step: 0.3 })],
    [0.62, pose({ grip: [0.32, 1.3, 0.18], yaw: 1.9, pitch: 0, twist: 0.8, lean: 0.1, hip: -0.12, step: 0.3 })],
    [1, CHAIN_START],
  ],
  // 3. Shomen-uchi finisher: sword raised high overhead, then a straight vertical cut with a deep lunge.
  [
    [0, CHAIN_START],
    [0.38, pose({ grip: [0.05, 1.95, -0.02], yaw: Math.PI, pitch: 1.1, twist: 0.1, lean: -0.15, step: -0.05 })],
    [0.52, pose({ grip: [0, 1.16, 0.6], yaw: 0, pitch: -0.2, lean: 0.4, hip: -0.25, step: 0.45 })],
    [0.72, pose({ grip: [0, 1.02, 0.56], yaw: 0, pitch: -0.4, lean: 0.4, hip: -0.26, step: 0.45 })],
    [1, GUARD],
  ],
]

const smooth = (u: number) => u * u * (3 - 2 * u)

function copyPose(out: Pose, p: Pose) {
  out.grip.copy(p.grip); out.blade.copy(p.blade)
  out.twist = p.twist; out.lean = p.lean; out.hip = p.hip
  out.footL.copy(p.footL); out.footR.copy(p.footR); out.rear = p.rear
}
/** out = a→b at u (positions lerp, blade slerps along the shortest arc). */
function mixPose(out: Pose, a: Pose, b: Pose, u: number) {
  out.grip.lerpVectors(a.grip, b.grip, u)
  out.blade.slerpQuaternions(a.blade, b.blade, u)
  out.twist = THREE.MathUtils.lerp(a.twist, b.twist, u)
  out.lean = THREE.MathUtils.lerp(a.lean, b.lean, u)
  out.hip = THREE.MathUtils.lerp(a.hip, b.hip, u)
  out.footL.lerpVectors(a.footL, b.footL, u)
  out.footR.lerpVectors(a.footR, b.footR, u)
  out.rear = THREE.MathUtils.lerp(a.rear, b.rear, u)
}
function sampleMove(out: Pose, keys: [number, Pose][], t: number) {
  let i = 0
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++
  const [t0, a] = keys[i]
  const [t1, b] = keys[i + 1]
  mixPose(out, a, b, smooth(THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1)))
}
const newPose = (): Pose => { const p = pose({ grip: [0, 0, 0], yaw: 0, pitch: 0 }); copyPose(p, GUARD); return p }

// ---------- Two-bone IK ----------
const _s = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3()
const _dir = new THREE.Vector3(), _perp = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion()
const _bendQ = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0)

/**
 * Bones hang along their local -Y and the lower joint bends about local X.
 * Points the upper bone and bends the lower one so the chain's end reaches
 * `target` (world space), with the middle joint pushed toward `pole` (world).
 * weight < 1 blends from the current (FK) rotations.
 */
function solveIK(upper: THREE.Object3D, lower: THREE.Object3D, l1: number, l2: number, target: THREE.Vector3, pole: THREE.Vector3, weight = 1) {
  if (weight <= 0.001) return
  const parent = upper.parent!
  _s.copy(upper.position)
  _t.copy(target); parent.worldToLocal(_t)
  _p.copy(pole); parent.worldToLocal(_p)

  _dir.subVectors(_t, _s)
  const d = THREE.MathUtils.clamp(_dir.length(), 1e-4, (l1 + l2) * 0.999)
  _dir.normalize()
  // Law of cosines: angle at the root, and the bend at the middle joint.
  const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
  const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1))

  _perp.subVectors(_p, _s)
  _perp.addScaledVector(_dir, -_perp.dot(_dir))
  if (_perp.lengthSq() < 1e-8) _perp.set(0, 0, 1).addScaledVector(_dir, -_dir.z)
  _perp.normalize()

  // Middle joint position, then a frame for the upper bone: -Y along the bone, +Z toward the bend.
  _e.copy(_s).addScaledVector(_dir, Math.cos(a) * l1).addScaledVector(_perp, Math.sin(a) * l1)
  _y.subVectors(_s, _e).normalize()
  _z.copy(_s).addScaledVector(_dir, d).sub(_e) // lower bone direction
  _z.addScaledVector(_y, -_z.dot(_y))
  if (_z.lengthSq() < 1e-8) _z.copy(_perp)
  _z.normalize()
  _x.crossVectors(_y, _z)
  _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
  _bendQ.setFromAxisAngle(_xAxis, -bend)

  if (weight >= 0.999) { upper.quaternion.copy(_q); lower.quaternion.copy(_bendQ) }
  else { upper.quaternion.slerp(_q, weight); lower.quaternion.slerp(_bendQ, weight) }
  upper.updateWorldMatrix(false, true)
}

/** Give `obj` the same world orientation as `ref` (feet flat, fists along the hilt). */
function matchWorldRotation(obj: THREE.Object3D, ref: THREE.Object3D) {
  obj.parent!.getWorldQuaternion(_q2).invert()
  ref.getWorldQuaternion(_q)
  obj.quaternion.copy(_q2.multiply(_q))
}

// ---------- Materials ----------
function useMaterials(variant: CharacterModelProps['variant']) {
  return useMemo(() => {
    const mats = {
      cloth: new THREE.MeshStandardMaterial({ color: '#16283a', roughness: 0.85 }), // kimono / hakama
      clothDark: new THREE.MeshStandardMaterial({ color: '#0c1622', roughness: 0.9 }),
      lacquer: new THREE.MeshStandardMaterial({ color: '#1b2c3d', roughness: 0.28, metalness: 0.55 }), // armor plates
      lacing: new THREE.MeshStandardMaterial({ color: '#8a1c22', roughness: 0.7 }), // odoshi cords between plates
      white: new THREE.MeshStandardMaterial({ color: '#d9e2ea', roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: '#d9b08c', roughness: 0.65 }),
      hair: new THREE.MeshStandardMaterial({ color: '#17110d', roughness: 0.5 }),
      steel: new THREE.MeshStandardMaterial({ color: '#c9d3da', roughness: 0.12, metalness: 1 }),
      gold: new THREE.MeshStandardMaterial({ color: '#b8893a', roughness: 0.3, metalness: 1 }),
      wrap: new THREE.MeshStandardMaterial({ color: '#111114', roughness: 0.95 }),
      glow: new THREE.MeshBasicMaterial({ color: hdr(PALETTE.cyan, 4), toneMapped: false }),
      edge: new THREE.MeshBasicMaterial({ color: hdr(PALETTE.ice, 2.2), toneMapped: false }), // blade edge line
      shadow: new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
    }
    // Hologram look for Triplicate clones: translucent, cyan-lit.
    if (variant === 'clone') {
      for (const mat of Object.values(mats)) {
        mat.transparent = true
        mat.opacity *= 0.55
        if (mat instanceof THREE.MeshStandardMaterial) { mat.emissive.set(PALETTE.cyan); mat.emissiveIntensity = 0.45 }
      }
    }
    return mats
  }, [variant])
}

type Mats = ReturnType<typeof useMaterials>

/** Curved katana blade (with sori), extruded from a side profile. Local +Y = blade direction. */
function useBladeGeometry() {
  return useMemo(() => {
    const len = BLADE.tip - BLADE.base
    const curve = (y: number) => 0.03 * (y / len) ** 2 // spine bows back toward the tip
    const s = new THREE.Shape()
    const N = 12
    for (let i = 0; i <= N; i++) { const y = (i / N) * len; const x = -curve(y) - 0.012; i === 0 ? s.moveTo(x, y) : s.lineTo(x, y) } // spine
    s.lineTo(-curve(len) + 0.016, len - 0.05) // kissaki (point)
    for (let i = N; i >= 0; i--) { const y = (i / N) * (len - 0.05); s.lineTo(-curve(y) + 0.016, y) } // edge
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 })
    g.translate(0, BLADE.base, -0.003)
    return g
  }, [])
}

function Katana({ m }: { m: Mats }) {
  const blade = useBladeGeometry()
  return (
    <>
      <mesh geometry={blade} material={m.steel} />
      {/* Cyan line along the cutting edge: the player's glow accent */}
      <mesh position={[0.017, (BLADE.base + BLADE.tip) / 2 - 0.03, 0]} material={m.edge}>
        <boxGeometry args={[0.003, BLADE.tip - BLADE.base - 0.08, 0.004]} />
      </mesh>
      <mesh position={[0, 0.055, 0]} material={m.gold}><boxGeometry args={[0.034, 0.03, 0.014]} /></mesh>
      {/* Tsuba (guard) */}
      <mesh position={[0, 0.035, 0]} material={m.lacquer}><cylinderGeometry args={[0.042, 0.042, 0.008, 18]} /></mesh>
      {/* Tsuka (hilt): wrapped grip + pommel cap */}
      <mesh position={[0, -0.115, 0]} material={m.wrap}><cylinderGeometry args={[0.016, 0.018, 0.29, 10]} /></mesh>
      {[-0.05, -0.12, -0.19].map((y) => (
        <mesh key={y} position={[0, y, 0]} material={m.white}><torusGeometry args={[0.018, 0.003, 4, 10]} /></mesh>
      ))}
      <mesh position={[0, -0.265, 0]} material={m.gold}><cylinderGeometry args={[0.019, 0.017, 0.016, 10]} /></mesh>
    </>
  )
}

/** Trail ribbon behind the blade, in world space. */
const TRAIL_N = 16
function useTrail() {
  return useMemo(() => {
    const pos = new Float32Array(TRAIL_N * 2 * 3)
    const col = new Float32Array(TRAIL_N * 2 * 3)
    const idx: number[] = []
    for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    geo.setIndex(idx)
    const mat = new THREE.MeshBasicMaterial({
      color: hdr(PALETTE.ice, 2.4), vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.matrixWorldAutoUpdate = false // positions are already world space
    return { mesh, pos, col, geo, strength: 0, active: false }
  }, [])
}

const damp = THREE.MathUtils.damp
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _w = new THREE.Vector3()

export function KaitoModel({ anim, variant = 'default' }: CharacterModelProps) {
  const m = useMaterials(variant)
  const root = useRef<THREE.Group>(null)
  const hips = useRef<THREE.Group>(null)
  const spine = useRef<THREE.Group>(null)
  const chest = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const sword = useRef<THREE.Group>(null)
  const upperArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [+X sword hand, -X]
  const foreArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const hand = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const thigh = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [-X, +X]
  const shin = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const foot = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const tails = useRef<THREE.Group>(null)
  const ponytail = useRef<THREE.Group>(null)
  const skirt = useRef<THREE.Group>(null)

  const state = useMemo(() => ({ cur: newPose(), target: newPose(), tmp: newPose(), cycle: 0, jumpW: 0, runW: 0 }), [])
  const trail = useTrail()
  useLayoutEffect(() => () => { trail.geo.dispose(); (trail.mesh.material as THREE.Material).dispose() }, [trail])

  useFrame(({ clock }, realDt) => {
    const a: AnimState = anim.current
    const dt = gameDt(realDt)
    const r = root.current, h = hips.current, sp = spine.current, ch = chest.current, sw = sword.current
    if (!r || !h || !sp || !ch || !sw) return
    const t = clock.elapsedTime
    const { cur, target, tmp } = state

    // ---- 1. Target pose: locomotion, overridden by dodge / attacks.
    const run = Math.min(a.speed / PLAYER.speed, 1)
    state.runW = damp(state.runW, a.state === 'run' ? run : 0, 10, dt)
    state.jumpW = damp(state.jumpW, a.state === 'jump' ? 1 : 0, 12, dt)
    state.cycle += dt * (5 + a.speed * 1.3)
    mixPose(target, GUARD, RUN, state.runW)
    // Gait: feet swing forward/back and lift on the forward swing; hips bob.
    const c = state.cycle
    const stride = 0.42 * state.runW, lift = 0.18 * state.runW
    target.footL.z += Math.sin(c) * stride; target.footL.y += Math.max(0, Math.cos(c)) * lift
    target.footR.z += Math.sin(c + Math.PI) * stride; target.footR.y += Math.max(0, Math.cos(c + Math.PI)) * lift
    target.hip += -Math.abs(Math.cos(c)) * 0.05 * state.runW + Math.sin(t * 1.8) * 0.008 // + idle breathing
    if (state.jumpW > 0.01) { mixPose(tmp, target, JUMP, state.jumpW); copyPose(target, tmp) }

    let lambda = 14
    if (a.dodge >= 0) {
      mixPose(tmp, target, DODGE, Math.sin(Math.PI * a.dodge)); copyPose(target, tmp)
      lambda = 30
    }
    if (a.attack >= 0) {
      sampleMove(target, MOVES[a.combo] ?? MOVES[0], a.attack)
      lambda = 45 // crisp: the cut itself must stay fast
    }

    // Damped toward the target: smooth transitions between everything above.
    const k = 1 - Math.exp(-lambda * dt)
    mixPose(cur, cur, target, k)

    // ---- 2. Body: hips height, torso twist + lean.
    h.position.y = HIP_Y + cur.hip
    h.rotation.y = cur.twist * 0.3
    sp.rotation.set(cur.lean, cur.twist * 0.7, 0)
    if (head.current) head.current.rotation.set(-cur.lean * 0.6, -cur.twist * 0.5, 0) // eyes stay on the target
    sw.position.copy(cur.grip)
    sw.quaternion.copy(cur.blade)

    // ---- 3. Arms: FK swing for a free arm, then IK onto the hilt.
    const swing = Math.sin(c) * 0.9 * state.runW
    const ua1 = upperArm[1].current, fa1 = foreArm[1].current
    if (ua1 && fa1) { ua1.rotation.set(-swing * 0.8, 0, -0.15); fa1.rotation.set(-0.5 - state.runW * 0.4, 0, 0) }
    r.updateWorldMatrix(true, true)

    const ua0 = upperArm[0].current, fa0 = foreArm[0].current
    if (ua0 && fa0) solveIK(ua0, fa0, UPPER_ARM, FOREARM, sw.localToWorld(_a.set(0, 0, 0)), r.localToWorld(_w.set(0.9, 0.3, -0.5)))
    if (ua1 && fa1) solveIK(ua1, fa1, UPPER_ARM, FOREARM, sw.localToWorld(_a.set(0, REAR_GRIP, 0)), r.localToWorld(_w.set(-0.9, 0.3, -0.5)), cur.rear)
    for (const i of [0, 1]) {
      const hd = hand[i].current
      if (!hd) continue
      // Fists close around the hilt; a free hand just hangs relaxed.
      if (i === 0 || cur.rear > 0.5) matchWorldRotation(hd, sw)
      else hd.rotation.set(0, 0, 0)
    }

    // ---- 4. Legs: IK feet onto their targets, knees forward, feet flat.
    for (const i of [0, 1]) {
      const th = thigh[i].current, sh = shin[i].current, ft = foot[i].current
      if (!th || !sh || !ft) continue
      const f = i === 0 ? cur.footL : cur.footR
      solveIK(th, sh, THIGH, SHIN, r.localToWorld(_a.copy(f)), r.localToWorld(_w.set(f.x * 1.5, 0.6, f.z + 1)))
      matchWorldRotation(ft, r)
    }

    // ---- 5. Cloth: armor skirt, ponytail and headband tails trail with speed.
    const flutter = Math.sin(t * 10) * 0.05
    if (skirt.current) skirt.current.rotation.x = damp(skirt.current.rotation.x, -cur.lean * 0.5, 10, dt)
    if (tails.current) tails.current.rotation.x = 0.35 + state.runW * 0.9 + flutter * 1.5
    if (ponytail.current) ponytail.current.rotation.x = damp(ponytail.current.rotation.x, 0.5 + state.runW * 0.6 + flutter, 8, dt)

    // ---- 6. Sword trail: sample blade base + tip during the cut.
    const move = COMBO[a.combo]
    const cutting = a.attack >= 0 && move && a.attack > move.hitStart - 0.1 && a.attack < move.hitEnd + 0.06
    trail.strength = cutting ? 1 : damp(trail.strength, 0, 14, dt)
    if (dt > 0) {
      const p = trail.pos
      p.copyWithin(6, 0, (TRAIL_N - 1) * 6) // age every sample by one slot
      if (cutting) {
        sw.localToWorld(_a.set(0, BLADE.base + 0.2, 0)); sw.localToWorld(_b.set(0, BLADE.tip, 0))
        const sample = [_a.x, _a.y, _a.z, _b.x, _b.y, _b.z]
        if (!trail.active) for (let i = 0; i < TRAIL_N; i++) p.set(sample, i * 6) // new cut: start collapsed at the blade
        else p.set(sample, 0)
      }
      trail.active = cutting
      for (let i = 0; i < TRAIL_N; i++) {
        const v = (1 - i / (TRAIL_N - 1)) ** 1.5 * trail.strength
        trail.col.set([v * 0.25, v * 0.25, v * 0.25, v, v, v], i * 6) // brighter at the tip edge
      }
      if (!cutting && trail.strength < 0.01) p.fill(0)
      trail.geo.attributes.position.needsUpdate = true
      trail.geo.attributes.color.needsUpdate = true
    }
  })

  const sides = [1, -1] as const
  return (
    <group ref={root}>
      <primitive object={trail.mesh} />
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow}>
        <planeGeometry args={[1.3, 1.3]} />
      </mesh>

      <group ref={sword}><Katana m={m} /></group>

      <group ref={hips} position={[0, HIP_Y, 0]}>
        {/* Obi sash + pelvis */}
        <mesh position={[0, 0.04, 0]} material={m.white}><cylinderGeometry args={[0.17, 0.18, 0.11, 20]} /></mesh>
        <mesh position={[0, -0.04, 0]} material={m.cloth}><cylinderGeometry args={[0.18, 0.2, 0.12, 20]} /></mesh>
        {/* Scabbard (saya) on the free hip */}
        <mesh position={[-0.21, 0.0, -0.05]} rotation={[1.0, 0, 0.12]} material={m.lacquer}><capsuleGeometry args={[0.022, 0.75, 4, 8]} /></mesh>

        {/* Kusazuri: lacquered plates hanging around the hips, with lacing */}
        <group ref={skirt}>
          {[-1.1, -0.4, 0.4, 1.1, Math.PI - 0.5, Math.PI + 0.5].map((ang) => (
            <group key={ang} rotation={[0, ang, 0]}>
              <group position={[0, -0.05, 0.19]} rotation={[0.18, 0, 0]}>
                {[0, 1, 2].map((row) => (
                  <mesh key={row} position={[0, -0.06 - row * 0.075, row * 0.008]} material={m.lacquer}>
                    <boxGeometry args={[0.15, 0.07, 0.015]} />
                  </mesh>
                ))}
                <mesh position={[0, -0.12, -0.002]} material={m.lacing}><boxGeometry args={[0.13, 0.2, 0.01]} /></mesh>
                <mesh position={[0, -0.255, 0.018]} material={m.glow}><boxGeometry args={[0.15, 0.006, 0.004]} /></mesh>
              </group>
            </group>
          ))}
        </group>

        {/* Legs: [-X, +X] */}
        {([-1, 1] as const).map((side, i) => (
          <group key={side} ref={thigh[i]} position={[side * 0.1, -0.04, 0]}>
            {/* Hakama: wide pleated trousers */}
            <mesh position={[0, -THIGH / 2, 0]} material={m.cloth}><cylinderGeometry args={[0.1, 0.13, THIGH, 10]} /></mesh>
            <group ref={shin[i]} position={[0, -THIGH, 0]}>
              <mesh position={[0, -SHIN / 2 + 0.03, 0]} material={m.clothDark}><cylinderGeometry args={[0.12, 0.1, SHIN - 0.06, 10]} /></mesh>
              {/* Suneate: shin guard */}
              <RoundedBox args={[0.1, 0.26, 0.04]} radius={0.015} position={[0, -0.22, 0.07]} material={m.lacquer} />
              <mesh position={[0, -0.22, 0.092]} material={m.glow}><boxGeometry args={[0.012, 0.2, 0.004]} /></mesh>
              <group ref={foot[i]} position={[0, -SHIN, 0]}>
                <RoundedBox args={[0.1, 0.07, 0.25]} radius={0.025} position={[0, -0.035, 0.05]} material={m.wrap} />
                <mesh position={[0, -0.0, 0.0]} material={m.white}><cylinderGeometry args={[0.05, 0.05, 0.05, 10]} /></mesh>
              </group>
            </group>
          </group>
        ))}

        <group ref={spine} position={[0, 0.06, 0]}>
          <mesh position={[0, 0.12, 0]} material={m.cloth}><cylinderGeometry args={[0.16, 0.17, 0.22, 16]} /></mesh>
          <group ref={chest} position={[0, 0.24, 0]}>
            {/* Do: lamellar chest armor, stacked lacquered bands */}
            <RoundedBox args={[0.38, 0.34, 0.24]} radius={0.08} position={[0, 0.14, 0]} material={m.cloth} />
            {[0, 1, 2, 3].map((row) => (
              <RoundedBox key={row} args={[0.4 - row * 0.012, 0.075, 0.26]} radius={0.03} position={[0, 0.0 + row * 0.07, 0.006]} material={m.lacquer} />
            ))}
            <mesh position={[0, 0.27, 0.128]} material={m.glow}><boxGeometry args={[0.3, 0.008, 0.004]} /></mesh>
            {/* Kimono collar */}
            <mesh position={[0, 0.33, 0.02]} material={m.white}><cylinderGeometry args={[0.075, 0.11, 0.06, 14]} /></mesh>

            {/* Sode: layered shoulder plates */}
            {sides.map((side) => (
              <group key={side} position={[side * 0.24, 0.3, 0]} rotation={[0, 0, side * -0.35]}>
                {[0, 1, 2].map((row) => (
                  <RoundedBox key={row} args={[0.06, 0.075, 0.2]} radius={0.015} position={[side * 0.03, -0.03 - row * 0.065, 0]} rotation={[0, 0, side * row * 0.06]} material={m.lacquer} />
                ))}
                <mesh position={[side * 0.062, -0.17, 0]} material={m.glow}><boxGeometry args={[0.004, 0.006, 0.19]} /></mesh>
              </group>
            ))}

            {/* Head */}
            <group ref={head} position={[0, 0.38, 0]}>
              <mesh position={[0, 0.03, 0]} material={m.skin}><cylinderGeometry args={[0.05, 0.055, 0.08, 10]} /></mesh>
              <group position={[0, 0.14, 0]}>
                <mesh material={m.skin} scale={[0.92, 1.05, 1]}><sphereGeometry args={[0.11, 24, 18]} /></mesh>
                <mesh position={[0, 0.02, -0.012]} scale={[0.98, 0.98, 1.04]} material={m.hair}>
                  <sphereGeometry args={[0.112, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
                </mesh>
                {/* Menpo: half-mask over the lower face */}
                <mesh position={[0, -0.05, 0.045]} rotation={[0.25, 0, 0]} material={m.lacquer}>
                  <sphereGeometry args={[0.085, 16, 10, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.45, Math.PI * 0.35]} />
                </mesh>
                {/* Visor glow over the eyes */}
                <mesh position={[0, 0.005, 0.1]} material={m.glow}><boxGeometry args={[0.13, 0.018, 0.012]} /></mesh>
                {/* Hachimaki headband + trailing tails */}
                <mesh position={[0, 0.045, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.white}><torusGeometry args={[0.112, 0.014, 8, 28]} /></mesh>
                <group ref={tails} position={[0, 0.045, -0.11]}>
                  <mesh position={[-0.025, -0.16, 0]} rotation={[0, 0, 0.08]} material={m.white}><boxGeometry args={[0.03, 0.32, 0.006]} /></mesh>
                  <mesh position={[0.025, -0.13, 0]} rotation={[0, 0, -0.08]} material={m.white}><boxGeometry args={[0.03, 0.26, 0.006]} /></mesh>
                </group>
                {/* Topknot ponytail */}
                <group ref={ponytail} position={[0, 0.08, -0.08]}>
                  <mesh material={m.white}><torusGeometry args={[0.022, 0.008, 6, 12]} /></mesh>
                  <mesh position={[0, -0.14, -0.015]} material={m.hair}><coneGeometry args={[0.035, 0.28, 8]} /></mesh>
                </group>
              </group>
            </group>

            {/* Arms: [+X sword hand, -X]. Bones hang along -Y; IK sets the rotations. */}
            {sides.map((side, i) => (
              <group key={side} ref={upperArm[i]} position={[side * SHOULDER.x, SHOULDER.y, SHOULDER.z]}>
                <mesh position={[0, -UPPER_ARM / 2, 0]} material={m.cloth}><capsuleGeometry args={[0.055, UPPER_ARM - 0.08, 4, 10]} /></mesh>
                <group ref={foreArm[i]} position={[0, -UPPER_ARM, 0]}>
                  {/* Kote: armored sleeve */}
                  <mesh position={[0, -FOREARM / 2, 0]} material={m.lacquer}><capsuleGeometry args={[0.045, FOREARM - 0.08, 4, 10]} /></mesh>
                  <mesh position={[0, -FOREARM * 0.7, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.glow}><torusGeometry args={[0.047, 0.004, 4, 16]} /></mesh>
                  <group ref={hand[i]} position={[0, -FOREARM, 0]}>
                    <RoundedBox args={[0.07, 0.09, 0.075]} radius={0.025} material={m.wrap} />
                  </group>
                </group>
              </group>
            ))}
          </group>
        </group>
      </group>
    </group>
  )
}
