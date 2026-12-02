import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Stars } from '@react-three/drei'
import * as THREE from 'three'
import { PALETTE } from './glow'
import { useGameStore } from '../store/gameStore'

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

// Map events re-tint the night: Blood Moon (red sky + fog), Fog of the Hungry (thick grey fog).
const BASE = { top: uniforms.uTop.value.clone(), horizon: uniforms.uHorizon.value.clone(), band: uniforms.uBand.value.clone(), fog: new THREE.Color('#0b1a2a'), density: 0.016 }
const BLOOD = { top: new THREE.Color('#0a0002'), horizon: new THREE.Color('#5a0610'), band: new THREE.Color('#ff2030'), fog: new THREE.Color('#2a0508') }
const FOG = { fog: new THREE.Color('#1c2228'), density: 0.06 }
const mix = { blood: 0, fog: 0 }

/** Gradient sky dome that follows the camera, plus a star field. */
export function Sky() {
  const dome = useRef<THREE.Mesh>(null)
  useFrame(({ camera, scene }, dt) => {
    dome.current?.position.copy(camera.position)
    const kind = useGameStore.getState().event?.kind
    mix.blood = THREE.MathUtils.damp(mix.blood, kind === 'bloodmoon' ? 1 : 0, 1.5, dt)
    mix.fog = THREE.MathUtils.damp(mix.fog, kind === 'fog' ? 1 : 0, 1, dt)
    uniforms.uTop.value.copy(BASE.top).lerp(BLOOD.top, mix.blood).lerp(FOG.fog, mix.fog * 0.6)
    uniforms.uHorizon.value.copy(BASE.horizon).lerp(BLOOD.horizon, mix.blood).lerp(FOG.fog, mix.fog)
    uniforms.uBand.value.copy(BASE.band).lerp(BLOOD.band, mix.blood).multiplyScalar(1 - mix.fog * 0.9)
    const fog = scene.fog as THREE.FogExp2 | null
    if (fog) {
      fog.color.copy(BASE.fog).lerp(BLOOD.fog, mix.blood).lerp(FOG.fog, mix.fog)
      fog.density = THREE.MathUtils.lerp(BASE.density, FOG.density, mix.fog)
    }
  })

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
