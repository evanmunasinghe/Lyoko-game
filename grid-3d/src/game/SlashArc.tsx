import { useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { AnimState } from '../characters/types'
import { hdr, PALETTE } from '../world/glow'

const color = hdr(PALETTE.ice, 2.5)

/**
 * Glowing crescent that sweeps in front of the attacker during a katana swing.
 * Lives in the attacker's local space (feet at 0, facing +Z); driven by AnimState.attack.
 */
export function SlashArc({ anim }: { anim: RefObject<AnimState> }) {
  const pivot = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshBasicMaterial>(null)

  useFrame(() => {
    const p = anim.current.attack
    if (!pivot.current || !mat.current) return
    const visible = p >= 0.25 // appears with the cut, not the wind-up
    pivot.current.visible = visible
    if (!visible) return
    const cut = Math.min(1, (p - 0.25) / 0.5)
    pivot.current.rotation.y = THREE.MathUtils.lerp(1.1, -1.1, cut)
    mat.current.opacity = (1 - cut) * 0.9
  })

  return (
    <group ref={pivot} position={[0, 1.1, 0]} rotation={[0, 0, 0.45]} visible={false}>
      {/* Ring lies flat; theta centered on local +Z (-PI/2 in ring space after the -90° X rotation). */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.7, 2.2, 32, 1, -Math.PI / 2 - 0.9, 1.8]} />
        <meshBasicMaterial
          ref={mat}
          color={color}
          toneMapped={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  )
}
