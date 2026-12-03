import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PLAYER, PVP, VESPER } from './config'
import { enemies, enemyClones, sendCloneHit, sendHit } from '../net/net'
import { gameDt, runtime } from './runtime'
import { damageEnemy } from './combat'
import { emit, FX_COLORS } from './fx'
import { hdr, PALETTE } from '../world/glow'

// Vesper's wrist darts: a fixed pool, flown and hit-tested here, drawn as one InstancedMesh.

interface Dart { pos: THREE.Vector3; vel: THREE.Vector3; life: number; own: boolean }
const POOL = 24
const darts: Dart[] = Array.from({ length: POOL }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, own: true }))
let cursor = 0

/**
 * Launch a dart from `from` toward `to`; it expires on reaching `to` (so it stops at walls).
 * `own` = false for another player's dart: drawn only, the shooter decides what it hits.
 */
export function fireDart(from: THREE.Vector3, to: THREE.Vector3, own = true): void {
  const d = darts[cursor]
  d.own = own
  cursor = (cursor + 1) % POOL
  d.pos.copy(from)
  d.vel.subVectors(to, from)
  const dist = d.vel.length()
  d.vel.multiplyScalar(VESPER.dartSpeed / Math.max(dist, 1e-3))
  d.life = Math.min(VESPER.dartLife, dist / VESPER.dartSpeed)
}

export function resetDarts(): void { for (const d of darts) d.life = 0 }

const prev = new THREE.Vector3(), seg = new THREE.Vector3(), rel = new THREE.Vector3(), spark = new THREE.Vector3()
const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1)

export function Darts() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.CapsuleGeometry(0.035, 0.45, 2, 6).rotateX(Math.PI / 2), [])

  useFrame((_, realDt) => {
    const im = mesh.current
    if (!im) return
    const dt = gameDt(realDt)
    for (let i = 0; i < POOL; i++) {
      const d = darts[i]
      if (d.life > 0 && dt > 0) {
        prev.copy(d.pos)
        d.pos.addScaledVector(d.vel, dt)
        d.life -= dt
        // Swept hit test: closest point on this frame's segment to each drone.
        seg.subVectors(d.pos, prev)
        const len2 = Math.max(seg.lengthSq(), 1e-6)
        if (d.own) for (const r of enemies()) {
          rel.subVectors(r.pos, prev)
          const u = THREE.MathUtils.clamp(rel.dot(seg) / len2, 0, 1)
          rel.addScaledVector(seg, -u) // closest point → player center
          if (Math.hypot(rel.x, rel.z) > PLAYER.capsuleRadius + 0.15 || Math.abs(rel.y) > PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius) continue
          const n = Math.hypot(d.vel.x, d.vel.z) || 1
          sendHit(r, PVP.dartDamage, d.vel.x / n, d.vel.z / n, VESPER.dart.knock)
          runtime.hitStop = Math.max(runtime.hitStop, VESPER.dart.hitStop)
          d.life = 0
          break
        }
        if (d.own && d.life > 0) for (const { r, i, pos } of enemyClones()) {
          rel.subVectors(pos, prev)
          const u = THREE.MathUtils.clamp(rel.dot(seg) / len2, 0, 1)
          rel.addScaledVector(seg, -u)
          if (Math.hypot(rel.x, rel.z) > PLAYER.capsuleRadius + 0.15 || Math.abs(rel.y) > PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius) continue
          sendCloneHit(r, i, pos)
          d.life = 0
          break
        }
        if (d.own && d.life > 0) for (const e of runtime.enemies) {
          if (!e.alive) continue
          rel.subVectors(e.pos, prev)
          const u = THREE.MathUtils.clamp(rel.dot(seg) / len2, 0, 1)
          if (rel.addScaledVector(seg, -u).length() > VESPER.dartRadius + (e.radius ?? 0)) continue
          const n = Math.hypot(d.vel.x, d.vel.z) || 1
          damageEnemy(e, VESPER.dart, d.vel.x / n, d.vel.z / n)
          runtime.hitStop = Math.max(runtime.hitStop, VESPER.dart.hitStop)
          runtime.shake = Math.max(runtime.shake, VESPER.dart.shake)
          d.life = 0
          break
        }
        if (Math.random() < 0.6) emit(d.pos, spark.set(0, 0, 0), 0.18, FX_COLORS.dart, 0.05, 1)
      }
      if (d.life > 0) {
        q.setFromUnitVectors(Z, spark.copy(d.vel).normalize())
        m.compose(d.pos, q, s.set(1, 1, 1))
      } else m.compose(d.pos, q, s.set(0, 0, 0))
      im.setMatrixAt(i, m)
    }
    im.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[geo, undefined, POOL]} frustumCulled={false}>
      <meshBasicMaterial color={hdr(PALETTE.amber, 5)} toneMapped={false} />
    </instancedMesh>
  )
}
