import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'

export interface Placement {
  x: number; y: number; z: number // y = ground height (terrain.ts)
  scale: number; rot: number
}

const CHUNK = 30 // metres: instances are grouped into map chunks, so chunks off screen (or outside the shadow box) are skipped
const LOD_DIST = 45 // chunks whose center is farther than this from the camera draw the simplified model

/** Every mesh in a loaded GLB, paired with its transform inside the file. */
function meshParts(scene: THREE.Object3D): { mesh: THREE.Mesh; local: THREE.Matrix4 }[] {
  scene.updateMatrixWorld(true)
  const list: { mesh: THREE.Mesh; local: THREE.Matrix4 }[] = []
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) list.push({ mesh: o, local: o.matrixWorld.clone() })
  })
  return list
}

/**
 * Draws one GLB at many placements, as instanced meshes split into map chunks (one draw call per mesh
 * per visible chunk). With `lodUrl`, far chunks swap to a simplified copy of the model (same materials;
 * see scripts/make-lod.mjs).
 */
export function Scatter({ url, lodUrl, items, castShadow = false }: { url: string; lodUrl?: string; items: Placement[]; castShadow?: boolean }) {
  const { scene } = useGLTF(url)
  const lodScene = useGLTF(lodUrl ?? url).scene // hooks can't be conditional; without lodUrl this is the cached full model
  const camera = useRef(new THREE.Vector3())
  const tick = useRef(0)

  const { group, chunks } = useMemo(() => {
    const parts = meshParts(scene)
    const lodParts = lodUrl ? meshParts(lodScene) : null

    // Cut-out foliage: a low threshold + alpha-to-coverage (uses the composer's MSAA)
    // keeps distant needles from vanishing as mipmaps average their alpha down.
    for (const { mesh } of parts) {
      for (const mat of [mesh.material].flat()) {
        if (mat.alphaTest > 0 || mat.transparent) {
          mat.transparent = false
          mat.alphaTest = 0.15
          mat.alphaToCoverage = true
        }
      }
    }

    // Group placements by chunk.
    const cells = new Map<string, Placement[]>()
    for (const it of items) {
      const key = `${Math.floor(it.x / CHUNK)},${Math.floor(it.z / CHUNK)}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key)!.push(it)
    }

    const group = new THREE.Group()
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    const instancedFor = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], local: THREE.Matrix4, list: Placement[]) => {
      const inst = new THREE.InstancedMesh(geo, mat, list.length)
      list.forEach((it, i) => {
        m.compose(new THREE.Vector3(it.x, it.y, it.z), q.setFromAxisAngle(up, it.rot), new THREE.Vector3().setScalar(it.scale))
        inst.setMatrixAt(i, m.multiply(local))
      })
      inst.instanceMatrix.needsUpdate = true
      inst.computeBoundingSphere()
      inst.castShadow = castShadow
      inst.receiveShadow = true
      group.add(inst)
      return inst
    }

    const chunks = [...cells.values()].map((list) => {
      const center = new THREE.Vector3(list.reduce((s, i) => s + i.x, 0) / list.length, list.reduce((s, i) => s + i.y, 0) / list.length, list.reduce((s, i) => s + i.z, 0) / list.length)
      const full = parts.map((p) => instancedFor(p.mesh.geometry, p.mesh.material, p.local, list))
      const lod = lodParts?.map((p, i) => instancedFor(p.mesh.geometry, parts[i].mesh.material, p.local, list)) ?? []
      for (const l of lod) l.visible = false
      return { center, full, lod }
    })
    return { group, chunks }
  }, [scene, lodScene, lodUrl, items, castShadow])

  // Pick full or simplified per chunk a few times a second (no need every frame).
  useFrame((state, dt) => {
    if (!lodUrl) return
    tick.current -= dt
    if (tick.current > 0) return
    tick.current = 0.2
    camera.current.copy(state.camera.position).setY(0)
    for (const c of chunks) {
      const far = c.center.distanceTo(camera.current) > LOD_DIST
      for (const f of c.full) f.visible = !far
      for (const l of c.lod) l.visible = far
    }
  })

  return <primitive object={group} />
}
