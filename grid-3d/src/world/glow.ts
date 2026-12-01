import * as THREE from 'three'

/**
 * Bloom only catches pixels brighter than 1.0. Multiplying a color past 1
 * (with toneMapped={false} on the material) marks it as "emits light".
 * Everything else stays matte, so glow is a deliberate design choice per part.
 */
export const hdr = (hex: string, intensity: number): THREE.Color => new THREE.Color(hex).multiplyScalar(intensity)

export const PALETTE = {
  cyan: '#4ff3ff',
  ice: '#bff8ff',
  blue: '#2f7dff',
  teal: '#29ffc6',
  amber: '#ffaa3c',
  deep: '#020814',
  horizon: '#0a2a55',
} as const

/** Soft radial dot, used for particle sprites and blob shadows. */
export function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, inner)
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
