import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Stars } from '@react-three/drei'
import * as THREE from 'three'
import { PALETTE } from './glow'

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

// Deep navy zenith → blue horizon with a thin bright band of "data haze".
const fragmentShader = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBand;
  varying vec3 vDir;
  void main() {
    float h = vDir.y;
    vec3 c = mix(uHorizon, uTop, smoothstep(-0.02, 0.45, h));
    c += uBand * pow(1.0 - abs(h), 24.0) * 0.9;
    gl_FragColor = vec4(c, 1.0);
  }
`

const uniforms = {
  uTop: { value: new THREE.Color('#01030a') },
  uHorizon: { value: new THREE.Color(PALETTE.horizon) },
  uBand: { value: new THREE.Color('#2a9dff') },
}

/** Gradient sky dome that follows the camera, plus a star field. */
export function Sky() {
  const dome = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => dome.current?.position.copy(camera.position))

  return (
    <>
      <mesh ref={dome} renderOrder={-1}>
        <sphereGeometry args={[280, 32, 16]} />
        <shaderMaterial
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
        />
      </mesh>
      <Stars radius={200} depth={60} count={2500} factor={5} saturation={0} fade speed={0.4} />
    </>
  )
}
