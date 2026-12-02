import { useMemo, useRef, type ComponentType } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { KaitoModel } from '../characters/KaitoModel'
import { VesperModel } from '../characters/VesperModel'
import type { CharacterModelProps } from '../characters/types'
import { useGameStore, type RosterEntry } from '../store/gameStore'
import { net, remote } from '../net/net'
import { PLAYER, type CharacterId } from './config'

const MODELS: Record<CharacterId, ComponentType<CharacterModelProps>> = { kaito: KaitoModel, vesper: VesperModel }
const FOOT = -(PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius)

function RemoteAvatar({ player }: { player: RosterEntry }) {
  const r = remote(player.id)
  const anim = useMemo(() => ({ current: r.anim }), [r])
  const group = useRef<THREE.Group>(null)
  const model = useRef<THREE.Group>(null)
  const hp = useRef<HTMLDivElement>(null)
  const Model = MODELS[player.character]

  useFrame((_, dt) => {
    // Smooth between 20Hz packets.
    r.pos.x = THREE.MathUtils.damp(r.pos.x, r.target.x, 15, dt)
    r.pos.y = THREE.MathUtils.damp(r.pos.y, r.target.y, 15, dt)
    r.pos.z = THREE.MathUtils.damp(r.pos.z, r.target.z, 15, dt)
    const g = group.current
    if (!g) return
    g.visible = !r.dead
    g.position.copy(r.pos)
    if (model.current) model.current.rotation.y = r.facing
    if (hp.current) hp.current.style.width = `${Math.max(0, r.hp)}%`
  })

  return (
    <group ref={group}>
      <group ref={model} position-y={FOOT}>
        <Model anim={anim} />
      </group>
      <Html position-y={1.4} center className="nametag" zIndexRange={[10, 0]}>
        <span>{player.name}</span>
        <div className="nametag__hp"><div ref={hp} /></div>
      </Html>
    </group>
  )
}

/** Everyone else in the online room. */
export function RemotePlayers() {
  const roster = useGameStore((s) => s.roster)
  return <>{roster.filter((p) => p.id !== net.id).map((p) => <RemoteAvatar key={`${p.id}${p.character}`} player={p} />)}</>
}
