import { useMemo } from 'react'
import * as THREE from 'three'
import { ARENA, MAP } from '../game/config'
import { useGameStore } from '../store/gameStore'
import { seeded } from './random'
import { hdr } from './glow'
import { windUniforms } from './wind'

// Low ground mist, faint moonlight shafts and fireflies. All camera-facing quads / points in
// shaders with their own soft distance fade (so nothing pops or shows a hard sprite edge).

/** Tileable-ish soft cloud texture (a few octaves of blurred random blobs). */
function mistTexture(): THREE.CanvasTexture {
  const s = 128, c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  const rand = seeded(9)
  for (let i = 0; i < 60; i++) {
    const x = rand() * s, y = s * 0.3 + rand() * s * 0.4, r = 8 + rand() * 30
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(255,255,255,${0.08 + rand() * 0.12})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  }
  const t = new THREE.CanvasTexture(c)
  return t
}

// Camera-facing quad: width along the camera's right vector, height straight up (mist stays a low band).
const billboardVert = /* glsl */ `
  attribute vec4 aData; // xyz center, w seed
  attribute vec2 aSize;
  uniform float uTime;
  uniform vec2 uLean; // horizontal shift per metre of height (light shafts lean with the moon)
  varying vec2 vUv;
  varying float vFade;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aData.w;
    vec3 center = aData.xyz + vec3(sin(uTime * 0.03 + aData.w * 6.0) * 3.0, 0.0, cos(uTime * 0.025 + aData.w * 4.0) * 3.0);
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    float up = position.y * aSize.y;
    vec3 world = center + right * position.x * aSize.x + vec3(uLean.x * up, up, uLean.y * up);
    vec4 mv = viewMatrix * vec4(world, 1.0);
    float d = -mv.z;
    vFade = smoothstep(2.0, 9.0, d) * exp(-pow(d * 0.018, 2.0)); // gone right in front of you and far away
    gl_Position = projectionMatrix * mv;
  }
`

const mistFrag = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFade;
  varying float vSeed;
  void main() {
    vec2 uv = vUv + vec2(uTime * 0.004 + vSeed, 0.0);
    float a = texture2D(uMap, uv).a; // alpha: canvas color channels are un-premultiplied (white wherever any blob is)
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
    gl_FragColor = vec4(uColor, a * edge * vFade * 0.35);
  }
`

const shaftFrag = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float across = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
    float along = smoothstep(0.0, 0.6, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
    float a = across * across * along * vFade;
    gl_FragColor = vec4(uColor * a, a);
  }
`

const fireflyVert = /* glsl */ `
  attribute vec4 aData; // xyz home, w phase
  uniform float uTime;
  varying float vGlow;
  void main() {
    float ph = aData.w;
    vec3 p = aData.xyz + vec3(sin(uTime * 0.31 + ph * 7.0) * 1.6, sin(uTime * 0.53 + ph * 3.0) * 0.6, cos(uTime * 0.27 + ph * 5.0) * 1.6);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float blink = smoothstep(0.55, 1.0, sin(uTime * (0.8 + fract(ph * 13.0)) + ph * 40.0) * 0.5 + 0.5);
    float d = -mv.z;
    vGlow = blink * exp(-pow(d * 0.02, 2.0));
    gl_PointSize = 0.18 * 600.0 / max(d, 0.5);
    gl_Position = projectionMatrix * mv;
  }
`

const fireflyFrag = /* glsl */ `
  uniform vec3 uColor;
  varying float vGlow;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.0, 1.0, r)) * vGlow;
    a *= a;
    gl_FragColor = vec4(uColor * a, a);
  }
`

/** Billboards sharing one quad: aData = center + seed, aSize = width/height. */
function billboards(items: { x: number; y: number; z: number; w: number; h: number; seed: number }[], mat: THREE.ShaderMaterial) {
  const geo = new THREE.InstancedBufferGeometry()
  geo.copy(new THREE.PlaneGeometry(1, 1) as unknown as THREE.InstancedBufferGeometry)
  geo.instanceCount = items.length
  geo.setAttribute('aData', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap((i) => [i.x, i.y, i.z, i.seed])), 4))
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap((i) => [i.w, i.h])), 2))
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}

/** Time comes from the shared wind clock (ticked by MoonLight). */
export function Atmosphere() {
  const quality = useGameStore((s) => s.quality)
  const high = quality === 'high'

  const { mist, shafts, fireflies } = useMemo(() => {
    const rand = seeded(1234)
    const [cx, cz] = ARENA.center
    const inArena = (r: number) => {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r
      return [cx + Math.cos(a) * d, cz + Math.sin(a) * d]
    }

    // Mist: wide low banks across the forest, a little denser over the pond and the grove.
    const banks = Array.from({ length: high ? 46 : 16 }, (_, i) => {
      const [x, z] = i % 5 === 0 ? [MAP.pond.x + (rand() - 0.5) * 14, MAP.pond.z + (rand() - 0.5) * 14] : inArena(ARENA.radius - 15)
      return { x, y: 0.7 + rand() * 0.9, z, w: 12 + rand() * 10, h: 2.2 + rand() * 1.5, seed: rand() }
    })
    const mistMat = new THREE.ShaderMaterial({
      vertexShader: billboardVert, fragmentShader: mistFrag,
      uniforms: { uTime: windUniforms.uTime, uLean: { value: new THREE.Vector2() }, uMap: { value: mistTexture() }, uColor: { value: new THREE.Color('#7d92ae') } },
      transparent: true, depthWrite: false,
    })

    // Light shafts: tall faint beams leaning with the moon, in open spots.
    const spots = [[8, -12], [-14, 18], [MAP.pond.x - 4, MAP.pond.z + 6], [MAP.grove.x + 12, MAP.grove.z + 10], [-24, -74], [24, -92]]
    const shaftMat = new THREE.ShaderMaterial({
      vertexShader: billboardVert, fragmentShader: shaftFrag,
      uniforms: { uTime: { value: 0 }, uLean: { value: new THREE.Vector2(-0.45, -0.22) }, uColor: { value: new THREE.Color('#a8c6ff').multiplyScalar(0.12) } }, // moon sits up and to +x/+z
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const shaftMesh = billboards(spots.map(([x, z], i) => ({ x, y: 12, z, w: 3 + (i % 3), h: 26, seed: i })), shaftMat)

    // Fireflies: around the pond and grove, plus a sprinkle everywhere.
    const n = high ? 260 : 100
    const data = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      const k = i % 10
      const [x, z] = k < 4 ? [MAP.pond.x + (rand() - 0.5) * 26, MAP.pond.z + (rand() - 0.5) * 26]
        : k < 7 ? [MAP.grove.x + (rand() - 0.5) * 40, MAP.grove.z + (rand() - 0.5) * 40]
        : inArena(ARENA.radius - 10)
      data.set([x, 0.5 + rand() * 2.5, z, rand()], i * 4)
    }
    const fgeo = new THREE.BufferGeometry()
    fgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    fgeo.setAttribute('aData', new THREE.BufferAttribute(data, 4))
    const fmat = new THREE.ShaderMaterial({
      vertexShader: fireflyVert, fragmentShader: fireflyFrag,
      uniforms: { uTime: windUniforms.uTime, uColor: { value: hdr('#d9ff73', 4) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const points = new THREE.Points(fgeo, fmat)
    points.frustumCulled = false

    return { mist: billboards(banks, mistMat), shafts: shaftMesh, fireflies: points }
  }, [high])

  return (
    <>
      <primitive object={mist} />
      <primitive object={shafts} />
      <primitive object={fireflies} />
    </>
  )
}
