import { useTexture } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { ARENA, WORLD_SIZE } from '../game/config'

const [CX, CZ] = ARENA.center

const TILE = 6 // metres covered by one texture repeat

/** Forest floor: CC0 Poly Haven "forest_ground_04" PBR set (colour, normal, AO/rough/metal). */
export function Ground() {
  const [map, normalMap, arm] = useTexture(
    ['diff', 'nor_gl', 'arm'].map((m) => `/textures/forest_ground_${m}.webp`),
    (texs) => {
      for (const t of texs) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping
        t.repeat.setScalar((WORLD_SIZE * 2) / TILE)
        t.anisotropy = 8
      }
      texs[0].colorSpace = THREE.SRGBColorSpace
    },
  )

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[WORLD_SIZE, 0.5, WORLD_SIZE]} position={[CX, -0.5, CZ]} />
      </RigidBody>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[CX, 0, CZ]} receiveShadow>
        <planeGeometry args={[WORLD_SIZE * 2, WORLD_SIZE * 2]} />
        {/* arm = AO (R), roughness (G), metalness (B) packed in one image. */}
        <meshStandardMaterial map={map} normalMap={normalMap} aoMap={arm} roughnessMap={arm} metalnessMap={arm} />
      </mesh>
    </>
  )
}
