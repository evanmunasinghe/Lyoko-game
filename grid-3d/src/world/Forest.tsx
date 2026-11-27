import { useLayoutEffect, useMemo, useRef } from 'react'
import { CylinderCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { seeded } from './random'
import { PALETTE } from './glow'
import { TOWER } from '../game/config'

interface Tree {
  x: number; z: number
  height: number; radius: number; crown: number
  rot: number; tilt: number
  color: THREE.Color
}

const TREE_COUNT = 140
const TREE_COLORS = [PALETTE.cyan, PALETTE.blue, PALETTE.teal, '#5fb8ff']

function layoutTrees(): Tree[] {
  const rand = seeded(7)
  const [tx, , tz] = TOWER.position
  const trees: Tree[] = []
  while (trees.length < TREE_COUNT) {
    const angle = rand() * Math.PI * 2
    const r = 14 + rand() * 130
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r - 40
    const inPath = Math.abs(x) < 7 && z < 12 && z > tz // clear corridor to the tower
    const nearTower = Math.hypot(x - tx, z - tz) < 22
    const nearSpawn = Math.hypot(x, z - 10) < 10
    if (inPath || nearTower || nearSpawn) continue
    trees.push({
      x, z,
      height: 7 + rand() * 8,
      radius: 0.35 + rand() * 0.25,
      crown: 2 + rand() * 1.6,
      rot: rand() * Math.PI,
      tilt: (rand() - 0.5) * 0.3,
      color: new THREE.Color(TREE_COLORS[Math.floor(rand() * TREE_COLORS.length)]),
    })
  }
  return trees
}

/**
 * Crystal data-trees: dark glassy trunk + crowns, each wrapped in a glowing
 * wireframe, with a light ring at the roots. 6 instanced draw calls total.
 */
export function Forest() {
  const trees = useMemo(layoutTrees, [])
  const trunk = useRef<THREE.InstancedMesh>(null)
  const trunkWire = useRef<THREE.InstancedMesh>(null)
  const crown = useRef<THREE.InstancedMesh>(null)
  const crownWire = useRef<THREE.InstancedMesh>(null)
  const topCrystal = useRef<THREE.InstancedMesh>(null)
  const roots = useRef<THREE.InstancedMesh>(null)

  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3()
    const c = new THREE.Color()
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)

    trees.forEach((t, i) => {
      q.setFromEuler(e.set(0, t.rot, 0))
      m.compose(p.set(t.x, t.height / 2, t.z), q, s.set(t.radius, t.height, t.radius))
      trunk.current?.setMatrixAt(i, m)
      m.compose(p, q, s.set(t.radius * 1.04, t.height, t.radius * 1.04))
      trunkWire.current?.setMatrixAt(i, m)

      q.setFromEuler(e.set(t.tilt, t.rot, t.tilt))
      m.compose(p.set(t.x, t.height + t.crown * 0.5, t.z), q, s.set(t.crown, t.crown * 1.6, t.crown))
      crown.current?.setMatrixAt(i, m)
      q.setFromEuler(e.set(-t.tilt, t.rot + 0.6, t.tilt))
      m.compose(p, q, s.set(t.crown * 1.12, t.crown * 1.7, t.crown * 1.12))
      crownWire.current?.setMatrixAt(i, m)

      q.setFromEuler(e.set(0, t.rot, 0))
      m.compose(p.set(t.x, t.height + t.crown * 2.3, t.z), q, s.setScalar(t.crown * 0.35))
      topCrystal.current?.setMatrixAt(i, m)

      m.compose(p.set(t.x, 0.04, t.z), flat, s.setScalar(t.radius * 4))
      roots.current?.setMatrixAt(i, m)

      // Per-tree tint. Values above 1 bloom; the trunk lines stay just under.
      crownWire.current?.setColorAt(i, c.copy(t.color).multiplyScalar(2.6))
      topCrystal.current?.setColorAt(i, c.copy(t.color).multiplyScalar(4))
      roots.current?.setColorAt(i, c.copy(t.color).multiplyScalar(2))
      trunkWire.current?.setColorAt(i, c.copy(t.color).multiplyScalar(0.9))
    })

    for (const ref of [trunk, trunkWire, crown, crownWire, topCrystal, roots]) {
      const mesh = ref.current
      if (!mesh) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }, [trees])

  const n = trees.length
  return (
    <>
      <instancedMesh ref={trunk} args={[undefined, undefined, n]} frustumCulled={false}>
        <cylinderGeometry args={[0.6, 1, 1, 6]} />
        <meshStandardMaterial color="#04121f" metalness={0.8} roughness={0.25} flatShading />
      </instancedMesh>
      <instancedMesh ref={trunkWire} args={[undefined, undefined, n]} frustumCulled={false}>
        <cylinderGeometry args={[0.6, 1, 1, 6, 5, true]} />
        <meshBasicMaterial wireframe toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={crown} args={[undefined, undefined, n]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#061a2e" emissive="#0c3f6a" emissiveIntensity={0.8} metalness={0.4} roughness={0.15} flatShading />
      </instancedMesh>
      <instancedMesh ref={crownWire} args={[undefined, undefined, n]} frustumCulled={false}>
        <octahedronGeometry args={[1, 1]} />
        <meshBasicMaterial wireframe toneMapped={false} transparent opacity={0.9} />
      </instancedMesh>
      <instancedMesh ref={topCrystal} args={[undefined, undefined, n]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={roots} args={[undefined, undefined, n]} frustumCulled={false}>
        <ringGeometry args={[0.8, 1, 6]} />
        <meshBasicMaterial toneMapped={false} transparent opacity={0.8} depthWrite={false} />
      </instancedMesh>

      {/* One fixed body holding all trunk colliders. */}
      <RigidBody type="fixed" colliders={false}>
        {trees.map((t, i) => (
          <CylinderCollider key={i} args={[t.height / 2, t.radius * 1.1]} position={[t.x, t.height / 2, t.z]} />
        ))}
      </RigidBody>
    </>
  )
}
