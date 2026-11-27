import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MAX_PARTICLES, particles } from '../game/fx'

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const s = new THREE.Vector3()

/** Renders the shared particle pool (hit sparks, death bursts, sprint trails) in one draw call. */
export function Particles() {
  const mesh = useRef<THREE.InstancedMesh>(null)

  useFrame((_, dt) => {
    const im = mesh.current
    if (!im) return
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i]
      if (p.life > 0) {
        p.life -= dt
        p.pos.addScaledVector(p.vel, dt)
        p.vel.multiplyScalar(Math.exp(-p.drag * dt))
      }
      const k = Math.max(0, p.life / p.maxLife)
      m.compose(p.pos, q, s.setScalar(p.size * k))
      im.setMatrixAt(i, m)
      im.setColorAt(i, p.color)
    }
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_PARTICLES]} frustumCulled={false}>
      <octahedronGeometry args={[1, 0]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}
