import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ZONE } from '../game/config'
import { gameDt, runtime } from '../game/runtime'
import { net, send } from '../net/net'
import { useGameStore, type MatchState } from '../store/gameStore'
import * as sfx from '../audio/sfx'

// Online: a cursed capture zone that jumps to another clearing every ZONE.moveEvery seconds.
// Where it is comes from the match id + elapsed time, so every client agrees without extra messages.
// Alone inside → +1 point every ZONE.scoreEvery seconds (same 'score' message as the tower).

export type ZoneStatus = 'free' | 'mine' | 'theirs' | 'contested'

/** Current spot and ms until it moves. */
export function zoneAt(match: MatchState, now: number): { x: number; z: number; movesIn: number } {
  const period = ZONE.moveEvery * 1000
  const elapsed = Math.max(0, now - match.startAt)
  const [x, z] = ZONE.spots[(match.id * 3 + Math.floor(elapsed / period)) % ZONE.spots.length]
  return { x, z, movesIn: period - (elapsed % period) }
}

/** Read by the HUD chip. */
export const zoneState = { status: 'free' as ZoneStatus, progress: 0, x: 0, z: 0, movesIn: 0 }

const COLORS: Record<ZoneStatus, THREE.Color> = {
  free: new THREE.Color('#c0145a'),
  mine: new THREE.Color('#3cffb1'),
  theirs: new THREE.Color('#ff7a20'),
  contested: new THREE.Color('#ff2030'),
}
const BEAM_H = 60

export function CursedZone() {
  const z = useMemo(() => {
    const ringMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, side: THREE.DoubleSide, depthWrite: false })
    const fillMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending })
    const beamMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
    const group = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.RingGeometry(ZONE.radius - 0.35, ZONE.radius, 96).rotateX(-Math.PI / 2), ringMat)
    const fill = new THREE.Mesh(new THREE.CircleGeometry(ZONE.radius, 64).rotateX(-Math.PI / 2), fillMat)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(ZONE.radius * 0.95, ZONE.radius, BEAM_H, 48, 1, true).translate(0, BEAM_H / 2, 0), beamMat)
    ring.position.y = 0.08
    fill.position.y = 0.07
    group.add(ring, fill, beam)
    return { group, ringMat, fillMat, beamMat, color: new THREE.Color(), hold: 0, fade: 0, lastKey: '' }
  }, [])

  useFrame(({ clock }, realDt) => {
    const store = useGameStore.getState()
    const match = store.match
    z.group.visible = !!match && !match.over
    if (!match || match.over) return
    const dt = gameDt(realDt), t = clock.elapsedTime
    const spot = zoneAt(match, Date.now())
    const key = `${spot.x},${spot.z}`
    if (key !== z.lastKey) { z.lastKey = key; z.fade = 0; z.hold = 0 }
    z.group.position.set(spot.x, 0, spot.z)
    z.fade = Math.min(1, z.fade + realDt / 1.5)

    const inZone = (q: THREE.Vector3) => Math.hypot(q.x - spot.x, q.z - spot.z) < ZONE.radius && q.y < 4
    const mine = store.phase === 'playing' && inZone(runtime.player.pos)
    let others = 0
    for (const r of net.remotes.values()) if (!r.dead && inZone(r.pos)) others++
    z.hold = mine && !others ? z.hold + dt : 0
    if (z.hold >= ZONE.scoreEvery) {
      z.hold -= ZONE.scoreEvery
      send({ t: 'score' })
      sfx.score()
    }
    const status: ZoneStatus = mine ? (others ? 'contested' : 'mine') : others ? 'theirs' : 'free'
    Object.assign(zoneState, { status, progress: z.hold / ZONE.scoreEvery, x: spot.x, z: spot.z, movesIn: spot.movesIn })

    // Visuals: color by who holds it, a heartbeat pulse, flashing in the last 10s before it moves.
    z.color.lerp(COLORS[status], 1 - Math.exp(-6 * realDt))
    const warn = spot.movesIn < 10000 ? 0.5 + 0.5 * Math.sign(Math.sin(t * 8)) : 1
    const pulse = 0.75 + 0.25 * Math.sin(t * 3)
    z.ringMat.color.copy(z.color).multiplyScalar(3 * pulse)
    z.ringMat.opacity = z.fade * warn
    z.fillMat.color.copy(z.color)
    z.fillMat.opacity = 0.1 * z.fade * pulse
    z.beamMat.color.copy(z.color)
    z.beamMat.opacity = 0.1 * z.fade * warn
  })

  return <primitive object={z.group} />
}
