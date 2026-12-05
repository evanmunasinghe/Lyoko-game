import * as THREE from 'three'
import { hdr, PALETTE } from '../world/glow'

// Fixed pool of particles, reused round-robin. No allocation during play.

export interface Particle {
  pos: THREE.Vector3
  vel: THREE.Vector3
  life: number
  maxLife: number
  size: number
  drag: number
  color: THREE.Color
}

export const MAX_PARTICLES = 400

export const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  life: 0,
  maxLife: 1,
  size: 0.1,
  drag: 2,
  color: new THREE.Color(),
}))

let cursor = 0

export const FX_COLORS = {
  energy: hdr(PALETTE.cyan, 3),
  spark: hdr('#ffb070', 4),
  virus: hdr('#ff3a3a', 3),
  dart: hdr(PALETTE.amber, 4),
  charm: hdr('#ff6fd8', 4),
  sand: hdr('#d9b77a', 2),
  water: new THREE.Color('#9fc4d6'),
} as const

export function emit(pos: THREE.Vector3, vel: THREE.Vector3, life: number, color: THREE.Color, size: number, drag = 2): void {
  const p = particles[cursor]
  cursor = (cursor + 1) % MAX_PARTICLES
  p.pos.copy(pos)
  p.vel.copy(vel)
  p.life = p.maxLife = life
  p.size = size
  p.drag = drag
  p.color.copy(color)
}

const v = new THREE.Vector3()
/** Spherical burst of particles. */
export function burst(pos: THREE.Vector3, color: THREE.Color, count: number, speed: number, size = 0.12): void {
  for (let i = 0; i < count; i++) {
    v.randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.6))
    emit(pos, v, 0.4 + Math.random() * 0.4, color, size, 3)
  }
}
