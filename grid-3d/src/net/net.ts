import * as THREE from 'three'
import { newAnimState, type AnimState } from '../characters/types'
import type { CharacterId } from '../game/config'
import { runtime } from '../game/runtime'
import { fireDart } from '../game/Darts'
import { burst, FX_COLORS } from '../game/fx'
import { useGameStore, type RosterEntry } from '../store/gameStore'

// Online PvP client. Same pattern as runtime.ts: plain mutable state read in
// frame loops; only the roster and kill feed go through the store for the HUD.

// Dev: local `npm run relay:dev`. Production: the deployed relay (override with VITE_SERVER_URL at build time).
const SERVER_URL: string = import.meta.env.VITE_SERVER_URL
  ?? (import.meta.env.DEV ? `ws://${location.hostname}:8787` : 'wss://grid-relay.esmunasinghe.workers.dev')

export interface Remote {
  id: number
  pos: THREE.Vector3 // rendered (smoothed)
  target: THREE.Vector3 // last received
  facing: number
  anim: AnimState
  hp: number
  dead: boolean // hidden until their next state packet (sent after they respawn)
  lastSwing: number[] // per attacker: last swing id that hit this player
}

export const net = {
  online: false,
  id: 0,
  ws: null as WebSocket | null,
  remotes: new Map<number, Remote>(),
}

export function send(m: object): void {
  if (net.ws?.readyState === WebSocket.OPEN) net.ws.send(JSON.stringify(m))
}

export function remote(id: number): Remote {
  let r = net.remotes.get(id)
  if (!r) {
    r = { id, pos: new THREE.Vector3(0, -100, 0), target: new THREE.Vector3(0, -100, 0), facing: 0, anim: newAnimState(), hp: 100, dead: false, lastSwing: [-1, -1, -1] }
    net.remotes.set(id, r)
  }
  return r
}

const nameOf = (id: number) => useGameStore.getState().roster.find((p) => p.id === id)?.name ?? '???'
const round = (n: number) => Math.round(n * 100) / 100

/** Resolves once the server accepts us; rejects with the server's reason (wrong password, full room). */
export function connect(name: string, character: CharacterId, password: string): Promise<void> {
  disconnect()
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(SERVER_URL)
    net.ws = ws
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, character, password }))
    ws.onclose = (e) => {
      if (net.ws !== ws) return
      const wasOnline = net.online
      disconnect()
      if (!wasOnline) reject(new Error(e.reason || 'Could not reach the server'))
      else useGameStore.getState().setPhase('menu')
    }
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.t === 'welcome') {
        net.id = m.id
        net.online = true
        runtime.enemies = [] // no drones online
        useGameStore.getState().setOnline(true)
        resolve()
      } else onMessage(m)
    }
  })
}

export function disconnect(): void {
  const ws = net.ws
  net.ws = null
  net.online = false
  net.id = 0
  net.remotes.clear()
  ws?.close()
  useGameStore.getState().setOnline(false)
}

function onMessage(m: any): void {
  const store = useGameStore.getState()
  switch (m.t) {
    case 'roster':
      store.setRoster(m.players as RosterEntry[])
      for (const id of net.remotes.keys()) if (!m.players.some((p: RosterEntry) => p.id === id)) net.remotes.delete(id)
      break
    case 'state': {
      const r = remote(m.from)
      r.target.fromArray(m.p)
      // Just (re)spawned or first packet: snap instead of sliding across the map.
      if (r.pos.distanceTo(r.target) > 8) r.pos.copy(r.target)
      r.facing = m.f
      r.hp = m.hp
      r.dead = false
      Object.assign(r.anim, m.a)
      break
    }
    case 'leave':
      net.remotes.delete(m.from)
      break
    case 'dart':
      fireDart(new THREE.Vector3().fromArray(m.a), new THREE.Vector3().fromArray(m.b), false)
      break
    case 'hit':
      takeHit(m)
      break
    case 'died': {
      if (m.from !== net.id) remote(m.from).dead = true
      store.pushFeed(`${m.by ? nameOf(m.by) : 'The grid'} ✕ ${nameOf(m.from)}`)
      break
    }
  }
}

/** The attacker decided we got hit; dodge i-frames and Vesper's shield still block it. */
function takeHit(m: { from: number; d: number; k: [number, number] }): void {
  const store = useGameStore.getState()
  const pl = runtime.player
  if (store.phase !== 'playing' || pl.invuln > 0) return
  if (pl.shield) { burst(pl.pos, FX_COLORS.dart, 12, 5); return }
  pl.knock.set(m.k[0], 0, m.k[1])
  runtime.shake = Math.max(runtime.shake, 0.5)
  store.damage(m.d)
  if (useGameStore.getState().health === 0) {
    store.setKilledBy(nameOf(m.from))
    send({ t: 'died', by: m.from })
  }
}

/** Called by combat/darts when our attack lands on another player. */
export function sendHit(r: Remote, damage: number, nx: number, nz: number, knock: number): void {
  send({ t: 'hit', to: r.id, d: damage, k: [round(nx * knock), round(nz * knock)] })
  burst(r.pos, FX_COLORS.spark, 14, 6)
}

export function sendState(pos: THREE.Vector3, facing: number, anim: AnimState, hp: number): void {
  send({ t: 'state', p: [round(pos.x), round(pos.y), round(pos.z)], f: round(facing), a: anim, hp })
}
