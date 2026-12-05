import * as THREE from 'three'
import { newAnimState, type AnimState } from '../characters/types'
import { BOSS, BOUNTY, EVENTS, RELICS, type CharacterId, type RelicKind } from '../game/config'
import { activeBuff, runtime } from '../game/runtime'
import { fireDart } from '../game/Darts'
import { killClone } from '../game/Clones'
import { burst, FX_COLORS } from '../game/fx'
import { spawnDamageNumber } from '../game/DamageNumbers'
import * as sfx from '../audio/sfx'
import { screenAngle } from '../game/runtime'
import { useGameStore, type MatchState, type RosterEntry } from '../store/gameStore'
import { newClones, receiveSnap, type Interpolated } from './interp'
export { sampleRemote } from './interp'

// Online PvP client. Same pattern as runtime.ts: plain mutable state read in
// frame loops; only the roster and kill feed go through the store for the HUD.

// Dev: local `npm run relay:dev`. Production: the deployed relay (override with VITE_SERVER_URL at build time).
const SERVER_URL: string = import.meta.env.VITE_SERVER_URL
  ?? (import.meta.env.DEV ? `ws://${location.hostname}:8787` : 'wss://grid-relay.esmunasinghe.workers.dev')

export interface Remote extends Interpolated {
  id: number
  hp: number
  buff: RelicKind | null // their active relic effect, from state packets
  dead: boolean // hidden until their next state packet (sent after they respawn)
  lastSwing: number[] // per attacker: last swing id that hit this player
}

export const net = {
  online: false,
  id: 0,
  ws: null as WebSocket | null,
  remotes: new Map<number, Remote>(),
  relics: [] as { kind: RelicKind; readyAt: number }[], // readyAt in local Date.now() ms
  bossHp: 0, // event boss, from the relay
  lastError: '', // why we were dropped (e.g. removed by the host), shown on the menu
}

/** Host-only room commands (the relay ignores them from anyone else). */
export function hostCommand(op: 'settings' | 'team' | 'shuffle' | 'restart' | 'end' | 'kick', extra: object = {}): void {
  send({ t: 'host', op, ...extra })
}

export function send(m: object): void {
  if (net.ws?.readyState === WebSocket.OPEN) net.ws.send(JSON.stringify(m))
}

export function remote(id: number): Remote {
  let r = net.remotes.get(id)
  if (!r) {
    r = { id, pos: new THREE.Vector3(0, -100, 0), facing: 0, snaps: [], clock: NaN, clones: newClones(), anim: newAnimState(), hp: 100, buff: null, dead: false, lastSwing: [-1, -1, -1] }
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
    // Never hang on "Connecting…": give up after 10s with a readable reason.
    const timeout = setTimeout(() => {
      if (net.ws !== ws || net.online) return
      disconnect()
      reject(new Error('The server did not answer. Try again in a moment.'))
    }, 10000)
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, character, password }))
    ws.onclose = (e) => {
      if (net.ws !== ws) return
      const wasOnline = net.online
      disconnect()
      if (!wasOnline) reject(new Error(e.reason || 'Could not reach the server'))
      else {
        net.lastError = e.reason || 'Disconnected from the server'
        useGameStore.getState().setPhase('menu')
      }
    }
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.t === 'welcome') {
        net.id = m.id
        net.online = true
        runtime.enemies = [] // no drones online
        useGameStore.getState().setOnline(true)
        useGameStore.getState().setMatch(m.match ? localMatch(m.match, m.now, []) : null) // older relays send no match
        clearTimeout(timeout)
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
  net.relics = []
  runtime.buff = null
  ws?.close()
  useGameStore.getState().setOnline(false)
}

/** Server times → local Date.now() ms (the server sends its `now` alongside). */
function localMatch(match: any, serverNow: number, standings: RosterEntry[]): MatchState {
  const toLocal = (t: number) => Date.now() + (t - serverNow)
  net.relics = (match.relics ?? []).map((r: { kind: RelicKind; readyAt: number }) => ({ kind: r.kind, readyAt: toLocal(r.readyAt) }))
  setEvent(match.event, serverNow)
  return { mode: 'ffa', teamPoints: [0, 0], ...match, startAt: toLocal(match.startAt ?? match.endsAt - 300000), endsAt: toLocal(match.endsAt), nextAt: match.nextAt ? toLocal(match.nextAt) : undefined, standings }
}

/** Map event from the relay (server times) → store, in local time. */
function setEvent(ev: any, serverNow: number): void {
  const toLocal = (t: number) => Date.now() + (t - serverNow)
  net.bossHp = ev?.bossHp ?? 0
  useGameStore.getState().setEvent(ev ? { kind: ev.kind, startAt: toLocal(ev.startAt), endAt: toLocal(ev.endAt) } : null)
}

function onMessage(m: any): void {
  const store = useGameStore.getState()
  switch (m.t) {
    case 'roster':
      store.setRoster(m.players as RosterEntry[])
      if (m.owner) store.setRoom(m.owner, m.settings ?? store.roomSettings)
      if (m.teamPoints && store.match) store.setMatch({ ...store.match, teamPoints: m.teamPoints })
      for (const id of net.remotes.keys()) if (!m.players.some((p: RosterEntry) => p.id === id)) net.remotes.delete(id)
      break
    case 'state': {
      const r = remote(m.from)
      r.hp = m.hp
      r.buff = m.b ?? null
      r.dead = false
      receiveSnap(r, m)
      break
    }
    case 'matchEnd':
      store.setMatch(localMatch(m.match, m.now, m.standings))
      store.setPhase('gameover') // freeze everyone on the results screen
      sfx.shield(false)
      if (m.standings[0]?.id === net.id) sfx.kill()
      else sfx.death()
      break
    case 'matchStart':
      store.setMatch(localMatch(m.match, m.now, []))
      store.setKilledBy('')
      runtime.buff = null
      store.pushFeed(m.match.mode === 'teams' ? 'New match: Red vs Blue, no friendly fire' : 'New match: free-for-all')
      store.restart() // everyone respawns with full health at a random spawn
      break
    case 'leave':
      net.remotes.delete(m.from)
      break
    case 'dart':
      fireDart(new THREE.Vector3().fromArray(m.a), new THREE.Vector3().fromArray(m.b), false, m.k)
      sfx.dart(new THREE.Vector3().fromArray(m.a))
      break
    case 'hit':
      takeHit(m)
      break
    case 'charm': { // Nethmi's Charm: no attacks for a few seconds, drifting toward her
      const pl = runtime.player
      if (m.to !== net.id || store.phase !== 'playing' || pl.invuln > 0) break
      if (pl.shield) { burst(pl.pos, FX_COLORS.dart, 12, 5); sfx.block(); break }
      pl.charm = { until: performance.now() + Math.min(5, Number(m.d) || 0) * 1000, from: m.from }
      burst(pl.pos, FX_COLORS.charm, 24, 4)
      sfx.shield(false)
      break
    }
    case 'blind': { // Nethmi's sand: a second of not seeing anything
      const pl = runtime.player
      if (m.to !== net.id || store.phase !== 'playing' || pl.invuln > 0) break
      if (pl.shield) { burst(pl.pos, FX_COLORS.dart, 12, 5); sfx.block(); break }
      pl.blind.until = performance.now() + Math.min(2, Number(m.d) || 0) * 1000
      burst(pl.pos, FX_COLORS.sand, 16, 3)
      break
    }
    case 'event':
      setEvent(m.event, m.now)
      if (m.relics) net.relics = m.relics.map((r: { kind: RelicKind; readyAt: number }) => ({ kind: r.kind, readyAt: Date.now() + (r.readyAt - m.now) }))
      if (m.event) {
        store.pushFeed(`${EVENTS[m.event.kind as keyof typeof EVENTS].name}: ${EVENTS[m.event.kind as keyof typeof EVENTS].blurb}`)
        sfx.horn()
      }
      break
    case 'boss':
      net.bossHp = m.hp
      if (m.hp === 0) {
        store.pushFeed(`${m.by === net.id ? 'You' : nameOf(m.by)} slew the Hungry One (+${BOSS.points})`)
        if (m.by === net.id) { store.heal(); store.markKill('The Hungry One'); sfx.kill() }
      }
      break
    case 'relic': {
      net.relics[m.slot] = { kind: m.kind, readyAt: Date.now() + (m.readyAt - m.now) }
      const kind = m.took as RelicKind, k = RELICS.kinds[kind]
      if (m.by === net.id) {
        if (kind === 'mend') store.heal()
        else runtime.buff = { kind, until: performance.now() + k.duration * 1000 }
        sfx.score()
      }
      store.pushFeed(`${m.by === net.id ? 'You' : nameOf(m.by)} took ${k.name}`)
      break
    }
    case 'died': {
      if (m.from !== net.id) remote(m.from).dead = true
      if (m.by === net.id && m.from !== net.id) { store.markKill(nameOf(m.from)); sfx.kill() }
      store.pushFeed(`${m.by ? nameOf(m.by) : 'The grid'} ✕ ${nameOf(m.from)}`)
      if (m.bounty) store.pushFeed(`${nameOf(m.by)} claimed the bounty on ${nameOf(m.from)} (+${BOUNTY.points})`)
      if (m.streak === BOUNTY.streak) store.pushFeed(`${nameOf(m.by)} is on a ${m.streak}-kill streak. Hunt them!`)
      if (m.by === net.id && m.streak === BOUNTY.streak) sfx.death()
      break
    }
  }
}

/** The attacker decided we got hit; dodge i-frames and Vesper's shield still block it. */
function takeHit(m: { from: number; d: number; k: [number, number]; c?: number }): void {
  // A hit on one of my clones: index into the visible clones, as sendState sent them.
  if (m.c !== undefined) { const c = runtime.clones.filter((c) => c.visible)[m.c]; if (c) killClone(c); return }
  const store = useGameStore.getState()
  const pl = runtime.player
  if (store.phase !== 'playing' || pl.invuln > 0) return
  if (pl.shield) { burst(pl.pos, FX_COLORS.dart, 12, 5); sfx.block(); return }
  sfx.hurt()
  pl.knock.set(m.k[0], 0, m.k[1])
  runtime.shake = Math.max(runtime.shake, 0.5)
  store.markHurt(screenAngle(Math.atan2(-m.k[0], -m.k[1]))) // knock points away from the attacker
  store.damage(m.d)
  if (useGameStore.getState().health === 0) {
    store.setKilledBy(nameOf(m.from))
    send({ t: 'died', by: m.from })
  }
}

/** Teams mode: is this player on my side? (No friendly fire, they don't contest zones.) */
export function isTeammate(id: number): boolean {
  const { match, roster } = useGameStore.getState()
  if (match?.mode !== 'teams') return false
  const mine = roster.find((p) => p.id === net.id)?.team ?? -1
  return mine >= 0 && roster.find((p) => p.id === id)?.team === mine
}

/** Remote players that can hurt or contest me (alive, not a teammate). */
export const enemies = (): Remote[] => [...net.remotes.values()].filter((r) => !r.dead && !isTeammate(r.id))

/** Called by combat/darts when our attack lands on another player. */
export function sendHit(r: Remote, damage: number, nx: number, nz: number, knock: number): void {
  if (isTeammate(r.id)) return
  const buff = activeBuff()
  if (buff === 'rage') damage = Math.round(damage * RELICS.kinds.rage.damage!)
  if (buff === 'ghost') runtime.buff = null // attacking reveals you
  send({ t: 'hit', to: r.id, d: damage, k: [round(nx * knock), round(nz * knock)] })
  burst(r.pos, FX_COLORS.spark, 14, 6)
  spawnDamageNumber(r.pos, damage)
  useGameStore.getState().markHit()
  sfx.hit(r.pos)
}

/** Every enemy player's visible clone; one hit kills it (the owner removes it). */
export const enemyClones = () => enemies().flatMap((r) => r.clones.filter((c) => c.visible).map((c, i) => ({ r, i, pos: c.pos })))

export function sendCloneHit(r: Remote, i: number, pos: THREE.Vector3): void {
  send({ t: 'hit', to: r.id, c: i, d: 0, k: [0, 0] })
  burst(pos, FX_COLORS.energy, 20, 5)
  sfx.hit(pos)
}

const round3 = (n: number) => Math.round(n * 1000) / 1000
let lastSent = '', lastSentAt = 0

/** 20Hz while anything changes, 2Hz heartbeat while idle (each message counts against the relay's quota). */
export function sendState(pos: THREE.Vector3, facing: number, anim: AnimState, hp: number): void {
  const pose = (p: THREE.Vector3, f: number, a: AnimState) => ({
    p: [round(p.x), round(p.y), round(p.z)],
    f: round(f),
    a: Object.fromEntries(Object.entries(a).map(([key, v]) => [key, typeof v === 'number' ? round3(v) : v])),
  })
  const clones = runtime.clones.filter((c) => c.visible).map((c) => pose(c.pos, c.facing, c.anim.current))
  const buff = activeBuff()
  const state = { ...pose(pos, facing, anim), hp, ...(clones.length ? { c: clones } : {}), ...(buff ? { b: buff } : {}) }
  const body = JSON.stringify(state)
  const now = performance.now()
  if (body === lastSent && now - lastSentAt < 500) return
  lastSent = body
  lastSentAt = now
  send({ t: 'state', ts: Math.round(now), ...state })
}
