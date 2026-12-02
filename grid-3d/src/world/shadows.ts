import { useLayoutEffect, type RefObject } from 'react'
import * as THREE from 'three'

/** Mark every opaque mesh under `ref` as a shadow caster and receiver (transparent decals and glows stay out of the shadow map). */
export function useCastShadow(ref: RefObject<THREE.Object3D | null>): void {
  useLayoutEffect(() => {
    ref.current?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const mats = [o.material].flat() as THREE.Material[]
      o.castShadow = o.receiveShadow = mats.every((m) => !m.transparent && m.blending === THREE.NormalBlending && !(m instanceof THREE.ShaderMaterial))
    })
  })
}
