import { useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { BallCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { seeded } from './random'
import { Scatter, type Placement } from './Scatter'
import { heightAt } from './terrain'
import { MAP, TOWER } from '../game/config'
import { radialTexture } from './glow'
import * as THREE from 'three'
import { useGameStore } from '../store/gameStore'

// CC0 models from Poly Haven, decimated + compressed (meshopt, webp) to ~4 MB total.
const M = (name: string) => `/models/${name}.glb`
const MODELS = ['fir', 'boulder_01', 'boulder_02', 'tree_stump_01', 'dead_tree_trunk', 'shrub_02', 'shrub_03', 'fern_02']
MODELS.forEach((n) => useGLTF.preload(M(n)))
// Simplified copies drawn for far-away chunks (scripts/make-lod.mjs).
const LOD = (name: string) => `/models/${name}_lod.glb`
;['fir', 'boulder_01', 'boulder_02', 'tree_stump_01', 'dead_tree_trunk'].forEach((n) => useGLTF.preload(LOD(n)))

const near = (x: number, z: number, c: { x: number; z: number }, r: number) => Math.hypot(x - c.x, z - c.z) < r

/** Random spots in a ring around the arena, keeping the spawn, the tower path, the tower, the pond and the bamboo grove clear. */
export function scatter(seed: number, count: number, scale: [number, number], rMin = 14, rMax = 144): Placement[] {
  const rand = seeded(seed)
  const [tx, , tz] = TOWER.position
  const out: Placement[] = []
  while (out.length < count) {
    const angle = rand() * Math.PI * 2
    const r = rMin + rand() * (rMax - rMin)
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r - 40
    const inPath = Math.abs(x) < 7 && z < 12 && z > tz
    const nearTower = Math.hypot(x - tx, z - tz) < 22
    const nearSpawn = Math.hypot(x, z - 10) < 10
    const inWater = near(x, z, MAP.pond, MAP.pond.r + 3)
    const inGrove = near(x, z, MAP.grove, MAP.grove.r + 2)
    const inStructure = MAP.structures.some((c) => near(x, z, c, c.r))
    if (inPath || nearTower || nearSpawn || inWater || inGrove || inStructure) continue
    out.push({ x, y: heightAt(x, z) - 0.3, z, scale: scale[0] + rand() * (scale[1] - scale[0]), rot: rand() * Math.PI * 2 })
  }
  return out
}

/**
 * Firs are too heavy to render into the shadow map (~95k triangles each),
 * so each gets a soft dark disc under its canopy instead: one instanced draw.
 */
function CanopyShadows({ items }: { items: Placement[] }) {
  const mesh = useMemo(() => {
    const mat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.5)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false })
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, items.length)
    const mtx = new THREE.Matrix4()
    items.forEach((t, i) => m.setMatrixAt(i, mtx.makeScale(6 * t.scale, 1, 6 * t.scale).setPosition(t.x, t.y + 0.35, t.z)))
    m.computeBoundingSphere()
    m.renderOrder = -1
    return m
  }, [items])
  return <primitive object={mesh} />
}

/** Night forest: fir trees, boulders, stumps and undergrowth. */
export function Forest() {
  const quality = useGameStore((s) => s.quality)
  const set = useMemo(
    () => ({
      firs: scatter(7, 110, [0.7, 1.15]), // source fir is 14.5 m tall
      boulders1: scatter(11, 18, [1.5, 3]),
      boulders2: scatter(12, 18, [1.2, 2.5]),
      stumps: scatter(13, 20, [1, 1.6]),
      logs: scatter(14, 12, [1, 1.6]),
      shrubs2: scatter(15, 90, [0.6, 1.1], 10),
      shrubs3: scatter(16, 90, [0.8, 1.6], 10),
      ferns: scatter(17, 160, [1, 2], 8),
    }),
    [],
  )

  // Each fir is ~95k triangles: Low graphics draws half of them (and drops their colliders too).
  const firs = useMemo(() => (quality === 'high' ? set.firs : set.firs.filter((_, i) => i % 2 === 0)), [quality, set])

  return (
    <>
      <Scatter url={M('fir')} lodUrl={LOD('fir')} items={firs} />
      <CanopyShadows items={firs} />
      <Scatter url={M('boulder_01')} lodUrl={LOD('boulder_01')} items={set.boulders1} castShadow />
      <Scatter url={M('boulder_02')} lodUrl={LOD('boulder_02')} items={set.boulders2} castShadow />
      <Scatter url={M('tree_stump_01')} lodUrl={LOD('tree_stump_01')} items={set.stumps} castShadow />
      <Scatter url={M('dead_tree_trunk')} lodUrl={LOD('dead_tree_trunk')} items={set.logs} castShadow />
      <Scatter url={M('shrub_02')} items={set.shrubs2} />
      <Scatter url={M('shrub_03')} items={set.shrubs3} />
      <Scatter url={M('fern_02')} items={set.ferns} />

      {/* Solid: trunks and rocks. Plants stay walk-through. */}
      <RigidBody type="fixed" colliders={false}>
        {firs.map((t, i) => (
          <CylinderCollider key={`f${i}`} args={[6, 0.4 * t.scale]} position={[t.x, t.y + 6, t.z]} />
        ))}
        {[...set.boulders1, ...set.boulders2].map((b, i) => (
          <BallCollider key={`b${i}`} args={[0.8 * b.scale]} position={[b.x, b.y + 0.3 * b.scale, b.z]} />
        ))}
      </RigidBody>
    </>
  )
}
