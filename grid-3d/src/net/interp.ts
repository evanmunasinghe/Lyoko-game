import * as THREE from 'three'
import { newAnimState, type AnimState } from '../characters/types'

// Snapshot interpolation for other players: draw them slightly in the past,
// always between two received packets, so motion is smooth despite network jitter.

/** A Triplicate clone inside a packet. */
interface CloneSnap { p: THREE.Vector3; f: number; a: AnimState }
/** One received state packet, stamped with the sender's clock (ms). */
export interface Snap { t: number; p: THREE.Vector3; f: number; a: AnimState; c: CloneSnap[] }

/** Wire format of a state packet (see sendState in net.ts). */
export interface StateMsg { ts: number; p: number[]; f: number; a: AnimState; c?: { p: number[]; f: number; a: AnimState }[] }

/** Interpolated output for one clone slot (a remote Kaito has up to 2). */
export interface CloneOut { visible: boolean; pos: THREE.Vector3; facing: number; anim: { current: AnimState } }
const MAX_CLONES = 2

// Remotes are drawn this far in the past, always between two received packets:
// smooth motion despite network jitter, at the cost of ~1 packet of extra delay.
export const INTERP_DELAY = 100

export interface Interpolated {
  pos: THREE.Vector3 // rendered (interpolated)
  facing: number
  anim: AnimState
  snaps: Snap[] // received states, oldest first
  clock: number // estimated sender clock minus ours (ms); NaN until the first packet
  clones: CloneOut[] // MAX_CLONES slots, hidden when unused
}

export const newClones = (): CloneOut[] =>
  Array.from({ length: MAX_CLONES }, () => ({ visible: false, pos: new THREE.Vector3(), facing: 0, anim: { current: newAnimState() } }))

export function receiveSnap(r: Interpolated, m: StateMsg, now = performance.now()): void {
  // Track the clock offset by its best (lowest-latency) sample, drifting slowly so it adapts to route changes.
  const sample = m.ts - now
  r.clock = Number.isNaN(r.clock) ? sample : Math.max(sample, r.clock - 0.5)
  const snap: Snap = {
    t: m.ts, p: new THREE.Vector3().fromArray(m.p), f: m.f, a: { ...newAnimState(), ...m.a },
    c: (m.c ?? []).slice(0, MAX_CLONES).map((c) => ({ p: new THREE.Vector3().fromArray(c.p), f: c.f, a: { ...newAnimState(), ...c.a } })),
  }
  const last = r.snaps[r.snaps.length - 1]
  if (!last || last.p.distanceTo(snap.p) > 8 || snap.t <= last.t) {
    r.snaps = [snap] // first packet, respawn or teleport: jump there
    r.pos.copy(snap.p)
  } else {
    // The sender skips packets while idle: hold the old pose until just before this one, instead of drifting early.
    if (snap.t - last.t > 120) r.snaps.push({ ...last, t: snap.t - 50 })
    r.snaps.push(snap)
    if (r.snaps.length > 30) r.snaps.splice(0, r.snaps.length - 30)
  }
}

const lerp = THREE.MathUtils.lerp
/** Progress values (0..1 or -1 when off) only blend within one continuous move, otherwise take the newer. */
const blendProgress = (x: number, y: number, k: number) => (x >= 0 && y >= x ? lerp(x, y, k) : y)

const lerpAngle = (x: number, y: number, k: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k

/** Blend two animation states: discrete fields from the nearer one, continuous ones interpolated. */
function blendAnim(out: AnimState, aa: AnimState, ba: AnimState, k: number): void {
  Object.assign(out, k < 0.5 ? aa : ba)
  out.speed = lerp(aa.speed, ba.speed, k)
  out.aimPitch = lerp(aa.aimPitch, ba.aimPitch, k)
  out.attack = aa.combo === ba.combo ? blendProgress(aa.attack, ba.attack, k) : ba.attack
  out.dodge = blendProgress(aa.dodge, ba.dodge, k)
  out.flip = blendProgress(aa.flip, ba.flip, k)
  out.slam = blendProgress(aa.slam, ba.slam, k)
  out.aim = aa.aim >= 0 && ba.aim >= 0 ? lerp(aa.aim, ba.aim, k) : ba.aim
}

/** Write the interpolated pose at (now - INTERP_DELAY) into r.pos / r.facing / r.anim / r.clones. */
export function sampleRemote(r: Interpolated, now: number): void {
  const s = r.snaps
  if (s.length === 0) return
  const t = now + r.clock - INTERP_DELAY
  let i = 0
  while (i < s.length - 2 && s[i + 1].t <= t) i++
  if (i > 0) s.splice(0, i) // older packets are no longer needed
  const a = s[0], b = s[1] ?? a
  const k = b === a ? 1 : THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1) // past the newest: hold, never guess
  r.pos.lerpVectors(a.p, b.p, k)
  r.facing = lerpAngle(a.f, b.f, k)
  blendAnim(r.anim, a.a, b.a, k)

  // Clones: blend slots present in both packets; otherwise show the nearer packet's.
  r.clones.forEach((out, i) => {
    const ca = a.c[i], cb = b.c[i]
    const near = k < 0.5 ? ca : cb
    out.visible = !!near
    if (!near) return
    if (ca && cb) {
      out.pos.lerpVectors(ca.p, cb.p, k)
      out.facing = lerpAngle(ca.f, cb.f, k)
      blendAnim(out.anim.current, ca.a, cb.a, k)
    } else {
      out.pos.copy(near.p)
      out.facing = near.f
      Object.assign(out.anim.current, near.a)
    }
  })
}

