import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RELICS } from './config'
import { runtime } from './runtime'
import { burst } from './fx'
import { hdr } from '../world/glow'
import { net, send } from '../net/net'
import { useGameStore } from '../store/gameStore'

// Online power-up relics: a spinning crystal + a sky beam at each slot while it's ready.
// Touching one asks the relay to take it; the relay's answer ('relic' in net.ts) applies the buff.

const BEAM_H = 40

export function Relics() {
  const slots = useMemo(() => RELICS.spots.map(([x, z]) => {
    const crystalMat = new THREE.MeshBasicMaterial({ toneMapped: false })
    const beamMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    const group = new THREE.Group()
    group.position.set(x, 0, z)
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), crystalMat)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, BEAM_H, 12, 1, true).translate(0, BEAM_H / 2, 0), beamMat)
    group.add(crystal, beam)
    return { group, crystal, crystalMat, beamMat, ready: false, kind: '', lockUntil: 0, pos: new THREE.Vector3(x, 1.2, z) }
  }), [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime, now = Date.now(), p = runtime.player.pos
    const playing = useGameStore.getState().phase === 'playing'
    slots.forEach((s, i) => {
      const r = net.relics[i]
      const ready = !!r && now >= r.readyAt
      if (r && r.kind !== s.kind) {
        s.kind = r.kind
        const c = RELICS.kinds[r.kind].color
        s.crystalMat.color.copy(hdr(c, 4))
        s.beamMat.color.copy(hdr(c, 1.5))
      }
      if (s.ready && !ready) burst(s.pos, s.crystalMat.color, 40, 6) // someone took it
      s.ready = ready
      s.group.visible = ready
      if (!ready) return
      s.crystal.position.y = 1.2 + Math.sin(t * 2 + i) * 0.2
      s.crystal.rotation.y = t * 1.5
      if (playing && performance.now() > s.lockUntil && Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < RELICS.pickupRadius && p.y < 4) {
        s.lockUntil = performance.now() + 1000
        send({ t: 'take', slot: i })
      }
    })
  })

  return <>{slots.map((s, i) => <primitive key={i} object={s.group} />)}</>
}
