import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { AnimState, CharacterModelProps } from './types'
import { BRUTE, PLAYER } from '../game/config'
import { gameDt } from '../game/runtime'
import { hdr, radialTexture } from '../world/glow'
import { matchWorldRotation, solveIK } from './rig'

// Bhima: an original heavy brawler. Feet at y=0, faces +Z, ~1.95 m tall and broad.
// Same jointed rig as the others (hips → spine → chest → head/arms, hips → legs, IK hands and feet),
// with slab-like stone armor, oversized gauntlets and ember-red seams. Visual only.

const HIP_Y = 0.98
const THIGH = 0.45
const SHIN = 0.45
const ANKLE_Y = 0.08
const UPPER_ARM = 0.32
const FOREARM = 0.3
const SHOULDER = new THREE.Vector3(0.3, 0.3, 0) // from the chest joint, ±x
const SHOULDER_Y = HIP_Y + 0.07 + 0.26 + SHOULDER.y

function useMaterials() {
  return useMemo(() => ({
    hide: new THREE.MeshStandardMaterial({ color: '#2a201b', roughness: 0.9 }), // leather undersuit
    stone: new THREE.MeshStandardMaterial({ color: '#3d3c3a', roughness: 0.95, metalness: 0.05, flatShading: true }), // armor slabs
    iron: new THREE.MeshStandardMaterial({ color: '#4a4440', roughness: 0.4, metalness: 0.85 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.35, metalness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: '#7a5038', roughness: 0.7 }),
    glow: new THREE.MeshBasicMaterial({ color: hdr('#ff5a1a', 4), toneMapped: false }),
    shadow: new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.65)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  }), [])
}

const damp = THREE.MathUtils.damp
const _a = new THREE.Vector3(), _w = new THREE.Vector3()
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const smooth = (x: number) => { const k = THREE.MathUtils.clamp(x, 0, 1); return k * k * (3 - 2 * k) }

export function BruteModel({ anim }: CharacterModelProps) {
  const m = useMaterials()
  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const hips = useRef<THREE.Group>(null)
  const spine = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const upperArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [+X right, -X left]
  const foreArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const thigh = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [-X, +X]
  const shin = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const foot = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const fists = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)]

  const s = useMemo(() => ({
    cycle: 0, runW: 0, jumpW: 0, chargeW: 0, lean: 0, hip: 0, twist: 0, heat: 0,
    handR: V3(0.3, 1.0, 0.15), handL: V3(-0.3, 1.0, 0.15),
    footL: V3(-0.15, ANKLE_Y, 0), footR: V3(0.15, ANKLE_Y, 0),
    tR: V3(0, 0, 0), tL: V3(0, 0, 0), tFL: V3(0, 0, 0), tFR: V3(0, 0, 0),
  }), [])

  useFrame(({ clock }, realDt) => {
    const a: AnimState = anim.current
    const dt = gameDt(realDt)
    const h = hips.current, sp = spine.current, bd = body.current
    if (!h || !sp || !bd || !root.current) return
    const t = clock.elapsedTime

    // ---- 1. Weights
    const run = Math.min(a.speed / PLAYER.speed, 1)
    s.runW = damp(s.runW, a.state === 'run' ? run : 0, 8, dt)
    s.jumpW = damp(s.jumpW, a.state === 'jump' ? 1 : 0, 10, dt)
    s.chargeW = damp(s.chargeW, a.charge ? 1 : 0, 14, dt)
    s.cycle += dt * (4.2 + a.speed * 1.1 + s.chargeW * 6)
    const c = s.cycle

    // ---- 2. Locomotion: wide, heavy stance; fists held up like a boxer.
    const stride = 0.42 * s.runW, lift = 0.15 * s.runW
    s.tFL.set(-0.16, ANKLE_Y + Math.max(0, Math.cos(c)) * lift, -0.04 + Math.sin(c) * stride)
    s.tFR.set(0.16, ANKLE_Y + Math.max(0, Math.cos(c + Math.PI)) * lift, 0.04 + Math.sin(c + Math.PI) * stride)
    const swing = Math.sin(c) * 0.16 * s.runW
    s.tR.set(0.3, 1.12 + s.runW * 0.05, 0.2 - swing)
    s.tL.set(-0.3, 1.12 + s.runW * 0.05, 0.2 + swing)
    let lean = 0.08 + s.runW * 0.2
    let hip = -Math.abs(Math.cos(c)) * 0.06 * s.runW + Math.sin(t * 1.5) * 0.01
    let twist = 0
    let heat = 0

    if (s.jumpW > 0.01) {
      const j = s.jumpW
      s.tFL.lerp(_a.set(-0.16, 0.35, 0.1), j); s.tFR.lerp(_a.set(0.16, 0.3, -0.05), j)
      s.tR.lerp(_a.set(0.4, 1.45, 0.1), j); s.tL.lerp(_a.set(-0.4, 1.45, 0.1), j)
    }

    // Punches: wind back, drive the fist out along the facing, recover. 0 = right straight, 1 = left hook.
    if (a.attack >= 0) {
      const atk = BRUTE.combo[Math.min(a.combo, BRUTE.combo.length - 1)]
      const p = a.attack
      const wind = smooth(p / atk.hitStart), out = smooth((p - atk.hitStart) / (atk.hitEnd - atk.hitStart)), back = smooth((p - atk.hitEnd) / (1 - atk.hitEnd))
      const ext = out * (1 - back)
      if (a.combo === 0) {
        s.tR.lerp(_a.set(0.36, 1.15, -0.05), wind * (1 - ext)).lerp(_a.set(0.1, SHOULDER_Y - 0.05, 0.78), ext)
        twist = -0.25 * wind * (1 - ext) + 0.35 * ext
      } else {
        s.tL.lerp(_a.set(-0.6, 1.3, 0.0), wind * (1 - ext)).lerp(_a.set(0.15, SHOULDER_Y - 0.02, 0.7), ext)
        twist = 0.35 * wind * (1 - ext) - 0.5 * ext
      }
      lean += 0.15 * ext
      heat = Math.max(heat, ext)
    }

    // Ground Slam: both fists overhead, then hammered into the ground.
    if (a.slam >= 0) {
      const split = BRUTE.slam.windup / (BRUTE.slam.windup + BRUTE.slam.recover)
      const up = smooth(a.slam / split), down = smooth((a.slam - split) / 0.25)
      const hold = 1 - smooth((a.slam - 0.85) / 0.15)
      s.tR.lerp(_a.set(0.16, 2.15, 0.05), up * (1 - down)).lerp(_a.set(0.2, 0.3, 0.55), down * hold)
      s.tL.lerp(_a.set(-0.16, 2.15, 0.05), up * (1 - down)).lerp(_a.set(-0.2, 0.3, 0.55), down * hold)
      s.tFL.lerp(_a.set(-0.26, ANKLE_Y, -0.1), up); s.tFR.lerp(_a.set(0.26, ANKLE_Y, -0.05), up)
      lean += -0.2 * up * (1 - down) + 0.75 * down * hold
      hip -= 0.32 * down * hold
      heat = Math.max(heat, up)
    }

    // Charge: head down, shoulder first, fists tucked.
    if (s.chargeW > 0.01) {
      const k = s.chargeW
      s.tR.lerp(_a.set(0.18, 1.2, 0.4), k); s.tL.lerp(_a.set(-0.12, 1.1, 0.32), k)
      lean += 0.45 * k
      twist += -0.3 * k
      heat = Math.max(heat, k)
    }

    const k = 1 - Math.exp(-26 * dt)
    s.handR.lerp(s.tR, k); s.handL.lerp(s.tL, k)
    const kf = 1 - Math.exp(-36 * dt)
    s.footL.lerp(s.tFL, kf); s.footR.lerp(s.tFR, kf)
    s.lean = damp(s.lean, lean, 12, dt)
    s.hip = damp(s.hip, hip, 14, dt)
    s.twist = damp(s.twist, twist, 16, dt)
    s.heat = damp(s.heat, heat, 10, dt)

    // ---- 3. Body
    h.position.y = HIP_Y + s.hip
    sp.rotation.set(s.lean, s.twist, 0)
    if (head.current) head.current.rotation.set(-s.lean * 0.7, -s.twist * 0.5, 0)
    root.current.updateWorldMatrix(true, true)

    // ---- 4. Limbs (IK). Elbows out and back, knees forward.
    const ua = upperArm.map((x) => x.current), fa = foreArm.map((x) => x.current)
    if (ua[0] && fa[0]) solveIK(ua[0], fa[0], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handR)), bd.localToWorld(_w.set(1, 0.6, -0.6)))
    if (ua[1] && fa[1]) solveIK(ua[1], fa[1], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handL)), bd.localToWorld(_w.set(-1, 0.6, -0.6)))
    for (const i of [0, 1]) {
      const th = thigh[i].current, sh = shin[i].current, ft = foot[i].current
      if (!th || !sh || !ft) continue
      const f = i === 0 ? s.footL : s.footR
      solveIK(th, sh, THIGH, SHIN, bd.localToWorld(_a.copy(f)), bd.localToWorld(_w.set(f.x * 1.5, 0.6, f.z + 1)))
      matchWorldRotation(ft, bd)
    }

    // ---- 5. Gauntlet cores heat up during attacks.
    m.glow.color.set('#ff5a1a').multiplyScalar(3 + s.heat * 5 + Math.sin(t * 3) * 0.4)
    for (const f of fists) if (f.current) f.current.scale.setScalar(1 + s.heat * 0.25)
  })

  const sides = [1, -1] as const
  return (
    <group ref={root}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow}>
        <planeGeometry args={[1.6, 1.6]} />
      </mesh>
      <group ref={body}>
        <group ref={hips} position={[0, HIP_Y, 0]}>
          {/* Pelvis, heavy belt with a bronze buckle, armored tassets */}
          <mesh position={[0, -0.03, 0]} material={m.hide}><cylinderGeometry args={[0.2, 0.22, 0.18, 16]} /></mesh>
          <mesh position={[0, 0.05, 0]} material={m.iron}><cylinderGeometry args={[0.215, 0.215, 0.07, 16]} /></mesh>
          <RoundedBox args={[0.12, 0.1, 0.04]} radius={0.015} position={[0, 0.05, 0.21]} material={m.bronze} />
          <mesh position={[0, 0.05, 0.232]} material={m.glow}><boxGeometry args={[0.05, 0.015, 0.005]} /></mesh>
          {[-0.13, 0, 0.13].map((x) => (
            <RoundedBox key={x} args={[0.12, 0.2, 0.04]} radius={0.015} position={[x, -0.13, 0.18]} rotation={[0.15, 0, 0]} material={m.stone} />
          ))}

          {/* Legs: [-X, +X] */}
          {([-1, 1] as const).map((side, i) => (
            <group key={side} ref={thigh[i]} position={[side * 0.12, -0.06, 0]}>
              <mesh position={[0, -THIGH / 2, 0]} material={m.hide}><capsuleGeometry args={[0.1, THIGH - 0.12, 4, 10]} /></mesh>
              <RoundedBox args={[0.17, 0.26, 0.08]} radius={0.02} position={[side * 0.02, -0.18, 0.07]} material={m.stone} />
              <group ref={shin[i]} position={[0, -THIGH, 0]}>
                <mesh position={[0, -SHIN / 2, 0]} material={m.hide}><capsuleGeometry args={[0.085, SHIN - 0.12, 4, 10]} /></mesh>
                <mesh position={[0, 0, 0.07]} material={m.iron}><sphereGeometry args={[0.08, 10, 8]} /></mesh>
                <RoundedBox args={[0.14, 0.3, 0.07]} radius={0.02} position={[0, -0.22, 0.06]} material={m.stone} />
                <mesh position={[0, -0.22, 0.097]} material={m.glow}><boxGeometry args={[0.01, 0.2, 0.004]} /></mesh>
                <group ref={foot[i]} position={[0, -SHIN, 0]}>
                  <RoundedBox args={[0.14, 0.09, 0.28]} radius={0.03} position={[0, -0.04, 0.05]} material={m.iron} />
                </group>
              </group>
            </group>
          ))}

          <group ref={spine} position={[0, 0.07, 0]}>
            <mesh position={[0, 0.13, 0]} material={m.hide}><cylinderGeometry args={[0.2, 0.21, 0.24, 16]} /></mesh>
            <group position={[0, 0.26, 0]}>
              {/* Barrel chest under a cracked stone breastplate with an ember core */}
              <RoundedBox args={[0.54, 0.38, 0.32]} radius={0.1} position={[0, 0.14, 0]} material={m.hide} />
              <RoundedBox args={[0.46, 0.3, 0.08]} radius={0.03} position={[0, 0.16, 0.14]} material={m.stone} />
              <mesh position={[0, 0.17, 0.185]} rotation={[0, 0, Math.PI / 4]} material={m.glow}><boxGeometry args={[0.07, 0.07, 0.01]} /></mesh>
              {sides.map((side) => (
                <mesh key={side} position={[side * 0.11, 0.1, 0.183]} rotation={[0, 0, side * 0.9]} material={m.glow}><boxGeometry args={[0.14, 0.008, 0.004]} /></mesh>
              ))}
              {/* Back slab */}
              <RoundedBox args={[0.4, 0.32, 0.08]} radius={0.03} position={[0, 0.15, -0.15]} material={m.stone} />

              {/* Pauldrons: big stacked stone plates */}
              {sides.map((side) => (
                <group key={side} position={[side * 0.31, 0.33, 0]} rotation={[0, 0, side * -0.35]}>
                  <RoundedBox args={[0.22, 0.09, 0.26]} radius={0.03} material={m.stone} />
                  <RoundedBox args={[0.18, 0.07, 0.22]} radius={0.025} position={[side * 0.03, -0.07, 0]} material={m.stone} />
                  <mesh position={[side * 0.02, 0.048, 0]} material={m.bronze}><boxGeometry args={[0.16, 0.01, 0.2]} /></mesh>
                </group>
              ))}

              {/* Head: thick neck, heavy helm with a cheek guard and a glowing visor slit */}
              <group ref={head} position={[0, 0.36, 0.02]}>
                <mesh position={[0, 0.04, 0]} material={m.skin}><cylinderGeometry args={[0.09, 0.11, 0.1, 12]} /></mesh>
                <group position={[0, 0.16, 0]}>
                  <mesh scale={[1, 1.05, 1.05]} material={m.iron}><sphereGeometry args={[0.13, 20, 16]} /></mesh>
                  <RoundedBox args={[0.24, 0.12, 0.08]} radius={0.03} position={[0, -0.05, 0.09]} material={m.stone} />
                  <mesh position={[0, 0.01, 0.128]} material={m.glow}><boxGeometry args={[0.15, 0.018, 0.01]} /></mesh>
                  <mesh position={[0, 0.11, -0.02]} rotation={[-0.3, 0, 0]} material={m.bronze}><boxGeometry args={[0.04, 0.05, 0.22]} /></mesh>
                </group>
              </group>

              {/* Arms: [+X right, -X left]. Bones hang along -Y; IK sets the rotations. */}
              {sides.map((side, i) => (
                <group key={side} ref={upperArm[i]} position={[side * SHOULDER.x, SHOULDER.y, SHOULDER.z]}>
                  <mesh position={[0, -UPPER_ARM / 2, 0]} material={m.skin}><capsuleGeometry args={[0.075, UPPER_ARM - 0.1, 4, 10]} /></mesh>
                  <group ref={foreArm[i]} position={[0, -UPPER_ARM, 0]}>
                    <mesh position={[0, -FOREARM / 2, 0]} material={m.hide}><capsuleGeometry args={[0.07, FOREARM - 0.1, 4, 10]} /></mesh>
                    {/* Gauntlet: iron bracer and an oversized stone fist with an ember knuckle line */}
                    <RoundedBox args={[0.17, 0.2, 0.17]} radius={0.03} position={[0, -FOREARM * 0.6, 0]} material={m.iron} />
                    <mesh position={[0, -FOREARM * 0.6, 0.087]} material={m.glow}><boxGeometry args={[0.012, 0.16, 0.004]} /></mesh>
                    <group position={[0, -FOREARM - 0.03, 0]}>
                      <RoundedBox args={[0.2, 0.17, 0.2]} radius={0.05} material={m.stone} />
                      <mesh ref={fists[i]} position={[0, -0.06, 0.09]} material={m.glow}><boxGeometry args={[0.15, 0.015, 0.02]} /></mesh>
                    </group>
                  </group>
                </group>
              ))}
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}
