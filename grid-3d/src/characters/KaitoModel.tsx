import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { CharacterModelProps } from './types'
import { PLAYER } from '../game/config'
import { hdr, PALETTE, radialTexture } from '../world/glow'

// Kaito: an original digital samurai built from primitives.
// Feet at y=0, faces +Z, ~1.8m tall. Purely visual: reads AnimState only.

function useMaterials(variant: CharacterModelProps['variant']) {
  return useMemo(() => {
    const mats = {
    coat: new THREE.MeshStandardMaterial({ color: '#10283c', roughness: 0.55, metalness: 0.15 }),
    coatDark: new THREE.MeshStandardMaterial({ color: '#0a1724', roughness: 0.6, metalness: 0.1 }),
    armor: new THREE.MeshStandardMaterial({ color: '#1d3a52', roughness: 0.25, metalness: 0.9 }),
    cloth: new THREE.MeshStandardMaterial({ color: '#dfeaf2', roughness: 0.7 }),
    skin: new THREE.MeshStandardMaterial({ color: '#e6c2a0', roughness: 0.6 }),
    hair: new THREE.MeshStandardMaterial({ color: '#2b1d16', roughness: 0.45 }),
    steel: new THREE.MeshStandardMaterial({ color: '#9fb3c2', roughness: 0.2, metalness: 1 }),
    wrap: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.9 }),
    glow: new THREE.MeshBasicMaterial({ color: hdr(PALETTE.cyan, 4), toneMapped: false }),
    blade: new THREE.MeshBasicMaterial({ color: hdr(PALETTE.ice, 3), toneMapped: false }),
    shadow: new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'),
      transparent: true,
      depthWrite: false,
    }),
    }
    // Hologram look for Triplicate clones: translucent, cyan-lit armor.
    if (variant === 'clone') {
      for (const mat of Object.values(mats)) {
        mat.transparent = true
        mat.opacity *= 0.55
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.set(PALETTE.cyan)
          mat.emissiveIntensity = 0.45
        }
      }
    }
    return mats
  }, [variant])
}

const damp = THREE.MathUtils.damp

export function KaitoModel({ anim, variant = 'default' }: CharacterModelProps) {
  const m = useMaterials(variant)
  const torso = useRef<THREE.Group>(null)
  const legL = useRef<THREE.Group>(null)
  const legR = useRef<THREE.Group>(null)
  const armL = useRef<THREE.Group>(null)
  const armR = useRef<THREE.Group>(null)
  const flapF = useRef<THREE.Group>(null)
  const flapB = useRef<THREE.Group>(null)
  const tails = useRef<THREE.Group>(null)
  const ponytail = useRef<THREE.Group>(null)
  const cycle = useRef(0)

  useFrame(({ clock }, dt) => {
    const a = anim.current
    if (!torso.current || !legL.current || !legR.current || !armL.current || !armR.current) return
    const t = clock.elapsedTime

    const run = Math.min(a.speed / PLAYER.speed, 1)
    cycle.current += dt * (4 + a.speed * 1.4)
    const swing = Math.sin(cycle.current) * 0.9 * run

    let lL = swing, lR = -swing, aL = -swing * 0.7, aR = swing * 0.3 - 0.4 * run
    if (a.state === 'jump') { lL = -0.8; lR = 0.35; aL = -1.3; aR = -1.0 }

    // Katana swing: raise overhead, then cut down and across. Overrides the sword arm.
    const attacking = a.attack >= 0
    let twist = 0
    if (attacking) {
      const p = a.attack
      const cut = p < 0.25 ? 0 : Math.min(1, (p - 0.25) / 0.4) // wind-up, then fast cut
      aR = THREE.MathUtils.lerp(-2.6, -0.5, cut * cut * (3 - 2 * cut))
      twist = THREE.MathUtils.lerp(0.5, -0.45, cut)
      aL = -0.6
    }

    // Damped targets = smooth blending between idle / run / jump.
    legL.current.rotation.x = damp(legL.current.rotation.x, lL, 14, dt)
    legR.current.rotation.x = damp(legR.current.rotation.x, lR, 14, dt)
    armL.current.rotation.x = damp(armL.current.rotation.x, aL, 14, dt)
    armR.current.rotation.x = damp(armR.current.rotation.x, aR, attacking ? 40 : 14, dt)
    torso.current.rotation.y = damp(torso.current.rotation.y, twist, attacking ? 30 : 10, dt)

    const bob = a.state === 'run' ? Math.abs(Math.sin(cycle.current)) * 0.05 : Math.sin(t * 2) * 0.012
    torso.current.position.y = damp(torso.current.position.y, bob, 20, dt)
    torso.current.rotation.x = damp(torso.current.rotation.x, run * 0.16, 8, dt)

    // Cloth: flaps and tails trail behind with speed; small flutter on top.
    const flutter = Math.sin(t * 10) * 0.05
    if (flapF.current) flapF.current.rotation.x = damp(flapF.current.rotation.x, -run * 0.35 + Math.max(0, -swing) * 0.3, 10, dt)
    if (flapB.current) flapB.current.rotation.x = damp(flapB.current.rotation.x, run * 0.6 + flutter, 10, dt)
    if (tails.current) tails.current.rotation.x = 0.35 + run * 0.9 + flutter * 1.5
    if (ponytail.current) ponytail.current.rotation.x = damp(ponytail.current.rotation.x, 0.5 + run * 0.6 + flutter, 8, dt)
  })

  return (
    <group>
      {/* Soft contact shadow */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow}>
        <planeGeometry args={[1.2, 1.2]} />
      </mesh>

      {/* Legs pivot at the hip */}
      {([[-0.12, legL], [0.12, legR]] as const).map(([x, ref]) => (
        <group key={x} ref={ref} position={[x, 0.88, 0]}>
          <mesh position={[0, -0.2, 0]} material={m.coatDark}><capsuleGeometry args={[0.085, 0.3, 4, 10]} /></mesh>
          <mesh position={[0, -0.56, 0]} material={m.armor}><capsuleGeometry args={[0.08, 0.28, 4, 10]} /></mesh>
          <mesh position={[0, -0.45, 0.075]} material={m.glow}><boxGeometry args={[0.05, 0.03, 0.02]} /></mesh>
          <RoundedBox args={[0.14, 0.08, 0.26]} radius={0.03} position={[0, -0.84, 0.04]} material={m.armor} />
        </group>
      ))}

      <group ref={torso}>
        {/* Hips + coat flaps */}
        <RoundedBox args={[0.4, 0.2, 0.26]} radius={0.05} position={[0, 0.82, 0]} material={m.coatDark} />
        <group ref={flapF} position={[0, 0.82, 0.13]}>
          <mesh position={[0, -0.22, 0]} material={m.coat}><boxGeometry args={[0.3, 0.4, 0.03]} /></mesh>
          <mesh position={[0, -0.42, 0.016]} material={m.glow}><boxGeometry args={[0.3, 0.02, 0.01]} /></mesh>
        </group>
        <group ref={flapB} position={[0, 0.82, -0.13]}>
          <mesh position={[0, -0.26, 0]} material={m.coat}><boxGeometry args={[0.38, 0.48, 0.03]} /></mesh>
          <mesh position={[0, -0.5, -0.016]} material={m.glow}><boxGeometry args={[0.38, 0.02, 0.01]} /></mesh>
        </group>

        {/* Chest */}
        <RoundedBox args={[0.46, 0.56, 0.26]} radius={0.07} position={[0, 1.17, 0]} material={m.coat} />
        <RoundedBox args={[0.36, 0.26, 0.06]} radius={0.03} position={[0, 1.26, 0.12]} material={m.armor} />
        {/* Diagonal glowing fold line */}
        <mesh position={[-0.05, 1.12, 0.135]} rotation={[0, 0, 0.55]} material={m.glow}><boxGeometry args={[0.025, 0.42, 0.01]} /></mesh>
        {/* Sash + knot */}
        <mesh position={[0, 0.93, 0]} material={m.cloth}><cylinderGeometry args={[0.245, 0.245, 0.09, 20]} /></mesh>
        <mesh position={[0.2, 0.93, 0.1]} rotation={[0, 0.6, 0.3]} material={m.cloth}><boxGeometry args={[0.08, 0.12, 0.05]} /></mesh>
        {/* Scabbard on the left hip */}
        <mesh position={[-0.27, 0.8, -0.05]} rotation={[0.9, 0, 0.15]} material={m.wrap}><capsuleGeometry args={[0.03, 0.8, 4, 8]} /></mesh>
        {/* Collar */}
        <mesh position={[0, 1.47, 0]} material={m.coatDark}><cylinderGeometry args={[0.11, 0.14, 0.1, 12]} /></mesh>

        {/* Shoulder pads with glowing rims */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.31, 1.42, 0]} rotation={[0, 0, side * -0.35]}>
            <mesh material={m.armor} scale={[1, 0.6, 1]}><sphereGeometry args={[0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
            <mesh material={m.glow} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.15, 0.008, 4, 24]} /></mesh>
          </group>
        ))}

        {/* Head */}
        <group position={[0, 1.7, 0]}>
          <mesh material={m.skin}><sphereGeometry args={[0.18, 24, 18]} /></mesh>
          {/* Swept-back hair cap */}
          <mesh position={[0, 0.03, -0.02]} scale={[1.08, 0.95, 1.12]} material={m.hair}>
            <sphereGeometry args={[0.18, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
          </mesh>
          {/* Long tied ponytail */}
          <group ref={ponytail} position={[0, 0.08, -0.17]}>
            <mesh position={[0, 0, 0]} material={m.cloth}><torusGeometry args={[0.035, 0.012, 6, 12]} /></mesh>
            <mesh position={[0, -0.2, -0.02]} material={m.hair}><coneGeometry args={[0.055, 0.4, 8]} /></mesh>
          </group>
          {/* Headband + trailing tails */}
          <mesh position={[0, 0.05, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.cloth}><torusGeometry args={[0.19, 0.022, 8, 28]} /></mesh>
          <mesh position={[0, 0.05, 0.19]} material={m.glow}><boxGeometry args={[0.06, 0.03, 0.01]} /></mesh>
          <group ref={tails} position={[0, 0.05, -0.19]}>
            <mesh position={[-0.04, -0.2, 0]} rotation={[0, 0, 0.08]} material={m.cloth}><boxGeometry args={[0.045, 0.4, 0.008]} /></mesh>
            <mesh position={[0.04, -0.17, 0]} rotation={[0, 0, -0.08]} material={m.cloth}><boxGeometry args={[0.045, 0.34, 0.008]} /></mesh>
          </group>
          {/* Visor */}
          <mesh position={[0, -0.005, 0.165]} material={m.glow}><boxGeometry args={[0.2, 0.035, 0.02]} /></mesh>
        </group>

        {/* Arms pivot at the shoulder */}
        <group ref={armL} position={[-0.32, 1.38, 0]}>
          <mesh position={[0, -0.17, 0]} material={m.coat}><capsuleGeometry args={[0.065, 0.22, 4, 10]} /></mesh>
          <mesh position={[0, -0.44, 0]} material={m.armor}><capsuleGeometry args={[0.07, 0.2, 4, 10]} /></mesh>
          <mesh position={[0, -0.36, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.glow}><torusGeometry args={[0.072, 0.008, 4, 16]} /></mesh>
          <mesh position={[0, -0.6, 0]} material={m.skin}><sphereGeometry args={[0.06, 12, 10]} /></mesh>
        </group>
        <group ref={armR} position={[0.32, 1.38, 0]}>
          <mesh position={[0, -0.17, 0]} material={m.coat}><capsuleGeometry args={[0.065, 0.22, 4, 10]} /></mesh>
          <mesh position={[0, -0.44, 0]} material={m.armor}><capsuleGeometry args={[0.07, 0.2, 4, 10]} /></mesh>
          <mesh position={[0, -0.36, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.glow}><torusGeometry args={[0.072, 0.008, 4, 16]} /></mesh>
          <mesh position={[0, -0.6, 0]} material={m.skin}><sphereGeometry args={[0.06, 12, 10]} /></mesh>
          {/* Katana: blade pointing forward-down */}
          <group position={[0, -0.6, 0.03]} rotation={[1.25, 0, 0]}>
            <mesh position={[0, 0.07, 0]} material={m.wrap}><cylinderGeometry args={[0.024, 0.024, 0.24, 8]} /></mesh>
            <mesh position={[0, -0.06, 0]} material={m.steel}><cylinderGeometry args={[0.065, 0.065, 0.02, 6]} /></mesh>
            <mesh position={[0, -0.55, 0]} material={m.blade}><boxGeometry args={[0.032, 0.95, 0.008]} /></mesh>
            <mesh position={[0, -1.04, 0]} rotation={[0, 0, Math.PI / 4]} material={m.blade}><boxGeometry args={[0.022, 0.022, 0.008]} /></mesh>
          </group>
        </group>
      </group>
    </group>
  )
}
