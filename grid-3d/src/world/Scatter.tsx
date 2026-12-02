import { useLayoutEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'

export interface Placement {
  x: number; z: number
  scale: number; rot: number
}

/**
 * Draws one GLB at many placements: every mesh in the file becomes a single
 * InstancedMesh, so 100 trees cost one draw call per mesh, not 100.
 */
export function Scatter({ url, items, castShadow = false }: { url: string; items: Placement[]; castShadow?: boolean }) {
  const { scene } = useGLTF(url)

  // Each mesh paired with its transform inside the file.
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true)
    const list: { mesh: THREE.Mesh; local: THREE.Matrix4 }[] = []
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) list.push({ mesh: o, local: o.matrixWorld.clone() })
    })
    return list
  }, [scene])

  return (
    <>
      {parts.map((p, i) => (
        <Part key={i} {...p} items={items} castShadow={castShadow} />
      ))}
    </>
  )
}

function Part({ mesh, local, items, castShadow }: { mesh: THREE.Mesh; local: THREE.Matrix4; items: Placement[]; castShadow: boolean }) {
  const inst = useMemo(() => {
    // Cut-out foliage: a low threshold + alpha-to-coverage (uses the composer's MSAA)
    // keeps distant needles from vanishing as mipmaps average their alpha down.
    for (const mat of [mesh.material].flat()) {
      if (mat.alphaTest > 0 || mat.transparent) {
        mat.transparent = false
        mat.alphaTest = 0.15
        mat.alphaToCoverage = true
      }
    }
    return new THREE.InstancedMesh(mesh.geometry, mesh.material, items.length)
  }, [mesh, items.length])

  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    items.forEach((it, i) => {
      m.compose(new THREE.Vector3(it.x, 0, it.z), q.setFromAxisAngle(up, it.rot), new THREE.Vector3().setScalar(it.scale))
      inst.setMatrixAt(i, m.multiply(local))
    })
    inst.instanceMatrix.needsUpdate = true
    inst.computeBoundingSphere()
  }, [inst, items, local])

  return <primitive object={inst} castShadow={castShadow} receiveShadow />
}
