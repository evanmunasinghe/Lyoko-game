import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CylinderCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { TOWER } from '../game/config'
import { hdr, PALETTE } from './glow'

const HEIGHT = 34
const CORE_Y = HEIGHT + 5
const seam = hdr(PALETTE.cyan, 3)
const ring = hdr('#2bd9ff', 2.5)
const beam = hdr(PALETTE.cyan, 1.6)
const baseColor = new THREE.Color(PALETTE.cyan)

/** Mission landmark: hexagonal spire, orbiting rings, pulsing energy core and a sky beam. */
export function CoreSpire() {
  const core = useRef<THREE.Mesh>(null)
  const coreMat = useRef<THREE.MeshBasicMaterial>(null)
  const rings = useRef<THREE.Group>(null)
  const beamMat = useRef<THREE.MeshBasicMaterial>(null)

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    const pulse = 3 + Math.sin(t * 3) * 1.2
    if (core.current) { core.current.rotation.y += dt * 0.8; core.current.rotation.x += dt * 0.3 }
    coreMat.current?.color.copy(baseColor).multiplyScalar(pulse)
    if (beamMat.current) beamMat.current.opacity = 0.18 + Math.sin(t * 3) * 0.05
    rings.current?.children.forEach((r, i) => { r.rotation.z += dt * (0.4 + i * 0.25) * (i % 2 ? -1 : 1) })
  })

  return (
    <group position={TOWER.position}>
      <RigidBody type="fixed" colliders={false}>
        <CylinderCollider args={[HEIGHT / 2, 5]} position={[0, HEIGHT / 2, 0]} />
      </RigidBody>

      {/* Ground sigil */}
      {[11, 14, 18].map((r, i) => (
        <mesh key={r} position={[0, 0.05 + i * 0.01, 0]} rotation={[-Math.PI / 2, 0, i * 0.3]}>
          <ringGeometry args={[r - 0.15, r, 6]} />
          <meshBasicMaterial color={ring} toneMapped={false} transparent opacity={0.7 - i * 0.2} depthWrite={false} />
        </mesh>
      ))}

      {/* Stepped base */}
      <mesh position={[0, 0.6, 0]}>
        <cylinderGeometry args={[8, 9.5, 1.2, 6]} />
        <meshStandardMaterial color="#04111d" metalness={0.85} roughness={0.25} flatShading />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <cylinderGeometry args={[6.2, 7.2, 0.8, 6]} />
        <meshStandardMaterial color="#04111d" metalness={0.85} roughness={0.25} flatShading />
      </mesh>

      {/* Main shaft, tapered hex */}
      <mesh position={[0, HEIGHT / 2, 0]}>
        <cylinderGeometry args={[2.5, 5, HEIGHT, 6]} />
        <meshStandardMaterial color="#061827" metalness={0.9} roughness={0.2} emissive="#062a40" emissiveIntensity={0.6} flatShading />
      </mesh>
      {/* Glowing seams */}
      {[4, 10, 16, 22, 28, 33].map((y) => {
        const r = 5 - (y / HEIGHT) * 2.5 + 0.06
        return (
          <mesh key={y} position={[0, y, 0]}>
            <cylinderGeometry args={[r, r, 0.22, 6]} />
            <meshBasicMaterial color={seam} toneMapped={false} />
          </mesh>
        )
      })}

      {/* Energy core */}
      <mesh ref={core} position={[0, CORE_Y, 0]}>
        <icosahedronGeometry args={[2.6, 0]} />
        <meshBasicMaterial ref={coreMat} color={seam} toneMapped={false} wireframe />
      </mesh>
      <mesh position={[0, CORE_Y, 0]}>
        <sphereGeometry args={[1.4, 24, 16]} />
        <meshBasicMaterial color={hdr(PALETTE.ice, 5)} toneMapped={false} />
      </mesh>
      <pointLight position={[0, CORE_Y, 0]} color={PALETTE.cyan} intensity={600} distance={90} />
      <pointLight position={[0, 4, 0]} color={PALETTE.blue} intensity={150} distance={30} />

      {/* Sky beam: visible from anywhere in the forest */}
      <mesh position={[0, CORE_Y + 60, 0]}>
        <cylinderGeometry args={[0.6, 1.4, 120, 16, 1, true]} />
        <meshBasicMaterial ref={beamMat} color={beam} toneMapped={false} transparent opacity={0.2} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} fog={false} />
      </mesh>

      {/* Orbiting rings */}
      <group ref={rings} position={[0, CORE_Y, 0]}>
        {[4, 5.5, 7].map((r, i) => (
          <mesh key={r} rotation={[Math.PI / 2 + i * 0.5, i * 0.7, 0]}>
            <torusGeometry args={[r, 0.07, 6, 72]} />
            <meshBasicMaterial color={ring} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}
