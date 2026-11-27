import { useMemo } from 'react'
import { RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { hdr, PALETTE } from './glow'

// Floating digital blocks near spawn: something to jump on and test collision.
const BLOCKS: { pos: [number, number, number]; size: [number, number, number] }[] = [
  { pos: [6, 0.5, 4], size: [3, 1, 3] },
  { pos: [9, 1.5, 0], size: [3, 1, 3] },
  { pos: [12, 2.6, -4], size: [3, 1, 3] },
  { pos: [-8, 0.75, -2], size: [4, 1.5, 4] },
  { pos: [-5, 2.5, -20], size: [2.5, 0.6, 2.5] },
]

const edgeColor = hdr(PALETTE.cyan, 2.5)

function Block({ size }: { size: [number, number, number] }) {
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), [size])
  return (
    <>
      <mesh>
        <boxGeometry args={size} />
        <meshStandardMaterial color="#04121f" metalness={0.8} roughness={0.2} emissive="#0a3550" emissiveIntensity={0.4} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color={edgeColor} toneMapped={false} />
      </lineSegments>
    </>
  )
}

export function DataBlocks() {
  return (
    <>
      {BLOCKS.map((b, i) => (
        <RigidBody key={i} type="fixed" colliders="cuboid" position={b.pos}>
          <Block size={b.size} />
        </RigidBody>
      ))}
    </>
  )
}
