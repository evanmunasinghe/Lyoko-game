import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { ARENA } from '../game/config'
import { runtime } from '../game/runtime'
import { hdr, PALETTE } from './glow'

const { radius: R, wallHeight: H } = ARENA
const [CX, CZ] = ARENA.center
const CELL = 3 // metres per grid cell
const COLS = Math.round((Math.PI * 2 * R) / CELL) // integer: the grid tiles across the cylinder seam

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vDepth;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uPlayer;
  uniform vec2 uCells;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vDepth;

  // Anti-aliased grid line: never thinner than a pixel, so it doesn't shimmer.
  float gridLine(vec2 p) {
    vec2 g = abs(fract(p) - 0.5);
    vec2 w = max(fwidth(p) * 1.2, vec2(0.01));
    vec2 l = smoothstep(vec2(0.5) - w, vec2(0.5), g);
    return max(l.x, l.y);
  }

  void main() {
    vec2 p = vUv * uCells + vec2(0.0, -uTime * 0.25); // grid drifts upward
    float grid = gridLine(p);
    float fade = pow(1.0 - vUv.y, 1.6);                 // bright at the floor, gone at the top
    float near = 1.0 - smoothstep(2.0, 8.0, distance(vWorld.xz, uPlayer.xz)); // lights up as you approach
    float scan = smoothstep(0.96, 1.0, sin(vUv.y * 6.0 - uTime * 1.5)) * 0.5; // slow bands rising
    float fog = exp(-pow(vDepth * 0.012, 2.0));         // far side fades like the scene fog
    float a = (0.04 + grid * (0.25 + near * 0.9) + scan * 0.15 + near * 0.12) * fade * fog;
    a = min(a, 1.0);
    gl_FragColor = vec4(uColor * a, a);
  }
`

/** Glowing data barrier enclosing the whole forest: see-through, solid, and not climbable (see Player.tsx). */
export function ArenaWall() {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: hdr(PALETTE.cyan, 1.6) },
      uPlayer: { value: new THREE.Vector3() },
      uCells: { value: new THREE.Vector2(COLS, H / CELL) },
    },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }), [])
  const baseMat = useMemo(() => new THREE.MeshBasicMaterial({ color: hdr(PALETTE.cyan, 2.2), toneMapped: false }), [])

  // Ring of boxes, inner face exactly at R (same pattern as the tower walls).
  const walls = useMemo(() => {
    const n = 64, rm = R + 0.5, half = rm * Math.sin(Math.PI / n) * 1.05
    return Array.from({ length: n }, (_, i) => {
      const a = ((i + 0.5) / n) * Math.PI * 2
      return { pos: [Math.sin(a) * rm, H / 2, Math.cos(a) * rm] as [number, number, number], rot: a, half: [half, H / 2, 0.5] as [number, number, number] }
    })
  }, [])

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uPlayer.value.copy(runtime.player.pos)
  })

  return (
    <group position={[CX, 0, CZ]}>
      <RigidBody type="fixed" colliders={false}>
        {walls.map((w, i) => <CuboidCollider key={i} args={w.half} position={w.pos} rotation={[0, w.rot, 0]} />)}
      </RigidBody>
      <mesh position-y={H / 2} material={mat} renderOrder={1}>
        <cylinderGeometry args={[R, R, H, 256, 1, true]} />
      </mesh>
      {/* Bright seam where the wall meets the floor */}
      <mesh position-y={0.03} rotation-x={-Math.PI / 2} material={baseMat}>
        <ringGeometry args={[R - 0.08, R, 256]} />
      </mesh>
    </group>
  )
}
