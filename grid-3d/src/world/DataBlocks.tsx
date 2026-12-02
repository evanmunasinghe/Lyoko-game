import { useMemo, useRef } from 'react'
import { useCastShadow } from './shadows'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { hdr, PALETTE, radialTexture } from './glow'

// Floating digital blocks near spawn: something to jump on and test collision.
const BLOCKS: { pos: [number, number, number]; size: [number, number, number] }[] = [
  { pos: [6, 0.5, 4], size: [3, 1, 3] },
  { pos: [9, 1.5, 0], size: [3, 1, 3] },
  { pos: [12, 2.6, -4], size: [3, 1, 3] },
  { pos: [-8, 0.75, -2], size: [4, 1.5, 4] },
  { pos: [-5, 2.5, -20], size: [2.5, 0.6, 2.5] },
]

const CELL = 0.5 // world size of one grid cell on the deck

/** One tile of the deck grid: dim cell lines, a brighter frame, a few lit cells. */
function gridTexture(): THREE.CanvasTexture {
  const s = 128
  const c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, s, s)
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = 3
  ctx.strokeRect(0, 0, s, s)
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  for (const [x, y] of [[0, 0], [s, 0], [0, s], [s, s]]) ctx.fillRect(x - 6, y - 6, 12, 12) // node dots at corners
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

// Shared across all blocks: one pulse drives every edge and trim.
const bodyMat = new THREE.MeshStandardMaterial({ color: '#03101c', metalness: 0.9, roughness: 0.25, emissive: '#06263c', emissiveIntensity: 0.5 })
const edgeMat = new THREE.LineBasicMaterial({ color: hdr(PALETTE.cyan, 2.5), toneMapped: false })
const trimMat = new THREE.MeshBasicMaterial({ color: hdr(PALETTE.cyan, 3), toneMapped: false })
const underMat = new THREE.MeshBasicMaterial({
  map: radialTexture('rgba(79,243,255,0.9)', 'rgba(79,243,255,0)'),
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
})
const gridTex = gridTexture()

function Block({ size }: { size: [number, number, number] }) {
  const [w, h, d] = size
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), [size])
  const deckMat = useMemo(() => {
    const map = gridTex.clone()
    map.repeat.set(w / CELL, d / CELL)
    return new THREE.MeshBasicMaterial({ map, color: hdr(PALETTE.cyan, 1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  }, [w, d])

  return (
    <>
      <mesh material={bodyMat}>
        <boxGeometry args={size} />
      </mesh>
      <lineSegments geometry={edges} material={edgeMat} />
      {/* Glowing grid on the deck. */}
      <mesh material={deckMat} rotation-x={-Math.PI / 2} position-y={h / 2 + 0.005}>
        <planeGeometry args={[w, d]} />
      </mesh>
      {/* Thin light band wrapping the sides just below the deck. */}
      <mesh material={trimMat} position-y={h / 2 - Math.min(0.15, h * 0.25)}>
        <boxGeometry args={[w + 0.02, 0.05, d + 0.02]} />
      </mesh>
      {/* Hover glow underneath. */}
      <mesh material={underMat} rotation-x={Math.PI / 2} position-y={-h / 2 - 0.02}>
        <planeGeometry args={[w * 1.4, d * 1.4]} />
      </mesh>
    </>
  )
}

export function DataBlocks() {
  const root = useRef<THREE.Group>(null)
  useCastShadow(root)
  useFrame(({ clock }) => {
    const p = 0.75 + 0.25 * Math.sin(clock.elapsedTime * 2)
    edgeMat.color.set(PALETTE.cyan).multiplyScalar(2.5 * p)
    trimMat.color.set(PALETTE.cyan).multiplyScalar(3 * p)
  })
  return (
    <group ref={root}>
      {BLOCKS.map((b, i) => (
        <RigidBody key={i} type="fixed" colliders={false} position={b.pos}>
          <CuboidCollider args={[b.size[0] / 2, b.size[1] / 2, b.size[2] / 2]} />
          <Block size={b.size} />
        </RigidBody>
      ))}
    </group>
  )
}
