import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ARENA, MAP, TOWER } from '../game/config'
import { runtime } from '../game/runtime'
import { net } from '../net/net'
import { useGameStore } from '../store/gameStore'
import { GROUND, heightTexture } from './terrain'

const HEIGHT_RES = 256
import { seeded } from './random'
import { WIND_GLSL, windUniforms } from './wind'

// A field of grass that travels with the player: instances tile a TILE-metre square and the vertex
// shader wraps them around the player, so there is always grass nearby at a fixed cost. Blades
// shrink to nothing toward the field edge, sway in the wind and bend away from anyone walking through.

const TILE = 54
const PUSHERS = 12 // local player + remote players + clones

/** A tapered, slightly curved blade: unit height, base at y = 0. */
export function bladeGeometry(width = 0.07, segments = 3): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const w = width * (1 - t) * 0.5
    const curve = t * t * 0.12
    if (i < segments) pos.push(-w, t, curve, w, t, curve)
    else pos.push(0, 1, curve) // tip
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2
    if (i < segments - 1) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    else idx.push(a, a + 1, a + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Three blades fanned around a root, slightly apart and of different heights: reads as a clump. */
function tuftGeometry(): THREE.BufferGeometry {
  return mergeGeometries([0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + i * 0.4
    return bladeGeometry(0.11)
      .scale(1, [1, 0.8, 0.9][i], 1)
      .rotateY(a)
      .translate(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05)
  }))
}

const vertexHead = /* glsl */ `
  ${WIND_GLSL}
  uniform vec3 uCenter;
  uniform float uTile;
  uniform vec3 uPushers[${PUSHERS}];
  uniform vec3 uArena;  // center xz, radius
  uniform vec3 uTower;
  uniform vec3 uPond;
  uniform sampler2D uHeight; // terrain.ts heightTexture()
  uniform vec3 uGround;      // ground square: min x, min z, size
  float groundAt(vec2 p) {
    vec2 t = (p - uGround.xy) / uGround.z;
    return texture2D(uHeight, (t * ${HEIGHT_RES - 1}.0 + 0.5) / ${HEIGHT_RES}.0).r;
  }
  attribute vec2 aOffset;
  attribute vec4 aRand;   // height, yaw, tint, patch threshold
  varying float vH;
  varying float vTint;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`

const vertexBody = /* glsl */ `
  // Wrap this blade's tile slot around the player.
  vec2 rel = mod(aOffset - uCenter.xz + uTile * 0.5, uTile) - uTile * 0.5;
  vec2 root = uCenter.xz + rel;
  float scale = aRand.x * (1.0 - smoothstep(uTile * 0.5 - 17.0, uTile * 0.5 - 1.0, length(rel)));
  // Natural patches: thin out where the low-frequency noise is low.
  float patchy = vnoise(root * 0.09) * 0.7 + vnoise(root * 0.31) * 0.3;
  scale *= step(aRand.w, patchy * 1.6);
  // No grass outside the arena, inside the tower or in the pond.
  if (length(root - uArena.xy) > uArena.z - 0.6 || length(root - uTower.xy) < uTower.z || length(root - uPond.xy) < uPond.z + 0.3) scale = 0.0;

  float h = position.y;
  vH = h;
  vTint = aRand.z;
  float c = cos(aRand.y), s = sin(aRand.y);
  vec3 p = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c) * scale;

  // Wind plus a push away from anyone standing in it.
  vec2 bend = uWind * (windNoise(root) * 0.5 + 0.45) * 0.55;
  for (int i = 0; i < ${PUSHERS}; i++) {
    vec3 q = uPushers[i];
    vec2 d = root - q.xz;
    float dl = length(d);
    float f = (1.0 - smoothstep(0.25, 1.2, dl)) * step(q.y - groundAt(q.xz), 2.5);
    bend += (d / max(dl, 0.001)) * f * 1.4;
  }
  float k = h * h * scale;
  p.xz += bend * k;
  p.y -= dot(bend, bend) * k * 0.25; // bent blades get shorter, not longer
  vec3 transformed = vec3(root.x, groundAt(root), root.y) + p;
`

/** Grass around the player (90k tufts of 3 blades on High, 30k on Low). One draw call. */
export function Grass() {
  const quality = useGameStore((s) => s.quality)
  const count = quality === 'high' ? 90000 : 30000

  const { mesh, uniforms } = useMemo(() => {
    const geo = tuftGeometry()
    const rand = seeded(5)
    const offsets = new Float32Array(count * 2)
    const rnd = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      offsets[i * 2] = rand() * TILE
      offsets[i * 2 + 1] = rand() * TILE
      rnd[i * 4] = 0.3 + rand() * 0.45 // height (m)
      rnd[i * 4 + 1] = rand() * Math.PI * 2
      rnd[i * 4 + 2] = rand()
      rnd[i * 4 + 3] = rand()
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 2))
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 4))

    const uniforms = {
      uCenter: { value: new THREE.Vector3() },
      uTile: { value: TILE },
      uPushers: { value: Array.from({ length: PUSHERS }, () => new THREE.Vector3(1e5, 1e5, 1e5)) },
      uArena: { value: new THREE.Vector3(ARENA.center[0], ARENA.center[1], ARENA.radius) },
      uTower: { value: new THREE.Vector3(TOWER.position[0], TOWER.position[2], TOWER.radius + 0.3) },
      uPond: { value: new THREE.Vector3(MAP.pond.x, MAP.pond.z, MAP.pond.r) },
      uHeight: { value: heightTexture(HEIGHT_RES) },
      uGround: { value: new THREE.Vector3(GROUND.cx - GROUND.size / 2, GROUND.cz - GROUND.size / 2, GROUND.size) },
    }
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, { uTime: windUniforms.uTime, uWind: windUniforms.uWind })
      shader.vertexShader = vertexHead + shader.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0); // soft, even shading like a lawn')
        .replace('#include <begin_vertex>', vertexBody)
      shader.fragmentShader = 'varying float vH;\nvarying float vTint;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `
        vec3 base = mix(vec3(0.07, 0.13, 0.05), vec3(0.11, 0.15, 0.06), vTint);
        vec3 tip = mix(vec3(0.42, 0.58, 0.22), vec3(0.58, 0.6, 0.28), vTint);
        diffuseColor.rgb = mix(base, tip, vH);`,
      )
    }
    mat.customProgramCacheKey = () => 'grass'

    const mesh = new THREE.InstancedMesh(geo, mat, count)
    mesh.frustumCulled = false // positions are computed in the shader
    mesh.receiveShadow = true
    return { mesh, uniforms }
  }, [count])

  useFrame(() => {
    uniforms.uCenter.value.copy(runtime.player.pos)
    const pushers = uniforms.uPushers.value
    let n = 0
    const add = (v: THREE.Vector3) => { if (n < PUSHERS) pushers[n++].set(v.x, v.y - 0.9, v.z) } // body center → feet
    add(runtime.player.pos)
    for (const c of runtime.clones) if (c.visible) add(c.pos)
    for (const r of net.remotes.values()) {
      if (r.dead) continue
      add(r.pos)
      for (const c of r.clones) if (c.visible) add(c.pos)
    }
    while (n < PUSHERS) pushers[n++].set(1e5, 1e5, 1e5)
  })

  return <primitive object={mesh} />
}
