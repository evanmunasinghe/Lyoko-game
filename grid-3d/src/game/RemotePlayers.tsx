import { useMemo, useRef, type ComponentType } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { KaitoModel } from '../characters/KaitoModel'
import { VesperModel } from '../characters/VesperModel'
import type { CharacterModelProps } from '../characters/types'
import { useGameStore, type RosterEntry } from '../store/gameStore'
import { net, remote, sampleRemote } from '../net/net'
import type { CloneOut } from '../net/interp'
import { burst, FX_COLORS } from './fx'
import * as sfx from '../audio/sfx'
import { useCastShadow } from '../world/shadows'
import { PLAYER, type CharacterId } from './config'

const MODELS: Record<CharacterId, ComponentType<CharacterModelProps>> = { kaito: KaitoModel, vesper: VesperModel }
const FOOT = -(PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius)

/** One of a remote Kaito's Triplicate clones: hologram look, pops in and out with a burst. */
function RemoteClone({ clone }: { clone: CloneOut }) {
  const group = useRef<THREE.Group>(null)
  const model = useRef<THREE.Group>(null)
  const was = useRef(false)
  useFrame(() => {
    const g = group.current
    if (!g) return
    if (clone.visible !== was.current) { burst(clone.pos, FX_COLORS.energy, 30, 5); was.current = clone.visible }
    g.visible = clone.visible
    g.position.copy(clone.pos)
    if (model.current) model.current.rotation.y = clone.facing
  })
  return (
    <group ref={group} visible={false}>
      <group ref={model} position-y={FOOT}><KaitoModel anim={clone.anim} variant="clone" /></group>
    </group>
  )
}

function RemoteAvatar({ player }: { player: RosterEntry }) {
  const r = remote(player.id)
  const anim = useMemo(() => ({ current: r.anim }), [r])
  const group = useRef<THREE.Group>(null)
  const model = useRef<THREE.Group>(null)
  useCastShadow(model)
  const hp = useRef<HTMLDivElement>(null)
  const Model = MODELS[player.character]
  const lastSwing = useRef({ attack: -1, combo: -1 })

  useFrame(() => {
    sampleRemote(r, performance.now())
    const g = group.current
    if (!g) return
    g.visible = !r.dead
    g.position.copy(r.pos)
    if (model.current) model.current.rotation.y = r.facing
    if (hp.current) hp.current.style.width = `${Math.max(0, r.hp)}%`
    // Their swing starts (a new move begins): play it where they are.
    const ls = lastSwing.current, an = r.anim
    if (an.attack >= 0 && (ls.attack < 0 || an.combo !== ls.combo || an.attack < ls.attack) && !r.dead) sfx.swing(an.combo, r.pos)
    ls.attack = an.attack
    ls.combo = an.combo
  })

  return (
    <>
      {player.character === 'kaito' && r.clones.map((c, i) => <RemoteClone key={i} clone={c} />)}
      <group ref={group}>
        <group ref={model} position-y={FOOT}>
          <Model anim={anim} />
        </group>
        <Html position-y={1.4} center className="nametag" zIndexRange={[10, 0]}>
          <span>{player.name}</span>
          <div className="nametag__hp"><div ref={hp} /></div>
        </Html>
      </group>
    </>
  )
}

/** Everyone else in the online room. */
export function RemotePlayers() {
  const roster = useGameStore((s) => s.roster)
  return <>{roster.filter((p) => p.id !== net.id).map((p) => <RemoteAvatar key={`${p.id}${p.character}`} player={p} />)}</>
}
