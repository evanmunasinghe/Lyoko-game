import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { AnimState, CharacterModelProps } from './types'
import { PLAYER } from '../game/config'
import { gameDt } from '../game/runtime'
import { hdr, radialTexture } from '../world/glow'
import { matchWorldRotation, solveIK } from './rig'

// Nethmi: an original wing mage. Feet at y=0, faces +Z, ~1.75 m tall.
// Same jointed rig layout as Vesper (hips → spine → chest → head/arms, hips → legs, IK hands and feet).
// Long robe, a staff with a glowing orb in the right hand, and two feathered wings on the back
// that fold on the ground, spread to glide and beat while flying. Visual only.

const HIP_Y = 0.9
const THIGH = 0.42
const SHIN = 0.42
const ANKLE_Y = 0.07
const UPPER_ARM = 0.27
const FOREARM = 0.26
const SHOULDER = new THREE.Vector3(0.17, 0.27, 0) // from the chest joint, ±x
const SHOULDER_Y = HIP_Y + 0.06 + 0.24 + SHOULDER.y
const FEATHERS = [0.95, 0.85, 0.72, 0.58, 0.44] // lengths, leading edge first

const VIOLET = '#d77dff'

function useMaterials() {
  return useMemo(() => ({
    robe: new THREE.MeshStandardMaterial({ color: '#3a2350', roughness: 0.85, side: THREE.DoubleSide }),
    robeDark: new THREE.MeshStandardMaterial({ color: '#1e1229', roughness: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: '#b98667', roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: '#140c10', roughness: 0.6 }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9a45a', roughness: 0.3, metalness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: '#3b2a20', roughness: 0.7 }),
    feather: new THREE.MeshStandardMaterial({ color: '#ece6f7', roughness: 0.6, emissive: new THREE.Color('#8a5cc0'), emissiveIntensity: 0.25, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: hdr(VIOLET, 4), toneMapped: false }),
    halo: new THREE.SpriteMaterial({ map: radialTexture('rgba(215,125,255,0.9)', 'rgba(215,125,255,0)'), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    shadow: new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  }), [])
}

const damp = THREE.MathUtils.damp
const _a = new THREE.Vector3(), _w = new THREE.Vector3()
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export function NethmiModel({ anim }: CharacterModelProps) {
  const m = useMaterials()
  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null) // character space: IK targets live here
  const hips = useRef<THREE.Group>(null)
  const spine = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const skirt = useRef<THREE.Group>(null)
  const staff = useRef<THREE.Group>(null)
  const orb = useRef<THREE.Sprite>(null)
  const palm = useRef<THREE.Sprite>(null)
  const wing = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [+X, -X]
  const upperArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [+X staff, -X casting hand]
  const foreArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const thigh = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [-X, +X]
  const shin = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const foot = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]

  // Damped working values, so every state change blends.
  const s = useMemo(() => ({
    cycle: 0, runW: 0, airW: 0, flyW: 0, aimW: 0, castW: 0, lean: 0, hip: 0, beat: 0,
    wingYaw: 1.35, wingRoll: -0.45,
    handR: V3(0.23, 0.9, 0.12), handL: V3(-0.23, 0.9, 0.05),
    footL: V3(-0.11, ANKLE_Y, 0), footR: V3(0.11, ANKLE_Y, 0),
    tR: V3(0, 0, 0), tL: V3(0, 0, 0), tFL: V3(0, 0, 0), tFR: V3(0, 0, 0),
  }), [])

  useFrame(({ clock }, realDt) => {
    const a: AnimState = anim.current
    const dt = gameDt(realDt)
    const r = root.current, h = hips.current, sp = spine.current, bd = body.current
    if (!r || !h || !sp || !bd) return
    const t = clock.elapsedTime

    // ---- 1. State weights
    const run = Math.min(a.speed / PLAYER.speed, 1)
    const air = a.state === 'jump' || a.state === 'climb'
    s.runW = damp(s.runW, a.state === 'run' ? run : 0, 10, dt)
    s.airW = damp(s.airW, air ? 1 : 0, 8, dt)
    s.flyW = damp(s.flyW, a.fly ? 1 : 0, 10, dt)
    s.aimW = damp(s.aimW, a.aim >= 0 ? 1 : 0, 20, dt)
    s.castW = damp(s.castW, a.cast >= 0 ? 1 : 0, 18, dt)
    s.cycle += dt * (5 + a.speed * 1.2)
    const c = s.cycle

    // ---- 2. Targets: walk, then air / aim / cast layered over.
    const stride = 0.32 * s.runW, lift = 0.14 * s.runW
    s.tFL.set(-0.11, ANKLE_Y + Math.max(0, Math.cos(c)) * lift, -0.03 + Math.sin(c) * stride)
    s.tFR.set(0.11, ANKLE_Y + Math.max(0, Math.cos(c + Math.PI)) * lift, 0.03 + Math.sin(c + Math.PI) * stride)
    const swing = Math.sin(c) * 0.18 * s.runW
    s.tR.set(0.23, 0.92, 0.12 - swing * 0.5) // staff hand swings less
    s.tL.set(-0.23, 0.9 + s.runW * 0.06, 0.05 + swing)
    let lean = 0.03 + s.runW * 0.2
    let hip = -Math.abs(Math.cos(c)) * 0.04 * s.runW + Math.sin(t * 1.6) * 0.008

    if (s.airW > 0.01) {
      // Airborne: legs trail behind, body tips forward into the flight.
      const k = s.airW
      s.tFL.lerp(_a.set(-0.1, 0.22, -0.22), k); s.tFR.lerp(_a.set(0.1, 0.3, -0.16), k)
      s.tL.lerp(_a.set(-0.32, 1.05, -0.05), k)
      lean += (0.15 + run * 0.35) * k
    }
    if (s.aimW > 0.01) {
      // Staff thrust out along the aim; each bolt kicks it back a little.
      const p = a.aimPitch, kick = Math.max(0, a.aim) * 0.06
      const reach = 0.5 - kick
      s.tR.lerp(_a.set(0.12, SHOULDER_Y - 0.04 + Math.sin(p) * reach, 0.05 + Math.cos(p) * reach), s.aimW)
      lean = THREE.MathUtils.lerp(lean, 0.05 - p * 0.2, s.aimW)
    }
    if (s.castW > 0.01) {
      // Charm: the free hand sweeps forward, palm out.
      const sweep = a.cast >= 0 ? a.cast : 1
      s.tL.lerp(_a.set(-0.05 + sweep * 0.1, 1.38, 0.45), s.castW)
      lean = THREE.MathUtils.lerp(lean, 0.12, s.castW)
    }

    const k = 1 - Math.exp(-26 * dt)
    s.handR.lerp(s.tR, k); s.handL.lerp(s.tL, k)
    const kf = 1 - Math.exp(-36 * dt)
    s.footL.lerp(s.tFL, kf); s.footR.lerp(s.tFR, kf)
    s.lean = damp(s.lean, lean, 10, dt)
    s.hip = damp(s.hip, hip, 14, dt)

    // ---- 3. Body
    h.position.y = HIP_Y + s.hip
    sp.rotation.set(s.lean, 0, 0)
    if (head.current) head.current.rotation.set(-s.lean * 0.6 - a.aimPitch * 0.4 * s.aimW, 0, 0)
    if (skirt.current) skirt.current.rotation.x = damp(skirt.current.rotation.x, -s.runW * 0.18 - s.airW * 0.35 + Math.sin(t * 7) * 0.02 * (s.runW + s.airW), 8, dt)
    r.updateWorldMatrix(true, true)

    // ---- 4. Limbs: IK onto the targets. Elbows out and back, knees forward.
    const ua = upperArm.map((x) => x.current), fa = foreArm.map((x) => x.current)
    if (ua[0] && fa[0]) solveIK(ua[0], fa[0], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handR)), bd.localToWorld(_w.set(0.8, 0.5, -0.6)))
    if (ua[1] && fa[1]) solveIK(ua[1], fa[1], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handL)), bd.localToWorld(_w.set(-0.8, 0.5, -0.6)))
    for (const i of [0, 1]) {
      const th = thigh[i].current, sh = shin[i].current, ft = foot[i].current
      if (!th || !sh || !ft) continue
      const f = i === 0 ? s.footL : s.footR
      solveIK(th, sh, THIGH, SHIN, bd.localToWorld(_a.copy(f)), bd.localToWorld(_w.set(f.x * 1.5, 0.6, f.z + 1)))
      matchWorldRotation(ft, bd)
    }
    // Staff stays upright in the hand, tipping forward toward the aim.
    if (staff.current) {
      matchWorldRotation(staff.current, bd)
      staff.current.rotateX(s.aimW * (1.35 - a.aimPitch))
    }

    // ---- 5. Wings: folded down the back → spread to glide → beating to fly.
    let yaw = 1.35, roll = -0.45 // folded
    if (s.airW > 0.01) { yaw = THREE.MathUtils.lerp(yaw, 0.3, s.airW); roll = THREE.MathUtils.lerp(roll, 0.12, s.airW) }
    s.beat += dt * 13 * s.flyW
    roll += Math.sin(s.beat) * 0.75 * s.flyW
    yaw -= Math.max(0, Math.sin(s.beat)) * 0.15 * s.flyW
    yaw += Math.sin(t * 1.3) * 0.03 * (1 - s.airW) // a resting breath
    s.wingYaw = damp(s.wingYaw, yaw, 14, dt)
    s.wingRoll = a.fly ? roll : damp(s.wingRoll, roll, 10, dt)
    wing.forEach((w, i) => {
      const side = i === 0 ? 1 : -1
      if (w.current) w.current.rotation.set(0, side * s.wingYaw, side * s.wingRoll)
    })

    // ---- 6. Magic glows
    if (orb.current) orb.current.scale.setScalar(0.32 + s.aimW * 0.12 + Math.max(0, a.aim) * 0.25 + Math.sin(t * 4) * 0.03)
    if (palm.current) {
      palm.current.visible = s.castW > 0.02
      palm.current.scale.setScalar(0.15 + s.castW * 0.45)
    }
  })

  const sides = [1, -1] as const
  return (
    <group ref={root}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow}>
        <planeGeometry args={[1.3, 1.3]} />
      </mesh>

      <group ref={body}>
        <group ref={hips} position={[0, HIP_Y, 0]}>
          {/* Sash and the robe's skirt, flaring to the shins */}
          <mesh position={[0, 0.02, 0]} material={m.robeDark}><cylinderGeometry args={[0.16, 0.17, 0.1, 18]} /></mesh>
          <mesh position={[0, 0.02, 0.15]} material={m.glow}><boxGeometry args={[0.04, 0.04, 0.01]} /></mesh>
          <group ref={skirt}>
            <mesh position={[0, -0.33, 0]} material={m.robe}><cylinderGeometry args={[0.17, 0.3, 0.62, 22, 1, true]} /></mesh>
            <mesh position={[0, -0.64, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.glow}><torusGeometry args={[0.3, 0.006, 6, 40]} /></mesh>
          </group>

          {/* Legs: [-X, +X], mostly hidden by the robe */}
          {([-1, 1] as const).map((side, i) => (
            <group key={side} ref={thigh[i]} position={[side * 0.08, -0.05, 0]}>
              <mesh position={[0, -THIGH / 2, 0]} material={m.robeDark}><capsuleGeometry args={[0.065, THIGH - 0.1, 4, 10]} /></mesh>
              <group ref={shin[i]} position={[0, -THIGH, 0]}>
                <mesh position={[0, -SHIN / 2, 0]} material={m.robeDark}><capsuleGeometry args={[0.052, SHIN - 0.1, 4, 10]} /></mesh>
                <group ref={foot[i]} position={[0, -SHIN, 0]}>
                  <RoundedBox args={[0.08, 0.06, 0.22]} radius={0.025} position={[0, -0.03, 0.05]} material={m.robeDark} />
                  <mesh position={[0, -0.005, 0.02]} material={m.gold}><boxGeometry args={[0.082, 0.012, 0.05]} /></mesh>
                </group>
              </group>
            </group>
          ))}

          <group ref={spine} position={[0, 0.06, 0]}>
            <mesh position={[0, 0.12, 0]} material={m.robe}><cylinderGeometry args={[0.125, 0.15, 0.22, 16]} /></mesh>
            <group position={[0, 0.24, 0]}>
              {/* Torso: fitted robe, a gold collar with a violet gem */}
              <RoundedBox args={[0.3, 0.3, 0.19]} radius={0.07} position={[0, 0.12, 0]} material={m.robe} />
              <mesh position={[0, 0.25, 0.02]} rotation={[Math.PI / 2, 0, 0]} material={m.gold}><torusGeometry args={[0.1, 0.014, 8, 24]} /></mesh>
              <mesh position={[0, 0.2, 0.1]} material={m.glow}><octahedronGeometry args={[0.025]} /></mesh>
              {sides.map((side) => (
                <mesh key={side} position={[side * 0.17, 0.27, 0]} material={m.robeDark}><sphereGeometry args={[0.07, 14, 10]} /></mesh>
              ))}

              {/* Wings: roots between the shoulder blades. Each feather hangs off the pivot along ±X. */}
              {sides.map((side, i) => (
                <group key={side} ref={wing[i]} position={[side * 0.06, 0.2, -0.11]}>
                  <group scale={[side, 1, 1]}>
                    <mesh position={[0.05, 0, 0]} material={m.feather}><sphereGeometry args={[0.07, 12, 8]} /></mesh>
                    {FEATHERS.map((len, f) => (
                      <group key={f} rotation={[0, 0, -0.18 * f - 0.05]}>
                        <mesh position={[len / 2 + 0.04, 0, -0.012 * f]} material={m.feather}><planeGeometry args={[len, 0.17 - f * 0.012]} /></mesh>
                        {f === 0 && <mesh position={[len / 2 + 0.04, 0.085, 0]} material={m.glow}><boxGeometry args={[len, 0.008, 0.004]} /></mesh>}
                      </group>
                    ))}
                  </group>
                </group>
              ))}

              {/* Head: long dark hair, a gold circlet with a glowing stone */}
              <group ref={head} position={[0, 0.33, 0]}>
                <mesh position={[0, 0.04, 0]} material={m.skin}><cylinderGeometry args={[0.045, 0.055, 0.08, 10]} /></mesh>
                <group position={[0, 0.15, 0]}>
                  <mesh scale={[0.88, 1.05, 0.95]} material={m.skin}><sphereGeometry args={[0.1, 24, 18]} /></mesh>
                  <mesh position={[0, 0.02, -0.02]} scale={[0.98, 1.08, 1.05]} material={m.hair}>
                    <sphereGeometry args={[0.105, 24, 16, Math.PI * 0.3, Math.PI * 1.4, 0, Math.PI * 0.7]} />
                  </mesh>
                  <mesh position={[0, -0.16, -0.07]} rotation={[0.15, 0, 0]} material={m.hair}><boxGeometry args={[0.17, 0.3, 0.05]} /></mesh>
                  <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2 - 0.15, 0, 0]} material={m.gold}><torusGeometry args={[0.098, 0.007, 6, 28]} /></mesh>
                  <mesh position={[0, 0.06, 0.095]} material={m.glow}><octahedronGeometry args={[0.014]} /></mesh>
                  {sides.map((side) => (
                    <mesh key={side} position={[side * 0.033, 0.005, 0.087]} material={m.glow}><sphereGeometry args={[0.009, 8, 6]} /></mesh>
                  ))}
                </group>
              </group>

              {/* Arms: [+X staff, -X casting hand]. Bones hang along -Y; IK sets the rotations. */}
              {sides.map((side, i) => (
                <group key={side} ref={upperArm[i]} position={[side * SHOULDER.x, SHOULDER.y, SHOULDER.z]}>
                  <mesh position={[0, -UPPER_ARM / 2, 0]} material={m.robe}><capsuleGeometry args={[0.048, UPPER_ARM - 0.08, 4, 10]} /></mesh>
                  <group ref={foreArm[i]} position={[0, -UPPER_ARM, 0]}>
                    {/* Wide sleeve */}
                    <mesh position={[0, -FOREARM / 2, 0]} material={m.robe}><cylinderGeometry args={[0.045, 0.075, FOREARM, 12, 1, true]} /></mesh>
                    <mesh position={[0, -FOREARM + 0.005, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.gold}><torusGeometry args={[0.073, 0.006, 6, 18]} /></mesh>
                    <group position={[0, -FOREARM, 0]}>
                      <mesh position={[0, -0.03, 0]} material={m.skin}><sphereGeometry args={[0.035, 12, 8]} /></mesh>
                      {side === 1 ? (
                        <group ref={staff}>
                          <mesh position={[0, 0.2, 0]} material={m.wood}><cylinderGeometry args={[0.016, 0.02, 1.5, 8]} /></mesh>
                          <mesh position={[0, 0.96, 0]} material={m.gold}><torusGeometry args={[0.06, 0.01, 6, 18]} /></mesh>
                          <mesh position={[0, 0.96, 0]} material={m.glow}><icosahedronGeometry args={[0.045, 1]} /></mesh>
                          <sprite ref={orb} position={[0, 0.96, 0]} material={m.halo} />
                        </group>
                      ) : (
                        <sprite ref={palm} position={[0, -0.06, 0.04]} material={m.halo} visible={false} />
                      )}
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
