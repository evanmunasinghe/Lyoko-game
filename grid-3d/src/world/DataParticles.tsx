import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded } from './random'
import { hdr, radialTexture } from './glow'

const COUNT = 900
const RADIUS = 120
const TOP = 30

/** Floating data motes drifting upward. One Points draw call; buffer mutated in place. */
export function DataParticles() {
  const points = useRef<THREE.Points>(null)
  const sprite = useMemo(() => radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), [])
  const color = useMemo(() => hdr('#6ff6ff', 2.2), [])
  const { positions, speeds } = useMemo(() => {
    const rand = seeded(42)
    const positions = new Float32Array(COUNT * 3)
    const speeds = new Float32Array(COUNT)
    for (let i = 0; i < COUNT; i++) {
      positions[i * 3] = (rand() - 0.5) * RADIUS * 2
      positions[i * 3 + 1] = rand() * TOP
      positions[i * 3 + 2] = (rand() - 0.5) * RADIUS * 2 - 40
      speeds[i] = 0.3 + rand() * 0.9
    }
    return { positions, speeds }
  }, [])

  useFrame(({ clock }, dt) => {
    const geo = points.current?.geometry
    if (!geo) return
    const t = clock.elapsedTime
    for (let i = 0; i < COUNT; i++) {
      const y = i * 3 + 1
      positions[y] += speeds[i] * dt
      positions[i * 3] += Math.sin(t * 0.5 + i) * 0.004 // gentle sway
      if (positions[y] > TOP) positions[y] = 0
    }
    geo.attributes.position.needsUpdate = true
  })

  return (
    <points ref={points} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        map={sprite}
        color={color}
        size={0.35}
        sizeAttenuation
        transparent
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  )
}
