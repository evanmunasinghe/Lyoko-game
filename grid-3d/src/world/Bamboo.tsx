import { useMemo } from 'react'
import { CylinderCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { MAP } from '../game/config'
import { useGameStore } from '../store/gameStore'
import { scatter } from './Forest'
import { heightAt } from './terrain'
import { seeded } from './random'
import { addWind } from './wind'

// Bamboo: a dense grove plus scattered clumps. Culms are instanced cylinders with node rings drawn
// in the shader; leaves are instanced crossed quads with a canvas texture. Both sway with the shared wind.

const NODE_SPACING = 0.45 // metres between culm nodes
const WIND_BEND = 0.0035 // sway grows with height²: ~0.35 m at the top of a 10 m culm

interface Clump { x: number; z: number }

/** Grove clumps (kept apart) + scattered clumps elsewhere, all seeded. */
function clumps(): Clump[] {
  const rand = seeded(606)
  const grove: Clump[] = []
  for (let tries = 0; grove.length < 16 && tries < 500; tries++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * MAP.grove.r
    const c = { x: MAP.grove.x + Math.cos(a) * d, z: MAP.grove.z + Math.sin(a) * d }
    if (grove.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 3.2)) grove.push(c)
  }
  return [...grove, ...scatter(607, 10, [1, 1], 25)]
}

/** Narrow drooping bamboo leaves fanning from the top center, on transparent. */
function leafTexture(): THREE.CanvasTexture {
  const s = 256, c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  const rand = seeded(61)
  for (let i = 0; i < 9; i++) {
    const ang = -0.9 + (i / 8) * 1.8 + (rand() - 0.5) * 0.2
    const len = 150 + rand() * 80, w = 11 + rand() * 6
    ctx.save()
    ctx.translate(s / 2, 20)
    ctx.rotate(ang)
    const g = 120 + Math.floor(rand() * 50)
    ctx.fillStyle = `rgb(${45 + Math.floor(rand() * 25)}, ${g - 30}, ${30 + Math.floor(rand() * 15)})`
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(w, len * 0.35, 0, len)
    ctx.quadraticCurveTo(-w, len * 0.35, 0, 0)
    ctx.fill()
    ctx.restore()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Two quads crossed at 90°, pivot at the top edge (leaves hang from the culm). */
function crossedQuads(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1.3, 1.3).translate(0, -0.65, 0)
  const b = a.clone().rotateY(Math.PI / 2)
  const g = new THREE.BufferGeometry()
  const merge = (geos: THREE.BufferGeometry[]) => {
    const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = []
    let off = 0
    for (const geo of geos) {
      pos.push(...geo.getAttribute('position').array)
      uv.push(...geo.getAttribute('uv').array)
      nor.push(...geo.getAttribute('normal').array)
      idx.push(...Array.from(geo.getIndex()!.array, (i) => i + off))
      off += geo.getAttribute('position').count
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setIndex(idx)
  }
  merge([a, b])
  return g
}

export function Bamboo() {
  const quality = useGameStore((s) => s.quality)
  const list = useMemo(clumps, [])

  const { culms, leaves } = useMemo(() => {
    const rand = seeded(608)
    const culmMats: THREE.Matrix4[] = [], culmColors: THREE.Color[] = [], leafMats: THREE.Matrix4[] = []
    const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), tilt = new THREE.Quaternion()
    const leafEvery = quality === 'high' ? 1 : 2

    for (const c of list) {
      const n = 6 + Math.floor(rand() * 5)
      for (let i = 0; i < n; i++) {
        const bx = c.x + (rand() - 0.5) * 0.9, bz = c.z + (rand() - 0.5) * 0.9
        const h = 7 + rand() * 5, r = 0.045 + rand() * 0.035
        // Lean outward from the clump center, a few degrees.
        const out = new THREE.Vector3(bx - c.x, 0, bz - c.z).normalize()
        const lean = 0.04 + rand() * 0.1
        tilt.setFromAxisAngle(new THREE.Vector3(out.z, 0, -out.x).normalize(), -lean)
        culmMats.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, heightAt(bx, bz) - 0.1, bz), tilt, new THREE.Vector3(r, h, r)))
        culmColors.push(new THREE.Color().setHSL(0.2 + rand() * 0.06, 0.35 + rand() * 0.2, 0.28 + rand() * 0.12))

        // Leaf clusters along the upper half of the culm.
        const dir = up.clone().applyQuaternion(tilt)
        const clusters = 5 + Math.floor(rand() * 4)
        for (let k = 0; k < clusters; k += leafEvery) {
          const y = h * (0.55 + (k / clusters) * 0.45)
          const p = new THREE.Vector3(bx, heightAt(bx, bz) - 0.1, bz).addScaledVector(dir, y)
          // Splay outward and droop: rotate the hanging spray up toward horizontal, around a random heading.
          q.setFromEuler(new THREE.Euler(1.0 + rand() * 0.6, rand() * Math.PI * 2, 0, 'YXZ'))
          const s = 1.1 + rand() * 0.8
          leafMats.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(s, s, s)))
        }
      }
    }

    // Culms: unit cylinder (base at y = 0); node rings from world height in the fragment shader.
    const culmMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0 })
    addWind(culmMat, WIND_BEND)
    const windCompile = culmMat.onBeforeCompile
    culmMat.onBeforeCompile = (shader, renderer) => {
      windCompile(shader, renderer)
      shader.vertexShader = 'varying float vWorldY;\n' + shader.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', 'gl_Position = projectionMatrix * mvPosition;\n      vWorldY = wPos.y;')
      shader.fragmentShader = 'varying float vWorldY;\n' + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        float f = fract(vWorldY / ${NODE_SPACING.toFixed(2)});
        float ring = 1.0 - smoothstep(0.0, 0.035, min(f, 1.0 - f));        // dark node line
        float swell = smoothstep(0.12, 0.0, f) * 0.25;                       // pale band just above each node
        diffuseColor.rgb *= (1.0 - ring * 0.55) * (1.0 + swell);`)
    }
    culmMat.customProgramCacheKey = () => 'bamboo-culm'
    const culms = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1).translate(0, 0.5, 0), culmMat, culmMats.length)
    culmMats.forEach((mm, i) => { culms.setMatrixAt(i, mm); culms.setColorAt(i, culmColors[i]) })
    culms.computeBoundingSphere()
    culms.castShadow = culms.receiveShadow = true

    const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 })
    leafMat.alphaToCoverage = true // smooth cut-out edges with the composer's MSAA, as the firs do
    addWind(leafMat, WIND_BEND, 0.03)
    const leaves = new THREE.InstancedMesh(crossedQuads(), leafMat, leafMats.length)
    leafMats.forEach((mm, i) => leaves.setMatrixAt(i, mm))
    leaves.computeBoundingSphere()
    leaves.castShadow = true

    return { culms, leaves }
  }, [list, quality])

  return (
    <>
      <primitive object={culms} />
      <primitive object={leaves} />
      {/* One solid cylinder per clump: you walk around bamboo, not through it. */}
      <RigidBody type="fixed" colliders={false}>
        {list.map((c, i) => <CylinderCollider key={i} args={[3, 0.55]} position={[c.x, heightAt(c.x, c.z) + 3, c.z]} />)}
      </RigidBody>
    </>
  )
}
