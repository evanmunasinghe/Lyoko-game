import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ARENA } from '../game/config'

// Mountain ranges on the horizon, outside the arena wall: visual only (no collider; the wall keeps players in).
// The scene fog would erase anything this far, so they skip it and draw as dark ridgelines whose feet
// fade into the current fog colour (which map events re-tint).

const [CX, CZ] = ARENA.center
const R0 = 175 // inner edge, past the ground's fogged-out rim
const R1 = 330
const SEG_A = 240, SEG_R = 24

/** Seamless around the ring: integer frequencies in the angle. */
function ridge(a: number, k: number): number {
  return 0.5 + 0.22 * Math.sin(3 * a + 1.1 + k) + 0.14 * Math.sin(7 * a + 2.3 + k * 2) + 0.09 * Math.sin(15 * a + 0.4 + k * 3) + 0.05 * Math.sin(31 * a + k * 5)
}

function mountainGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], t: number[] = [], idx: number[] = []
  for (let j = 0; j <= SEG_R; j++) {
    const v = j / SEG_R, r = R0 + v * (R1 - R0)
    for (let i = 0; i <= SEG_A; i++) {
      const a = (i / SEG_A) * Math.PI * 2
      // Two ranges: a lower front ridge and a taller back one, both peaking away from the edges.
      const front = Math.sin(Math.min(1, v / 0.45) * Math.PI) * 45 * ridge(a, 0)
      const back = Math.sin(Math.max(0, (v - 0.3) / 0.7) * Math.PI) * 95 * ridge(a, 1.7)
      const h = Math.max(front, back) * (0.85 + 0.15 * Math.sin(a * 41 + r * 0.2))
      pos.push(CX + Math.cos(a) * r, h - 2, CZ + Math.sin(a) * r)
      t.push(Math.min(1, h / 40))
    }
  }
  const row = SEG_A + 1
  for (let j = 0; j < SEG_R; j++) for (let i = 0; i < SEG_A; i++) {
    const a = j * row + i, b = a + 1, c = a + row, d = c + 1
    idx.push(a, c, b, b, c, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1))
  g.setIndex(idx)
  return g
}

export function Mountains() {
  const { geometry, material } = useMemo(() => ({
    geometry: mountainGeometry(),
    material: new THREE.ShaderMaterial({
      uniforms: { uBase: { value: new THREE.Color('#0b1a2a') }, uPeak: { value: new THREE.Color('#050d17') } },
      vertexShader: 'attribute float aT; varying float vT; void main() { vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uBase; uniform vec3 uPeak; varying float vT; void main() { gl_FragColor = vec4(mix(uBase, uPeak, smoothstep(0.0, 1.0, vT)), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      side: THREE.DoubleSide,
    }),
  }), [])
  useFrame(({ scene }) => {
    if (scene.fog) material.uniforms.uBase.value.copy(scene.fog.color)
  })
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}
