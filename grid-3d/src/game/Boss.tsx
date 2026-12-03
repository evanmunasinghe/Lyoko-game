import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { BOSS, ENEMY } from './config'
import { runtime, screenAngle, type EnemyState } from './runtime'
import { burst, FX_COLORS } from './fx'
import { droneLook } from './Enemies'
import { net, send } from '../net/net'
import { useGameStore } from '../store/gameStore'
import { hdr } from '../world/glow'
import * as sfx from '../audio/sfx'

// "The Hungry One": the online event boss. A giant corrupted drone hovering by the tower.
// It stays put (same place for everyone) and sends out a shockwave every BOSS.every seconds,
// timed from the event start so all clients pulse together. Its hp lives on the relay:
// hits go through damageEnemy → 'bossHit' (combat.ts), and the relay pays the final blow.

const HOVER = 3.2

export function Boss() {
  const boss = useMemo<EnemyState>(() => ({
    id: 999, home: new THREE.Vector3(BOSS.pos[0], HOVER, BOSS.pos[1]), pos: new THREE.Vector3(BOSS.pos[0], HOVER, BOSS.pos[1]),
    knock: new THREE.Vector3(), hp: BOSS.hp, alive: false, respawnIn: 0, flash: 0, lastSwing: [-1, -1, -1], stun: 0,
    mode: 'move', modeT: 0, attackCD: 0, dashDir: new THREE.Vector3(), dashHit: false, charm: 0, radius: BOSS.radius, boss: true,
  }), [])
  const look = useMemo(droneLook, [])
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a1d22', metalness: 0.85, roughness: 0.3, emissive: new THREE.Color('#ff2a3a'), emissiveIntensity: 0.1 }), [])
  const waveMat = useMemo(() => new THREE.MeshBasicMaterial({ color: hdr('#ff4a2a', 3), toneMapped: false, transparent: true, depthWrite: false, side: THREE.DoubleSide }), [])
  const waveGeo = useMemo(() => new THREE.RingGeometry(0.92, 1, 64).rotateX(-Math.PI / 2), [])
  const group = useRef<THREE.Group>(null)
  const spikes = useRef<THREE.Group>(null)
  const wave = useRef<THREE.Mesh>(null)
  const st = useMemo(() => ({ phase: 0, waveT: 9, wasAlive: false }), [])

  useFrame(({ clock }, dt) => {
    const store = useGameStore.getState()
    const ev = store.event
    const now = Date.now()
    const alive = ev?.kind === 'boss' && net.bossHp > 0 && now < ev.endAt
    boss.alive = alive
    boss.hp = net.bossHp
    const listed = runtime.enemies.includes(boss)
    if (alive && !listed) runtime.enemies = [...runtime.enemies, boss]
    if (!alive && listed) runtime.enemies = runtime.enemies.filter((e) => e !== boss)
    if (alive !== st.wasAlive) burst(boss.pos, FX_COLORS.virus, alive ? 60 : 120, alive ? 6 : 14, 0.3)
    st.wasAlive = alive

    const g = group.current
    if (!g) return
    g.visible = alive
    st.waveT += dt
    if (wave.current) {
      const k = st.waveT / 0.6
      wave.current.visible = k < 1
      wave.current.scale.setScalar(1 + k * BOSS.waveRange)
      waveMat.opacity = 1 - k
    }
    if (!alive || !ev) return

    const t = clock.elapsedTime
    boss.pos.y = HOVER + Math.sin(t * 1.3) * 0.4
    g.position.copy(boss.pos)
    const p = runtime.player.pos
    g.rotation.y = Math.atan2(p.x - boss.pos.x, p.z - boss.pos.z) // the eye follows you

    // Shockwave cycle: wind up (glow + fast spikes), then pulse.
    const phase = ((now - ev.startAt) / 1000) % BOSS.every
    const charge = Math.max(0, (phase - (BOSS.every - BOSS.windup)) / BOSS.windup)
    if (spikes.current) spikes.current.rotation.set(t * (0.4 + charge * 8), t * 0.5, 0)
    boss.flash = Math.max(0, boss.flash - dt)
    bodyMat.emissiveIntensity = boss.flash > 0 ? 1.5 : 0.1 + charge * 1.2
    g.scale.setScalar(BOSS.scale * (1 + charge * 0.08))
    if (phase < st.phase) pulse()
    st.phase = phase

    function pulse() {
      st.waveT = 0
      sfx.quake(boss.pos)
      const dx = p.x - boss.pos.x, dz = p.z - boss.pos.z, d = Math.hypot(dx, dz)
      runtime.shake = Math.max(runtime.shake, d < BOSS.waveRange * 2 ? 0.6 : 0.2)
      const pl = runtime.player
      if (store.phase !== 'playing' || d > BOSS.waveRange || p.y > 4 || pl.invuln > 0) return
      if (pl.shield) { burst(pl.pos, FX_COLORS.dart, 12, 5); sfx.block(); return }
      const nx = d > 0.01 ? dx / d : 0, nz = d > 0.01 ? dz / d : 1
      pl.knock.set(nx * BOSS.waveKnock, 0, nz * BOSS.waveKnock)
      pl.invuln = ENEMY.hurtInvuln
      sfx.hurt()
      store.markHurt(screenAngle(Math.atan2(-nx, -nz)))
      store.damage(BOSS.waveDamage)
      if (useGameStore.getState().health === 0) {
        store.setKilledBy('the Hungry One')
        send({ t: 'died', by: 0 })
      }
    }
  })

  return (
    <>
      <group ref={group} visible={false}>
        <mesh geometry={look.body} material={bodyMat} />
        <mesh geometry={look.lens} material={look.glass} position={[0, 0, 0.4]} />
        <mesh geometry={look.iris} material={look.irisMat} position={[0, 0, 0.5]} />
        <group ref={spikes}>
          <mesh geometry={look.stalks} material={look.metal} />
          <mesh geometry={look.tips} material={look.glow} />
        </group>
        <mesh geometry={look.ring} material={look.glow} rotation-x={Math.PI / 2} />
        <sprite material={look.halo} scale={3} />
      </group>
      <mesh ref={wave} geometry={waveGeo} material={waveMat} position={[BOSS.pos[0], 0.15, BOSS.pos[1]]} visible={false} />
    </>
  )
}
