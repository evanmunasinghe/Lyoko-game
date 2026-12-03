import { useMemo, useRef, type ComponentType } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { KaitoModel } from '../characters/KaitoModel'
import { VesperModel } from '../characters/VesperModel'
import { BruteModel } from '../characters/BruteModel'
import { NethmiModel } from '../characters/NethmiModel'
import type { CharacterModelProps } from '../characters/types'
import { useGameStore, type RosterEntry } from '../store/gameStore'
import { net, remote, sampleRemote } from '../net/net'
import type { CloneOut } from '../net/interp'
import { burst, FX_COLORS } from './fx'
import * as sfx from '../audio/sfx'
import { useCastShadow } from '../world/shadows'
import { radialTexture } from '../world/glow'
import { BOUNTY, PLAYER, TEAMS, type CharacterId } from './config'

const MODELS: Record<CharacterId, ComponentType<CharacterModelProps>> = { kaito: KaitoModel, vesper: VesperModel, brute: BruteModel, mage: NethmiModel }
const FOOT = -(PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius)
const PILLAR_H = 70
// Hunted players: a red pillar of light above them, seen across the forest.
const pillarGeo = new THREE.CylinderGeometry(0.25, 0.6, PILLAR_H, 12, 1, true).translate(0, PILLAR_H / 2 + 1.5, 0)
const pillarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1020').multiplyScalar(3), toneMapped: false, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })

// Bloodrage relic: a red glow sprite around them (a sprite, not a light: lights cost every pixel).
const rageMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,40,40,0.9)', 'rgba(255,0,0,0)'), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })

// Teams mode: a colored ring at their feet.
const teamRingGeo = new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2)
const teamRingMats = TEAMS.colors.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.5), toneMapped: false, transparent: true, opacity: 0.8, depthWrite: false }))

/** Ghost relic: fade every material of the model (they're per-instance, so only this avatar changes). */
function setGhost(root: THREE.Object3D, ghost: boolean): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    for (const m of [o.material].flat() as THREE.Material[]) {
      m.userData.base ??= { transparent: m.transparent, opacity: m.opacity }
      m.transparent = ghost || m.userData.base.transparent
      m.opacity = ghost ? 0.07 : m.userData.base.opacity
      m.needsUpdate = true
    }
  })
}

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
  const tag = useRef<HTMLDivElement>(null)
  const rage = useRef<THREE.Sprite>(null)
  const ghosted = useRef(false)
  const hunted = player.streak >= BOUNTY.streak
  const team = useGameStore((s) => (s.match?.mode === 'teams' ? player.team : -1))

  useFrame(() => {
    sampleRemote(r, performance.now())
    const g = group.current
    if (!g) return
    g.visible = !r.dead
    g.position.copy(r.pos)
    if (model.current) model.current.rotation.y = r.facing
    if (hp.current) hp.current.style.width = `${Math.max(0, r.hp)}%`
    const ghost = r.buff === 'ghost'
    if (ghost !== ghosted.current && model.current) { setGhost(model.current, ghost); ghosted.current = ghost }
    const fogged = useGameStore.getState().event?.kind === 'fog'
    if (tag.current) tag.current.style.visibility = ghost || fogged ? 'hidden' : 'visible'
    if (rage.current) {
      rage.current.visible = r.buff === 'rage'
      rage.current.scale.setScalar(2.6 + Math.sin(performance.now() / 90) * 0.3)
    }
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
        <sprite ref={rage} material={rageMat} visible={false} />
        {hunted && <mesh geometry={pillarGeo} material={pillarMat} />}
        {team >= 0 && <mesh geometry={teamRingGeo} material={teamRingMats[team]} position-y={FOOT + 0.05} />}
        <Html position-y={1.4} center className={`nametag ${team >= 0 ? `nametag--team${team}` : ''}`} zIndexRange={[10, 0]} ref={tag}>
          {hunted && <b className="nametag__hunted">☠ HUNTED · +{BOUNTY.points}</b>}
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
