// Self-check for snapshot interpolation. Run: npx tsx src/net/interp.check.ts
import * as THREE from 'three'
import { newAnimState } from '../characters/types'
import { INTERP_DELAY, newClones, receiveSnap, sampleRemote, type Interpolated } from './interp'

function assert(ok: unknown, msg = 'check failed'): asserts ok { if (!ok) throw new Error(msg) }
const eq = (a: unknown, b: unknown) => assert(a === b, `${a} !== ${b}`)

const fresh = (): Interpolated => ({ pos: new THREE.Vector3(), facing: 0, anim: newAnimState(), snaps: [], clock: NaN, clones: newClones() })
const pkt = (ts: number, x: number, extra = {}) => ({ ts, p: [x, 0, 0], f: 0, a: { ...newAnimState(), ...extra } })
const OFFSET = 5000 // sender clock runs 5s ahead of ours

// Sender moves at 10 m/s, 20Hz packets, with 30-70ms of jittered latency.
const r = fresh()
const jitter = [30, 70, 45, 30, 60, 35, 70, 30, 50, 40]
for (let i = 0; i < 10; i++) receiveSnap(r, pkt(OFFSET + i * 50, i * 0.5), i * 50 + jitter[i])
// Clock estimate locks onto the fastest packet (30ms), drifting at most 0.5ms per packet after it.
assert(Math.abs(r.clock - (OFFSET - 30)) <= 1, `clock ${r.clock}`)
// Rendered 100ms behind: position follows the sender's true path, not the arrival jitter.
for (const now of [250, 262, 275, 300, 333]) {
  sampleRemote(r, now)
  const senderT = now - 30 - INTERP_DELAY
  assert(Math.abs(r.pos.x - senderT / 100) < 0.011, `x at ${now}: ${r.pos.x}`) // within 1ms of the true path
}
// Past the newest packet: hold, never extrapolate.
sampleRemote(r, 2000)
eq(r.pos.x, 4.5)

// Teleport (respawn): jump, don't slide.
receiveSnap(r, pkt(OFFSET + 600, 100), 640)
eq(r.snaps.length, 1)
eq(r.pos.x, 100)

// Idle gap: the old pose is held until just before the next packet.
const g = fresh()
receiveSnap(g, pkt(0, 0), 30)
receiveSnap(g, pkt(500, 1), 530)
sampleRemote(g, 400) // sender time 270: still idle (without the held pose it would be halfway there)
eq(g.pos.x, 0)

// Attack progress blends within one move, but a new combo step snaps.
const a = fresh()
receiveSnap(a, pkt(0, 0, { attack: 0.2, combo: 0 }), 0)
receiveSnap(a, pkt(50, 0, { attack: 0.4, combo: 0 }), 50)
receiveSnap(a, pkt(100, 0, { attack: 0.1, combo: 1 }), 100)
sampleRemote(a, 125) // halfway between packets 0 and 1
assert(Math.abs(a.anim.attack - 0.3) < 1e-9)
sampleRemote(a, 175) // between combo 0 and combo 1: take the newer
eq(a.anim.attack, 0.1)
eq(a.anim.combo, 1)

// Clones: blended while present in both packets, hidden once the sender stops sending them.
const c = fresh()
const clone = (x: number) => ({ p: [x, 0, 0], f: 0, a: newAnimState() })
receiveSnap(c, { ...pkt(0, 0), c: [clone(1), clone(-1)] }, 0)
receiveSnap(c, { ...pkt(50, 0), c: [clone(2), clone(-2)] }, 50)
receiveSnap(c, { ...pkt(100, 0), c: [] }, 100)
sampleRemote(c, 125) // halfway between the first two packets
assert(c.clones[0].visible && c.clones[1].visible)
assert(Math.abs(c.clones[0].pos.x - 1.5) < 1e-9 && Math.abs(c.clones[1].pos.x + 1.5) < 1e-9)
sampleRemote(c, 190) // nearer the clone-less packet
assert(!c.clones[0].visible && !c.clones[1].visible)

console.log('interp: all checks pass')
