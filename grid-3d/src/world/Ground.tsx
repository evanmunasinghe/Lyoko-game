import { useTexture } from '@react-three/drei'
import { useMemo } from 'react'
import { HeightfieldCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { ARENA, WORLD_SIZE } from '../game/config'
import { GROUND, heightAt } from './terrain'
import { heightfieldArgs } from './heightfield'

const [CX, CZ] = ARENA.center

const TILE = 6 // metres covered by one texture repeat

/** Forest floor, shaped by terrain.ts: CC0 Poly Haven "forest_ground_04" PBR set (colour, normal, AO/rough/metal). */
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

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(GROUND.size, GROUND.size, GROUND.n, GROUND.n).rotateX(-Math.PI / 2)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i) + CX, p.getZ(i) + CZ))
    g.computeVertexNormals()
    return g
  }, [])
  const hf = useMemo(heightfieldArgs, [])

  return (
    <>
      <RigidBody type="fixed" colliders={false} position={[CX, 0, CZ]}>
        <HeightfieldCollider args={hf} />
      </RigidBody>

      <mesh geometry={geometry} position={[CX, 0, CZ]} receiveShadow>
        {/* arm = AO (R), roughness (G), metalness (B) packed in one image. */}
        <meshStandardMaterial map={map} normalMap={normalMap} aoMap={arm} roughnessMap={arm} metalnessMap={arm} />
      </mesh>
    </>
  )
}
