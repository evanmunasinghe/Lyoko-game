import { useMemo, useRef } from 'react'
import { useCastShadow } from './shadows'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { hdr, PALETTE, radialTexture } from './glow'

type Box = { pos: [number, number, number]; size: [number, number, number]; rot?: [number, number, number] }

// Floating digital blocks near spawn: something to jump on and test collision.
const SPAWN_BLOCKS: Box[] = [
  { pos: [6, 0.5, 4], size: [3, 1, 3] },
  { pos: [9, 1.5, 0], size: [3, 1, 3] },
  { pos: [12, 2.6, -4], size: [3, 1, 3] },
  { pos: [-8, 0.75, -2], size: [4, 1.5, 4] },
  { pos: [-5, 2.5, -20], size: [2.5, 0.6, 2.5] },
]

/** Parkour climb (east field): floating steps spiralling up to a lookout deck. */
function parkour(cx: number, cz: number): Box[] {
  const out: Box[] = []
  for (let i = 0; i <= 10; i++) {
    const a = (i * 40 * Math.PI) / 180, top = 1 + 1.2 * i, last = i === 10
    out.push({ pos: [cx + Math.cos(a) * 6, top - 0.3, cz + Math.sin(a) * 6], size: last ? [5, 0.6, 5] : [2.5, 0.6, 2.5] })
  }
  return out
}

/** Watchtower: a pillar with stairs wound once around it, up to a deck with corner posts. */
function watchtower(cx: number, cz: number): Box[] {
  const deck = 10.4
  const out: Box[] = [
    { pos: [cx, (deck - 0.6) / 2, cz], size: [3, deck - 0.6, 3] },
    { pos: [cx, deck - 0.3, cz], size: [4, 0.6, 4] },
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]): Box => ({ pos: [cx + x * 1.8, deck + 0.4, cz + z * 1.8], size: [0.4, 0.8, 0.4] })),
  ]
  for (let i = 1; i <= 12; i++) {
    const a = (i * Math.PI) / 6
    out.push({ pos: [cx + Math.cos(a) * 3.8, 0.8 * i - 0.2, cz + Math.sin(a) * 3.8], size: [1.8, 0.4, 1.6], rot: [0, -a - Math.PI / 2, 0] })
  }
  return out
}

// Ruins (west field): broken walls with gaps and doorways, pillars, waist-high cover.
const RUINS: Box[] = [
  { pos: [-48, 1.5, -6], size: [8, 3, 0.8] },
  { pos: [-38, 2, -6], size: [6, 4, 0.8] },
  { pos: [-52, 1, 2], size: [0.8, 2, 8] },
  { pos: [-28, 1.25, 4], size: [0.8, 2.5, 6] },
  { pos: [-44, 1.75, 10], size: [5, 3.5, 0.8] },
  { pos: [-34, 0.9, 10], size: [4, 1.8, 0.8] },
  { pos: [-40, 3.75, -6], size: [10, 0.5, 0.8] }, // lintel over the doorway between the two walls
  { pos: [-42, 2.5, 2], size: [1, 5, 1] },
  { pos: [-36, 2, -1], size: [1, 4, 1] },
  { pos: [-33, 1.5, 5], size: [1, 3, 1] },
  { pos: [-46, 0.5, 4], size: [2.5, 1, 1.2] },
  { pos: [-38, 0.5, 6], size: [1.2, 1, 2.5] },
  { pos: [-31, 0.6, -2], size: [2, 1.2, 2] },
]

// Bridge over the pond, with a 15° ramp down at each end.
const RAMP = (15 * Math.PI) / 180
const BRIDGE: Box[] = [
  { pos: [38, 1.8, -55], size: [22, 0.4, 2.5] },
  { pos: [27 - 3.73, 0.8, -55], size: [7.7, 0.4, 2.5], rot: [0, 0, RAMP] },
  { pos: [49 + 3.73, 0.8, -55], size: [7.7, 0.4, 2.5], rot: [0, 0, -RAMP] },
]

const BLOCKS: Box[] = [...SPAWN_BLOCKS, ...parkour(45, 0), ...RUINS, ...watchtower(60, -100), ...watchtower(-60, -100), ...BRIDGE]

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
        <RigidBody key={i} type="fixed" colliders={false} position={b.pos} rotation={b.rot}>
          <CuboidCollider args={[b.size[0] / 2, b.size[1] / 2, b.size[2] / 2]} />
          <Block size={b.size} />
        </RigidBody>
      ))}
    </group>
  )
}
