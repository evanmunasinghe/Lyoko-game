import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { AnimState, CharacterModelProps } from './types'
import { PLAYER } from '../game/config'
import { gameDt } from '../game/runtime'
import { hdr, PALETTE, radialTexture } from '../world/glow'
import { matchWorldRotation, solveIK } from './rig'

// Vesper: an original signal scout. Feet at y=0, faces +Z, ~1.8 m tall.
// Same jointed rig layout as Kaito (hips → spine → chest → head/arms, hips → legs),
// slimmer, with both hands and feet placed by IK targets in character space.
// Wrist launcher on the right (+X) forearm, shield emitter on the left. Visual only.

const HIP_Y = 0.92
const THIGH = 0.43
const SHIN = 0.43
const ANKLE_Y = 0.07
const UPPER_ARM = 0.28
const FOREARM = 0.27
const SHOULDER = new THREE.Vector3(0.18, 0.28, 0) // from the chest joint, ±x
const SHOULDER_Y = HIP_Y + 0.06 + 0.24 + SHOULDER.y // character-space height, standing

function useMaterials() {
  return useMemo(() => ({
    suit: new THREE.MeshStandardMaterial({ color: '#22262d', roughness: 0.75 }),
    dark: new THREE.MeshStandardMaterial({ color: '#121418', roughness: 0.6 }),
    plate: new THREE.MeshStandardMaterial({ color: '#d6d9d2', roughness: 0.35, metalness: 0.25 }),
    metal: new THREE.MeshStandardMaterial({ color: '#5a616b', roughness: 0.3, metalness: 0.9 }),
    cape: new THREE.MeshStandardMaterial({ color: '#30353d', roughness: 0.9, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: hdr(PALETTE.amber, 4), toneMapped: false }),
    shadow: new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  }), [])
}

/** Amber energy bubble: bright fresnel rim plus a drifting hex-cell pattern, additive. */
function useShieldMaterial() {
  return useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: hdr(PALETTE.amber, 2.5) }, uFade: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vUv;
      void main() {
        vP = position; vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uFade;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vUv;
      float hexEdge(vec2 p) {
        vec2 r = vec2(1.0, 1.732);
        vec2 a = mod(p, r) - r * 0.5;
        vec2 b = mod(p - r * 0.5, r) - r * 0.5;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        vec2 q = abs(g);
        float d = max(q.x * 0.866 + q.y * 0.5, q.y);
        float w = max(fwidth(d) * 1.5, 0.02); // anti-alias: never thinner than a pixel
        return smoothstep(0.48 - w, 0.48, d);
      }
      void main() {
        float rim = pow(1.0 - abs(dot(vN, vV)), 2.5);
        // Mesh UVs, not atan(): atan(0,0) at the poles is undefined (NaN -> bloom smears it over the screen).
        // 44 is an integer number of hex columns, so the seam tiles cleanly.
        vec2 uv = vec2(vUv.x * 44.0, (vP.y * 1.4 + uTime * 0.15) * 7.0);
        float pole = 1.0 - smoothstep(0.6, 0.9, abs(vP.y) / 1.05); // cells collapse near the poles: fade out
        float hex = hexEdge(uv) * pole;
        float pulse = 0.6 + 0.4 * sin(uTime * 6.0 - vP.y * 8.0);
        float a = min((rim * 0.9 + hex * 0.22 * pulse + 0.03) * uFade, 1.0);
        gl_FragColor = vec4(uColor * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  }), [])
}

const damp = THREE.MathUtils.damp
const _a = new THREE.Vector3(), _w = new THREE.Vector3()
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export function VesperModel({ anim }: CharacterModelProps) {
  const m = useMaterials()
  const shieldMat = useShieldMaterial()
  const root = useRef<THREE.Group>(null)
  const flipper = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null) // character space inside the flip pivot: IK targets live here
  const hips = useRef<THREE.Group>(null)
  const spine = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const cape = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const shield = useRef<THREE.Mesh>(null)
  const upperArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [+X launcher, -X emitter]
  const foreArm = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const hand = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const thigh = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)] // [-X, +X]
  const shin = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const foot = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)]
  const emitter = useRef<THREE.Mesh>(null)

  // Damped working values, so every state change blends.
  const s = useMemo(() => ({
    cycle: 0, runW: 0, jumpW: 0, climbW: 0, aimW: 0, shieldW: 0, lean: 0, hip: 0, flip: 0,
    handR: V3(0.24, 0.92, 0.1), handL: V3(-0.24, 0.92, 0.05),
    footL: V3(-0.12, ANKLE_Y, 0), footR: V3(0.12, ANKLE_Y, 0),
    tR: V3(0, 0, 0), tL: V3(0, 0, 0), tFL: V3(0, 0, 0), tFR: V3(0, 0, 0),
  }), [])

  useFrame(({ clock }, realDt) => {
    const a: AnimState = anim.current
    const dt = gameDt(realDt)
    const r = root.current, h = hips.current, sp = spine.current, fl = flipper.current, bd = body.current
    if (!r || !h || !sp || !fl || !bd) return
    const t = clock.elapsedTime

    // ---- 1. State weights
    const run = Math.min(a.speed / PLAYER.speed, 1)
    s.runW = damp(s.runW, a.state === 'run' ? run : 0, 10, dt)
    s.jumpW = damp(s.jumpW, a.state === 'jump' ? 1 : 0, 12, dt)
    s.climbW = damp(s.climbW, a.state === 'climb' ? 1 : 0, 14, dt)
    s.aimW = damp(s.aimW, a.aim >= 0 ? 1 : 0, 20, dt)
    s.shieldW = damp(s.shieldW, a.shield ? 1 : 0, 16, dt)
    s.cycle += dt * (a.state === 'climb' ? 7 : 5 + a.speed * 1.3)
    const c = s.cycle

    // ---- 2. Targets: locomotion first, then climb / jump / aim / shield layered over.
    const stride = 0.4 * s.runW, lift = 0.17 * s.runW
    s.tFL.set(-0.12, ANKLE_Y + Math.max(0, Math.cos(c)) * lift, -0.04 + Math.sin(c) * stride)
    s.tFR.set(0.12, ANKLE_Y + Math.max(0, Math.cos(c + Math.PI)) * lift, 0.04 + Math.sin(c + Math.PI) * stride)
    const swing = Math.sin(c) * 0.22 * s.runW
    s.tR.set(0.24, 0.92 + s.runW * 0.08, 0.08 - swing)
    s.tL.set(-0.24, 0.92 + s.runW * 0.08, 0.04 + swing)
    let lean = 0.04 + s.runW * 0.25
    let hip = -Math.abs(Math.cos(c)) * 0.05 * s.runW + Math.sin(t * 1.8) * 0.008

    if (s.jumpW > 0.01) {
      const j = s.jumpW
      s.tFL.lerp(_a.set(-0.12, 0.4, 0.12), j); s.tFR.lerp(_a.set(0.12, 0.3, -0.08), j)
      s.tR.lerp(_a.set(0.32, 1.35, 0.05), j); s.tL.lerp(_a.set(-0.32, 1.35, 0.05), j)
      lean += 0.1 * j
    }
    if (s.climbW > 0.01) {
      // Hand over hand on the wall ahead, feet pushing against it.
      const k = s.climbW, ph = Math.sin(c)
      s.tR.lerp(_a.set(0.17, 1.72 + ph * 0.14, 0.3), k); s.tL.lerp(_a.set(-0.17, 1.72 - ph * 0.14, 0.3), k)
      s.tFR.lerp(_a.set(0.13, 0.35 - ph * 0.15, 0.28), k); s.tFL.lerp(_a.set(-0.13, 0.35 + ph * 0.15, 0.28), k)
      lean = THREE.MathUtils.lerp(lean, -0.05, k)
      hip += 0.05 * k
    }
    if (s.aimW > 0.01) {
      // Launcher arm straight out along the aim, kicked back by each shot's recoil.
      const p = a.aimPitch, kick = Math.max(0, a.aim) * 0.09
      const reach = 0.54 - kick
      s.tR.lerp(_a.set(0.1, SHOULDER_Y - 0.02 + Math.sin(p) * reach, 0.04 + Math.cos(p) * reach), s.aimW)
      lean = THREE.MathUtils.lerp(lean, 0.06 - p * 0.2, s.aimW)
    }
    if (s.shieldW > 0.01) {
      // Braced stance, emitter forearm raised across the chest.
      s.tL.lerp(_a.set(0.02, 1.32, 0.36), s.shieldW)
      if (s.aimW < 0.5) s.tR.lerp(_a.set(0.22, 1.05, 0.22), s.shieldW)
      s.tFL.lerp(_a.set(-0.18, ANKLE_Y, -0.15), s.shieldW * (1 - s.runW))
      s.tFR.lerp(_a.set(0.16, ANKLE_Y, 0.16), s.shieldW * (1 - s.runW))
      hip -= 0.1 * s.shieldW
      lean += 0.12 * s.shieldW
    }

    const k = 1 - Math.exp(-28 * dt)
    s.handR.lerp(s.tR, k); s.handL.lerp(s.tL, k)
    const kf = 1 - Math.exp(-40 * dt)
    s.footL.lerp(s.tFL, kf); s.footR.lerp(s.tFR, kf)
    s.lean = damp(s.lean, lean, 12, dt)
    s.hip = damp(s.hip, hip, 14, dt)

    // ---- 3. Body + flip (pivots around the hips)
    h.position.y = HIP_Y + s.hip
    sp.rotation.set(s.lean, 0, 0)
    if (head.current) head.current.rotation.set(-s.lean * 0.6 - a.aimPitch * 0.4 * s.aimW, 0, 0)
    s.flip = a.flip >= 0 ? a.flip : damp(s.flip, s.flip > 0.5 ? 1 : 0, 20, dt)
    const eased = s.flip * s.flip * (3 - 2 * s.flip)
    fl.rotation.x = eased * Math.PI * 2
    r.updateWorldMatrix(true, true)

    // ---- 4. Limbs: IK onto the targets. Elbows out and back, knees forward.
    const ua = upperArm.map((x) => x.current), fa = foreArm.map((x) => x.current)
    if (ua[0] && fa[0]) solveIK(ua[0], fa[0], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handR)), bd.localToWorld(_w.set(0.8, 0.6, -0.6)))
    if (ua[1] && fa[1]) solveIK(ua[1], fa[1], UPPER_ARM, FOREARM, bd.localToWorld(_a.copy(s.handL)), bd.localToWorld(_w.set(-0.8, 0.6, -0.6)))
    for (const i of [0, 1]) {
      const hd = hand[i].current
      if (hd) hd.rotation.set(0, 0, 0)
      const th = thigh[i].current, sh = shin[i].current, ft = foot[i].current
      if (!th || !sh || !ft) continue
      const f = i === 0 ? s.footL : s.footR
      solveIK(th, sh, THIGH, SHIN, bd.localToWorld(_a.copy(f)), bd.localToWorld(_w.set(f.x * 1.5, 0.6, f.z + 1)))
      if (s.climbW < 0.5) matchWorldRotation(ft, bd)
    }

    // ---- 5. Cape flutters with speed; shield bubble scales in.
    const flutter = Math.sin(t * 9) * 0.06
    cape.forEach((cp, i) => {
      if (cp.current) cp.current.rotation.x = damp(cp.current.rotation.x, 0.12 + s.runW * 0.85 + s.jumpW * 0.5 + flutter * (i ? 1 : -1) + s.lean * 0.6, 8, dt)
    })
    shieldMat.uniforms.uTime.value = t
    shieldMat.uniforms.uFade.value = s.shieldW
    if (shield.current) {
      shield.current.visible = s.shieldW > 0.02
      shield.current.scale.setScalar(0.6 + 0.4 * s.shieldW)
    }
    if (emitter.current) emitter.current.scale.setScalar(1 + s.shieldW * 0.8 + Math.sin(t * 12) * 0.1 * s.shieldW)
  })

  const sides = [1, -1] as const
  return (
    <group ref={root}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow}>
        <planeGeometry args={[1.2, 1.2]} />
      </mesh>

      {/* Flip pivot at hip height: the inner group is shifted back down. */}
      <group position={[0, HIP_Y, 0]}>
        <group ref={flipper}>
          <group ref={body} position={[0, -HIP_Y, 0]}>
            <mesh ref={shield} position={[0, 1.0, 0.05]} material={shieldMat} visible={false}>
              <sphereGeometry args={[1.05, 40, 24]} />
            </mesh>

            <group ref={hips} position={[0, HIP_Y, 0]}>
              {/* Pelvis + utility belt */}
              <mesh position={[0, -0.03, 0]} material={m.suit}><cylinderGeometry args={[0.15, 0.17, 0.14, 18]} /></mesh>
              <mesh position={[0, 0.03, 0]} material={m.dark}><cylinderGeometry args={[0.16, 0.16, 0.05, 18]} /></mesh>
              <mesh position={[0, 0.03, 0.158]} material={m.glow}><boxGeometry args={[0.05, 0.02, 0.006]} /></mesh>
              {[-0.13, 0.13].map((x) => (
                <RoundedBox key={x} args={[0.06, 0.08, 0.05]} radius={0.012} position={[x, -0.01, 0.1]} material={m.metal} />
              ))}

              {/* Legs: [-X, +X] */}
              {([-1, 1] as const).map((side, i) => (
                <group key={side} ref={thigh[i]} position={[side * 0.09, -0.05, 0]}>
                  <mesh position={[0, -THIGH / 2, 0]} material={m.suit}><capsuleGeometry args={[0.07, THIGH - 0.1, 4, 10]} /></mesh>
                  <RoundedBox args={[0.1, 0.2, 0.05]} radius={0.02} position={[side * 0.02, -0.18, 0.055]} material={m.plate} />
                  <group ref={shin[i]} position={[0, -THIGH, 0]}>
                    <mesh position={[0, -SHIN / 2, 0]} material={m.suit}><capsuleGeometry args={[0.058, SHIN - 0.1, 4, 10]} /></mesh>
                    {/* Knee cap + shin plate with an amber seam */}
                    <mesh position={[0, 0, 0.05]} material={m.plate}><sphereGeometry args={[0.055, 12, 8]} /></mesh>
                    <RoundedBox args={[0.085, 0.27, 0.04]} radius={0.015} position={[0, -0.22, 0.05]} material={m.plate} />
                    <mesh position={[0, -0.22, 0.071]} material={m.glow}><boxGeometry args={[0.008, 0.2, 0.004]} /></mesh>
                    <group ref={foot[i]} position={[0, -SHIN, 0]}>
                      <RoundedBox args={[0.09, 0.07, 0.24]} radius={0.025} position={[0, -0.035, 0.05]} material={m.dark} />
                      <mesh position={[0, -0.066, 0.05]} material={m.metal}><boxGeometry args={[0.092, 0.012, 0.23]} /></mesh>
                    </group>
                  </group>
                </group>
              ))}

              <group ref={spine} position={[0, 0.06, 0]}>
                <mesh position={[0, 0.12, 0]} material={m.suit}><cylinderGeometry args={[0.135, 0.15, 0.22, 16]} /></mesh>
                <group position={[0, 0.24, 0]}>
                  {/* Torso: fitted suit, chest plate with an amber chevron */}
                  <RoundedBox args={[0.32, 0.3, 0.2]} radius={0.07} position={[0, 0.13, 0]} material={m.suit} />
                  <RoundedBox args={[0.28, 0.2, 0.06]} radius={0.03} position={[0, 0.16, 0.085]} material={m.plate} />
                  {sides.map((side) => (
                    <mesh key={side} position={[side * 0.045, 0.12, 0.117]} rotation={[0, 0, side * 0.6]} material={m.glow}>
                      <boxGeometry args={[0.1, 0.01, 0.004]} />
                    </mesh>
                  ))}
                  {/* Back pack: a slim power cell */}
                  <RoundedBox args={[0.18, 0.22, 0.07]} radius={0.02} position={[0, 0.14, -0.12]} material={m.metal} />
                  <mesh position={[0, 0.14, -0.157]} material={m.glow}><boxGeometry args={[0.012, 0.16, 0.004]} /></mesh>

                  {/* Half-cape: two panels hanging from the shoulders at the back */}
                  {sides.map((side, i) => (
                    <group key={side} ref={cape[i]} position={[side * 0.08, 0.28, -0.13]}>
                      <mesh position={[0, -0.25, 0]} material={m.cape}><planeGeometry args={[0.17, 0.5]} /></mesh>
                      <mesh position={[0, -0.5, 0.002]} material={m.glow}><boxGeometry args={[0.17, 0.008, 0.002]} /></mesh>
                    </group>
                  ))}

                  {/* Shoulder plates */}
                  {sides.map((side) => (
                    <RoundedBox key={side} args={[0.11, 0.06, 0.15]} radius={0.025} position={[side * 0.2, 0.29, 0]} rotation={[0, 0, side * -0.3]} material={m.plate} />
                  ))}

                  {/* Head: hood over a smooth faceplate with a single visor slit */}
                  <group ref={head} position={[0, 0.34, 0]}>
                    <mesh position={[0, 0.04, 0]} material={m.suit}><cylinderGeometry args={[0.05, 0.06, 0.08, 10]} /></mesh>
                    <group position={[0, 0.15, 0]}>
                      <mesh scale={[0.9, 1.05, 1]} material={m.dark}><sphereGeometry args={[0.105, 24, 18]} /></mesh>
                      <mesh position={[0, -0.01, 0.03]} scale={[0.82, 0.9, 0.85]} material={m.plate}>
                        <sphereGeometry args={[0.11, 20, 14, -Math.PI * 0.45, Math.PI * 0.9, Math.PI * 0.2, Math.PI * 0.6]} />
                      </mesh>
                      <mesh position={[0, 0.01, 0.1]} material={m.glow}><boxGeometry args={[0.12, 0.014, 0.01]} /></mesh>
                      {/* Hood: open at the face, peaked at the brow */}
                      <mesh position={[0, 0.015, -0.015]} scale={[1.08, 1.1, 1.12]} material={m.cape}>
                        <sphereGeometry args={[0.112, 24, 16, Math.PI * 0.32, Math.PI * 1.36, 0, Math.PI * 0.75]} />
                      </mesh>
                      <mesh position={[0, 0.1, 0.06]} rotation={[0.6, 0, 0]} material={m.cape}><boxGeometry args={[0.16, 0.012, 0.07]} /></mesh>
                    </group>
                  </group>

                  {/* Arms: [+X launcher, -X emitter]. Bones hang along -Y; IK sets the rotations. */}
                  {sides.map((side, i) => (
                    <group key={side} ref={upperArm[i]} position={[side * SHOULDER.x, SHOULDER.y, SHOULDER.z]}>
                      <mesh position={[0, -UPPER_ARM / 2, 0]} material={m.suit}><capsuleGeometry args={[0.045, UPPER_ARM - 0.08, 4, 10]} /></mesh>
                      <group ref={foreArm[i]} position={[0, -UPPER_ARM, 0]}>
                        <mesh position={[0, -FOREARM / 2, 0]} material={m.suit}><capsuleGeometry args={[0.04, FOREARM - 0.08, 4, 10]} /></mesh>
                        {side === 1 ? (
                          // Wrist launcher: a barrel along the forearm, muzzle at the wrist.
                          <group position={[0, -FOREARM * 0.6, 0.035]}>
                            <RoundedBox args={[0.075, 0.17, 0.06]} radius={0.018} material={m.plate} />
                            <mesh position={[0, -0.06, 0.03]} material={m.metal}><cylinderGeometry args={[0.016, 0.016, 0.16, 10]} /></mesh>
                            <mesh position={[0, -0.14, 0.03]} rotation={[Math.PI / 2, 0, 0]} material={m.glow}><torusGeometry args={[0.018, 0.005, 6, 12]} /></mesh>
                            <mesh position={[0.039, 0, 0]} material={m.glow}><boxGeometry args={[0.004, 0.12, 0.012]} /></mesh>
                          </group>
                        ) : (
                          // Shield emitter: a round disc on the back of the forearm.
                          <group position={[-0.035, -FOREARM * 0.6, 0]} rotation={[0, 0, Math.PI / 2]}>
                            <mesh material={m.plate}><cylinderGeometry args={[0.055, 0.06, 0.03, 18]} /></mesh>
                            <mesh ref={emitter} position={[0, -0.017, 0]} material={m.glow}><cylinderGeometry args={[0.025, 0.025, 0.006, 14]} /></mesh>
                          </group>
                        )}
                        <group ref={hand[i]} position={[0, -FOREARM, 0]}>
                          <RoundedBox args={[0.06, 0.085, 0.065]} radius={0.022} material={m.dark} />
                        </group>
                      </group>
                    </group>
                  ))}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}
