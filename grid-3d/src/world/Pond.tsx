import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { MAP } from '../game/config'
import { seeded } from './random'
import { Scatter, type Placement } from './Scatter'
import { bladeGeometry } from './Grass'
import { addWind } from './wind'

// A shallow forest pond: rippling water that reflects the sky lights, a muddy bed, rocks, reeds and lily pads.
// Walkable (Player.tsx slows you and splashes while you wade).

const { x: PX, z: PZ, r: R } = MAP.pond

/** Tileable ripple normal map: sum of sine waves with integer frequencies, converted to normals. */
function rippleNormals(): THREE.DataTexture {
  const n = 256
  const h = new Float32Array(n * n)
  const waves = [[3, 1, 0.0], [1, 4, 1.3], [5, -2, 2.1], [-2, 7, 0.7], [8, 3, 4.2], [-6, -5, 3.3]]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 0
      for (const [fx, fy, ph] of waves) v += Math.sin(((x * fx + y * fy) / n) * Math.PI * 2 + ph) / Math.hypot(fx, fy)
      h[y * n + x] = v
    }
  }
  const data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]
      const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]
      const v = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize()
      data.set([(v.x * 0.5 + 0.5) * 255, (v.y * 0.5 + 0.5) * 255, (v.z * 0.5 + 0.5) * 255, 255], (y * n + x) * 4)
    }
  }
  const t = new THREE.DataTexture(data, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(9, 9)
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.needsUpdate = true
  return t
}

export function Pond() {
  const { water, rocks, reeds, pads } = useMemo(() => {
    const rand = seeded(808)
    const normalMap = rippleNormals()
    const water = new THREE.MeshStandardMaterial({
      color: '#04121a', roughness: 0.22, metalness: 0.1, normalMap, normalScale: new THREE.Vector2(0.12, 0.12),
      transparent: true, opacity: 0.92, envMapIntensity: 0.7,
    })

    // Rocks around the rim, partly sunk into the bank.
    const rocks: Placement[] = []
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rand() * 0.2, d = R + 0.2 + rand() * 1.2
      rocks.push({ x: PX + Math.cos(a) * d, y: 0, z: PZ + Math.sin(a) * d, scale: 0.2 + rand() * 0.35, rot: rand() * 6.28 })
    }

    // Reeds: clumps on the bank and in the shallows at the edge.
    const reedMat = new THREE.MeshLambertMaterial({ color: '#56662f', side: THREE.DoubleSide })
    addWind(reedMat, 0.07)
    const reedCount = 170
    const reeds = new THREE.InstancedMesh(bladeGeometry(0.05, 4), reedMat, reedCount)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    for (let i = 0; i < reedCount; i++) {
      const clump = Math.floor(i / 7)
      const a = clump * 2.4 + rand() * 0.25, d = R - 0.9 + (clump % 3) * 0.8 + rand() * 0.5
      e.set((rand() - 0.5) * 0.25, rand() * 6.28, (rand() - 0.5) * 0.25)
      m.compose(new THREE.Vector3(PX + Math.cos(a) * d + (rand() - 0.5) * 0.4, 0, PZ + Math.sin(a) * d + (rand() - 0.5) * 0.4), q.setFromEuler(e), new THREE.Vector3(1, 1 + rand() * 0.9, 1))
      reeds.setMatrixAt(i, m)
    }
    reeds.computeBoundingSphere()
    reeds.castShadow = true

    // Lily pads: notched discs floating on the surface.
    const padMat = new THREE.MeshStandardMaterial({ color: '#2f4a22', roughness: 0.5, side: THREE.DoubleSide })
    const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(0.35, 16, 0.35, Math.PI * 2 - 0.5).rotateX(-Math.PI / 2), padMat, 16)
    for (let i = 0; i < 16; i++) {
      const a = rand() * 6.28, d = 2 + rand() * (R - 3.5)
      m.compose(new THREE.Vector3(PX + Math.cos(a) * d, 0.075, PZ + Math.sin(a) * d), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), new THREE.Vector3().setScalar(0.6 + rand() * 0.8))
      pads.setMatrixAt(i, m)
    }
    pads.computeBoundingSphere()
    pads.receiveShadow = true

    return { water, rocks, reeds, pads }
  }, [])

  useFrame((_, dt) => {
    const map = water.normalMap!
    map.offset.x += dt * 0.012
    map.offset.y += dt * 0.007
  })

  return (
    <group>
      {/* Muddy bed, then the water surface just above it */}
      <mesh position={[PX, 0.015, PZ]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[R + 1.1, 48]} />
        <meshStandardMaterial color="#16120d" roughness={0.35} />
      </mesh>
      <mesh position={[PX, 0.06, PZ]} rotation-x={-Math.PI / 2} material={water} receiveShadow>
        <circleGeometry args={[R, 64]} />
      </mesh>
      <primitive object={pads} />
      <primitive object={reeds} />
      <Scatter url="/models/boulder_02.glb" lodUrl="/models/boulder_02_lod.glb" items={rocks} castShadow />
    </group>
  )
}

useGLTF.preload('/models/boulder_02.glb')
