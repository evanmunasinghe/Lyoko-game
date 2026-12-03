// Run: npx tsx src/world/terrain.check.ts
import RAPIER from '@dimforge/rapier3d-compat'
import { ARENA, MAP, SPAWN, TOWER } from '../game/config'
import { GROUND, heightAt } from './terrain'
import { heightfieldArgs } from './heightfield'

function assert(ok: unknown, msg = 'check failed'): asserts ok { if (!ok) throw new Error(msg) }

// Level clearings: spawn, tower, pond and every structure.
for (const [x, z] of [[SPAWN.x, SPAWN.z], [TOWER.position[0], TOWER.position[2]], [MAP.pond.x, MAP.pond.z], ...MAP.structures.map((c) => [c.x, c.z])]) {
  assert(heightAt(x, z) === 0, `not flat at ${x},${z}`)
}

// Walkable everywhere, flat at the wall, and actually hilly somewhere.
let maxSlope = 0, maxH = 0
const [cx, cz] = ARENA.center
for (let x = cx - 150; x <= cx + 150; x += 1) for (let z = cz - 150; z <= cz + 150; z += 1) {
  const r = Math.hypot(x - cx, z - cz)
  if (r > 150) continue
  const h = heightAt(x, z)
  if (r > 140) assert(h === 0, `wall base not flat at ${x},${z}`)
  maxH = Math.max(maxH, h)
  const s = Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5))
  maxSlope = Math.max(maxSlope, s)
}
const deg = (Math.atan(maxSlope) * 180) / Math.PI
console.log(`peak ${maxH.toFixed(1)} m, steepest ${deg.toFixed(1)}°`)
assert(deg < 40, 'too steep to walk')
assert(maxH > 15, 'no mountain')

// The collider matches the visuals: raycast down onto the heightfield.
await RAPIER.init()
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
const [n, m, heights, scale] = heightfieldArgs()
world.createCollider(RAPIER.ColliderDesc.heightfield(n, m, new Float32Array(heights), new RAPIER.Vector3(scale.x, scale.y, scale.z)).setTranslation(GROUND.cx, 0, GROUND.cz))
world.step()
for (const [x, z] of [[-30, 60], [88, -40], [-50, 55], [70, 30], [-90, -20], [20, 60], [100, -80]]) {
  const hit = world.castRay(new RAPIER.Ray({ x, y: 100, z }, { x: 0, y: -1, z: 0 }), 200, true)
  assert(hit, `no ground under ${x},${z}`)
  const y = 100 - hit.timeOfImpact
  assert(Math.abs(y - heightAt(x, z)) < 0.25, `collider ${y.toFixed(2)} vs terrain ${heightAt(x, z).toFixed(2)} at ${x},${z}`)
}
console.log('terrain: all checks pass')
