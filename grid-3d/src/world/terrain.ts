import * as THREE from 'three'
import { ARENA, MAP, PVP, RELICS, SPAWN, TOWER, WORLD_SIZE, ZONE } from '../game/config'

// The land's shape: rolling hills, two climbable mountains, and level clearings around every set piece.
// Pure and deterministic, so every client (and the collider) agrees without any network traffic.

const [CX, CZ] = ARENA.center
const [TX, , TZ] = TOWER.position

/** Ground stays at y = 0 inside these circles, then may rise at most RISE m per metre away from them. */
const FLAT: { x: number; z: number; r: number }[] = [
  { x: SPAWN.x, z: SPAWN.z, r: 14 },
  { x: 2, z: -6, r: 18 }, // the floating data blocks near spawn
  { x: TX, z: TZ, r: 22 },
  { x: MAP.pond.x, z: MAP.pond.z, r: MAP.pond.r + 3 },
  { x: MAP.grove.x, z: MAP.grove.z, r: MAP.grove.r + 2 },
  ...MAP.structures,
  ...RELICS.spots.map(([x, z]) => ({ x, z, r: 4 })), // online relics and cursed zones sit on level ground
  ...ZONE.spots.map(([x, z]) => ({ x, z, r: ZONE.radius + 1 })),
  ...PVP.spawns.map((s) => ({ x: s.x, z: s.z, r: 4 })), // online respawn points
]
const RISE = 0.45 // ~24°: hills never cliff up out of a clearing
const PATH_HALF = 7 // the walk from spawn to the tower stays level
const WALL_FLAT = 140 // the wall's base stays sealed

const MOUNTAINS = [
  { x: -30, z: 60, h: 24, s: 24 },
  { x: 88, z: -40, h: 18, s: 20 },
]

/** The highest the ground may be here: 0 in clearings, rising gently away from them. */
function ceiling(x: number, z: number): number {
  let d = WALL_FLAT - Math.hypot(x - CX, z - CZ)
  for (const c of FLAT) d = Math.min(d, Math.hypot(x - c.x, z - c.z) - c.r)
  const pz = Math.min(SPAWN.z, Math.max(TZ, z)) // nearest point on the spawn → tower path
  d = Math.min(d, Math.hypot(x - SPAWN.x, z - pz) - PATH_HALF)
  return Math.max(0, d) * RISE
}

/** Ground height in metres at world (x, z). */
export function heightAt(x: number, z: number): number {
  let h = 2.6
    + 1.6 * Math.sin(x * 0.031 + 1.3) * Math.cos(z * 0.027 - 0.4)
    + 1.1 * Math.sin((x + z) * 0.053 + 2.1)
    + 0.5 * Math.sin(x * 0.11 - z * 0.09 + 0.7)
  h = Math.max(0, h)
  for (const m of MOUNTAINS) h += m.h * Math.exp(-((x - m.x) ** 2 + (z - m.z) ** 2) / (2 * m.s * m.s))
  return Math.min(h, ceiling(x, z))
}

/** The ground square the terrain mesh, collider and height texture cover. */
export const GROUND = { cx: CX, cz: CZ, size: WORLD_SIZE * 2, n: 256 }

/** heightAt baked into a float texture over the ground square (for shaders, e.g. grass). */
export function heightTexture(res = 256): THREE.DataTexture {
  const data = new Uint16Array(res * res) // half floats: linearly filterable everywhere on WebGL2
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    data[j * res + i] = THREE.DataUtils.toHalfFloat(heightAt(CX - WORLD_SIZE + (i / (res - 1)) * GROUND.size, CZ - WORLD_SIZE + (j / (res - 1)) * GROUND.size))
  }
  const t = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.HalfFloatType)
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}
