import { useMemo } from 'react'
import * as THREE from 'three'
import { heightAt } from './terrain'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { scatter } from './Forest'
import { seeded } from './random'

// Small static details on the forest floor: mushroom clusters, pebbles and fallen leaves.
// Placement uses the forest's seeded scatter, so every player sees the same floor.

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler()

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, fill: (i: number, m: THREE.Matrix4, c: THREE.Color) => void, shadows = false) {
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  const c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    fill(i, _m, c)
    mesh.setMatrixAt(i, _m)
    mesh.setColorAt(i, c)
  }
  mesh.computeBoundingSphere()
  mesh.castShadow = shadows
  mesh.receiveShadow = true
  return mesh
}

/** A mushroom: stem + domed cap, as one geometry (cap uses the instance color, stem stays pale via vertex colors). */
function mushroomGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.018, 0.026, 0.12, 7).translate(0, 0.06, 0)
  const cap = new THREE.SphereGeometry(0.06, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(0, 0.11, 0)
  const tint = (g: THREE.BufferGeometry, v: number) => {
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count * 3).fill(v), 3))
    return g
  }
  // Stem is white × instance color (light), cap darker so the instance color reads strongly.
  return mergeGeometries([tint(stem.toNonIndexed(), 1), tint(cap.toNonIndexed(), 0.75)])
}

/** A lumpy rock: icosahedron with its vertices pushed in and out by a seeded amount. */
function pebbleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const pos = g.getAttribute('position')
  const rand = seeded(77)
  const seen = new Map<string, number>() // keep shared vertices together so the surface stays closed
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`
    if (!seen.has(key)) seen.set(key, 0.75 + rand() * 0.45)
    const k = seen.get(key)!
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.6, pos.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

/** One fallen leaf, drawn on a canvas (pointed oval with a midrib), white so instance colors tint it. */
function leafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!
  ctx.translate(32, 32)
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.moveTo(0, -28)
  ctx.quadraticCurveTo(22, -6, 0, 28)
  ctx.quadraticCurveTo(-22, -6, 0, -28)
  ctx.fill()
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, -26)
  ctx.lineTo(0, 30)
  ctx.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const LEAF_COLORS = ['#6b3f1d', '#8a5a24', '#5a3a1e', '#7a6a2a', '#4d2a14', '#94612a']
const CAP_COLORS = ['#b07a4a', '#c9a27a', '#8e3b2c', '#d8c3a0', '#9c6b3c']

export function GroundCover() {
  const meshes = useMemo(() => {
    const rand = seeded(303)

    // Mushrooms: clusters of 3-6 near trees and stumps.
    const clusters = scatter(41, 90, [1, 1], 6)
    const shrooms: { x: number; z: number; s: number; r: number; c: string }[] = []
    for (const cl of clusters) {
      const n = 3 + Math.floor(rand() * 4)
      const color = CAP_COLORS[Math.floor(rand() * CAP_COLORS.length)]
      for (let i = 0; i < n; i++) {
        shrooms.push({ x: cl.x + (rand() - 0.5) * 0.6, z: cl.z + (rand() - 0.5) * 0.6, s: 0.6 + rand() * 1.1, r: rand() * 6.28, c: color })
      }
    }
    const shroomMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })
    const mushrooms = instanced(mushroomGeometry(), shroomMat, shrooms.length, (i, m, c) => {
      const s = shrooms[i]
      _e.set((rand() - 0.5) * 0.25, s.r, (rand() - 0.5) * 0.25)
      m.compose(_p.set(s.x, heightAt(s.x, s.z), s.z), _q.setFromEuler(_e), _s.setScalar(s.s))
      c.set(s.c)
    })

    // Pebbles.
    const pebbleSpots = scatter(42, 380, [0.06, 0.22], 4)
    const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.9 })
    const pebbles = instanced(pebbleGeometry(), pebbleMat, pebbleSpots.length, (i, m, c) => {
      const p = pebbleSpots[i]
      _e.set(rand() * 0.4, p.rot, rand() * 0.4)
      m.compose(_p.set(p.x, p.y + 0.3 + p.scale * 0.15, p.z), _q.setFromEuler(_e), _s.set(p.scale * (0.8 + rand() * 0.5), p.scale, p.scale))
      c.setHSL(0.08 + rand() * 0.05, 0.05 + rand() * 0.08, 0.22 + rand() * 0.2)
    }, true)

    // Fallen leaves, lying flat.
    const leafSpots = scatter(43, 1100, [0.12, 0.2], 3)
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 })
    const leaves = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), leafMat, leafSpots.length, (i, m, c) => {
      const l = leafSpots[i]
      _e.set((rand() - 0.5) * 0.3, l.rot, (rand() - 0.5) * 0.3)
      m.compose(_p.set(l.x, l.y + 0.3 + 0.012 + rand() * 0.01, l.z), _q.setFromEuler(_e), _s.set(l.scale * 0.6, 1, l.scale))
      c.set(LEAF_COLORS[Math.floor(rand() * LEAF_COLORS.length)])
    })

    return [mushrooms, pebbles, leaves]
  }, [])

  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}
