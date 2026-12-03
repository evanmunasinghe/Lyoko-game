import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MAGE, PLAYER, PVP, VESPER, type AttackDef } from './config'
import { enemies, enemyClones, sendCloneHit, sendHit } from '../net/net'
import { gameDt, runtime } from './runtime'
import { damageEnemy } from './combat'
import { emit, FX_COLORS } from './fx'
import { hdr, PALETTE } from '../world/glow'

// Projectiles: Vesper's wrist darts and Nethmi's arcane bolts. A fixed pool, flown and
// hit-tested here, drawn as one InstancedMesh (per-instance color and size by kind).

export type ShotKind = 'dart' | 'bolt'
const KINDS: Record<ShotKind, { speed: number; life: number; atk: AttackDef; pvp: number; color: THREE.Color; size: number; fx: THREE.Color }> = {
  dart: { speed: VESPER.dartSpeed, life: VESPER.dartLife, atk: VESPER.dart, pvp: PVP.dartDamage, color: hdr(PALETTE.amber, 5), size: 1, fx: FX_COLORS.dart },
  bolt: { speed: MAGE.boltSpeed, life: MAGE.boltLife, atk: MAGE.bolt, pvp: PVP.boltDamage, color: hdr('#c77dff', 6), size: 2.2, fx: hdr('#d89bff', 4) },
}

interface Dart { pos: THREE.Vector3; vel: THREE.Vector3; life: number; own: boolean; kind: ShotKind }
const POOL = 32
const darts: Dart[] = Array.from({ length: POOL }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, own: true, kind: 'dart' as ShotKind }))
let cursor = 0

/**
 * Launch a dart from `from` toward `to`; it expires on reaching `to` (so it stops at walls).
 * `own` = false for another player's dart: drawn only, the shooter decides what it hits.
 */
export function fireDart(from: THREE.Vector3, to: THREE.Vector3, own = true, kind: ShotKind = 'dart'): void {
  const d = darts[cursor]
  const k = KINDS[kind] ?? KINDS.dart
  d.own = own
  d.kind = kind in KINDS ? kind : 'dart'
  cursor = (cursor + 1) % POOL
  d.pos.copy(from)
  d.vel.subVectors(to, from)
  const dist = d.vel.length()
  d.vel.multiplyScalar(k.speed / Math.max(dist, 1e-3))
  d.life = Math.min(k.life, dist / k.speed)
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
      const k = KINDS[d.kind]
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
          sendHit(r, k.pvp, d.vel.x / n, d.vel.z / n, k.atk.knock)
          runtime.hitStop = Math.max(runtime.hitStop, k.atk.hitStop)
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
          if (!e.alive || e.charm > 0) continue
          rel.subVectors(e.pos, prev)
          const u = THREE.MathUtils.clamp(rel.dot(seg) / len2, 0, 1)
          if (rel.addScaledVector(seg, -u).length() > VESPER.dartRadius + (e.radius ?? 0)) continue
          const n = Math.hypot(d.vel.x, d.vel.z) || 1
          damageEnemy(e, k.atk, d.vel.x / n, d.vel.z / n)
          runtime.hitStop = Math.max(runtime.hitStop, k.atk.hitStop)
          runtime.shake = Math.max(runtime.shake, k.atk.shake)
          d.life = 0
          break
        }
        if (Math.random() < 0.6) emit(d.pos, spark.set(0, 0, 0), 0.18 * k.size, k.fx, 0.05 * k.size, 1)
      }
      if (d.life > 0) {
        q.setFromUnitVectors(Z, spark.copy(d.vel).normalize())
        m.compose(d.pos, q, s.set(k.size, k.size, k.size))
      } else m.compose(d.pos, q, s.set(0, 0, 0))
      im.setMatrixAt(i, m)
      im.setColorAt(i, k.color)
    }
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[geo, undefined, POOL]} frustumCulled={false}>
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}
