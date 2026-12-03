import { useMemo, useRef } from 'react'
import { useTexture } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { useCastShadow } from './shadows'

// Play structures: stone ruins and climbing columns, wooden watchtower stairs and a pond bridge.
// Every piece is a box with a matching collider; textures are CC0 Poly Haven PBR sets
// (castle_brick_07 → stone_*, weathered_planks → wood_*), mapped in world metres so they never stretch.

type Vec3 = [number, number, number]
type Mat = 'stone' | 'wood'
interface Box { pos: Vec3; size: Vec3; rot?: Vec3; mat: Mat }

const TILE: Record<Mat, number> = { stone: 3, wood: 2 } // metres per texture repeat

const stone = (pos: Vec3, size: Vec3, rot?: Vec3): Box => ({ pos, size, rot, mat: 'stone' })
const wood = (pos: Vec3, size: Vec3, rot?: Vec3): Box => ({ pos, size, rot, mat: 'wood' })

/** Climbing columns (east field): stone pillars stepping up 1 m at a time to a lookout. */
function columns(x0: number, z: number): Box[] {
  const out: Box[] = []
  for (let i = 0; i < 9; i++) {
    const h = 1 + i
    out.push(stone([x0 + i * 3.4, h / 2, z + (i % 2 ? 1.2 : -1.2)], [2.2, h, 2.2]))
  }
  out.push(stone([x0 + 9 * 3.4 + 1.4, 5, z], [5, 10, 5])) // lookout
  return out
}

/** Watchtower: stone core, wooden steps wound once around it, a plank deck with a rail on three sides. */
function watchtower(cx: number, cz: number): Box[] {
  const deck = 10.4, rail = deck + 1
  const out: Box[] = [
    stone([cx, (deck - 0.4) / 2, cz], [3, deck - 0.4, 3]),
    wood([cx, deck - 0.2, cz], [4.4, 0.4, 4.4]),
    // Rails on -x, +z and -z; the stairs arrive on +x.
    wood([cx - 2.1, rail, cz], [0.12, 0.12, 4.4]),
    wood([cx, rail, cz + 2.1], [4.4, 0.12, 0.12]),
    wood([cx, rail, cz - 2.1], [4.4, 0.12, 0.12]),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => wood([cx + x * 2.1, deck + 0.5, cz + z * 2.1], [0.18, 1, 0.18])),
  ]
  for (let i = 1; i <= 12; i++) {
    const a = (i * Math.PI) / 6
    out.push(wood([cx + Math.cos(a) * 3.8, 0.8 * i - 0.2, cz + Math.sin(a) * 3.8], [1.8, 0.4, 1.6], [0, -a - Math.PI / 2, 0]))
  }
  return out
}

// Ruins (west field): broken stone walls with gaps and a doorway, pillars, waist-high rubble.
const RUINS: Box[] = [
  stone([-48, 1.5, -6], [8, 3, 0.8]),
  stone([-38, 2, -6], [6, 4, 0.8]),
  stone([-52, 1, 2], [0.8, 2, 8]),
  stone([-28, 1.25, 4], [0.8, 2.5, 6]),
  stone([-44, 1.75, 10], [5, 3.5, 0.8]),
  stone([-34, 0.9, 10], [4, 1.8, 0.8]),
  stone([-42.5, 3.25, -6], [4, 0.5, 0.8]), // lintel over the doorway
  stone([-42, 2.5, 2], [1, 5, 1]),
  stone([-36, 2, -1], [1, 4, 1]),
  stone([-33, 1.5, 5], [1, 3, 1]),
  stone([-46, 0.5, 4], [2.5, 1, 1.2]),
  stone([-38, 0.5, 6], [1.2, 1, 2.5]),
  stone([-31, 0.6, -2], [2, 1.2, 2]),
]

// Plank bridge over the pond on posts, railed along the deck, with a 15° ramp at each end.
const RAMP = (15 * Math.PI) / 180
const BRIDGE: Box[] = [
  wood([38, 1.8, -55], [22, 0.4, 2.5]),
  wood([27 - 3.73, 0.8, -55], [7.7, 0.4, 2.5], [0, 0, RAMP]),
  wood([49 + 3.73, 0.8, -55], [7.7, 0.4, 2.5], [0, 0, -RAMP]),
  ...[-1, 1].flatMap((side) => [
    wood([38, 3, -55 + side * 1.2], [22, 0.1, 0.1]), // handrail
    ...[28, 33, 38, 43, 48].map((x) => wood([x, 2.5, -55 + side * 1.2], [0.15, 1, 0.15])), // rail posts
    ...[31, 38, 45].map((x) => wood([x, 0.55, -55 + side * 1.1], [0.3, 2.1, 0.3])), // piles into the pond bed
  ]),
]

const BOXES: Box[] = [...columns(32, 0), ...RUINS, ...watchtower(60, -100), ...watchtower(-60, -100), ...BRIDGE]

/** A box whose UVs are scaled to its size, so the texture keeps the same real-world scale on every face. */
function boxGeometry([w, h, d]: Vec3, tile: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]] // +x -x +y -y +z -z, 4 vertices each
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = faces[Math.floor(i / 4)]
    uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile)
  }
  return g
}

function usePbr(name: Mat): THREE.MeshStandardMaterial {
  const [map, normalMap, arm] = useTexture(['diff', 'nor_gl', 'arm'].map((m) => `/textures/${name}_${m}.webp`), (texs) => {
    for (const t of texs) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8 }
    texs[0].colorSpace = THREE.SRGBColorSpace
  })
  // arm = AO (R), roughness (G), metalness (B).
  return useMemo(() => new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm }), [map, normalMap, arm])
}

export function Structures() {
  const root = useRef<THREE.Group>(null)
  useCastShadow(root)
  const mats = { stone: usePbr('stone'), wood: usePbr('wood') }
  const geos = useMemo(() => BOXES.map((b) => boxGeometry(b.size, TILE[b.mat])), [])
  return (
    <group ref={root}>
      {BOXES.map((b, i) => (
        <RigidBody key={i} type="fixed" colliders={false} position={b.pos} rotation={b.rot}>
          <CuboidCollider args={[b.size[0] / 2, b.size[1] / 2, b.size[2] / 2]} />
          <mesh geometry={geos[i]} material={mats[b.mat]} />
        </RigidBody>
      ))}
    </group>
  )
}
