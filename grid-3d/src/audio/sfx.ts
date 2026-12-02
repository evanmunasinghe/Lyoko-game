import type * as THREE from 'three'
import { runtime, screenAngle } from '../game/runtime'

// Every sound is synthesized with Web Audio (oscillators, noise, envelopes): no files to download.
// Browsers only allow audio after a user gesture, so the context starts on the first click or key.

const HEAR_RANGE = 40 // metres: positional sounds fade to silence at this distance

let ctx: AudioContext | null = null
let master: GainNode
let noise: AudioBuffer
let muted = (() => { try { return localStorage.getItem('grid.muted') === '1' } catch { return false } })()

export const isMuted = () => muted

export function setMuted(m: boolean): void {
  muted = m
  try { localStorage.setItem('grid.muted', m ? '1' : '0') } catch { /* private mode */ }
  if (ctx) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.05)
}

function unlock(): void {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.7
    master.connect(ctx.destination)
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    ambient()
  }
  if (ctx.state === 'suspended') void ctx.resume()
}
addEventListener('pointerdown', unlock)
addEventListener('keydown', unlock)

/** Output chain for one sound: distance volume + stereo pan from where it is on screen. Null if inaudible. */
function out(pos?: THREE.Vector3): AudioNode | null {
  if (!ctx || ctx.state !== 'running' || muted) return null
  const g = ctx.createGain()
  if (pos) {
    const p = runtime.player.pos
    const dist = Math.hypot(pos.x - p.x, pos.z - p.z)
    const vol = 1 - dist / HEAR_RANGE
    if (vol <= 0) return null
    g.gain.value = vol * vol
    const pan = ctx.createStereoPanner()
    pan.pan.value = dist < 1 ? 0 : Math.sin((screenAngle(Math.atan2(pos.x - p.x, pos.z - p.z)) * Math.PI) / 180) * 0.8
    g.connect(pan).connect(master)
  } else g.connect(master)
  return g
}

/** Oscillator with a pitch sweep and a fast-attack exponential decay. */
function tone(dest: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
  const c = ctx!, t = c.currentTime + delay
  const o = c.createOscillator(), g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(f1, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(dest)
  o.start(t)
  o.stop(t + dur + 0.02)
}

/** Filtered noise burst with a swept filter frequency. */
function hiss(dest: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 1): void {
  const c = ctx!, t = c.currentTime
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
  src.buffer = noise
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(f0, t)
  f.frequency.exponentialRampToValueAtTime(f1, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(dest)
  src.start(t, Math.random() * 0.5)
  src.stop(t + dur + 0.02)
}

export function swing(combo: number, pos?: THREE.Vector3): void {
  const o = out(pos); if (!o) return
  if (combo === 2) hiss(o, 'bandpass', 2000, 350, 0.28, 0.5, 1.5) // heavy finisher
  else hiss(o, 'bandpass', 3200 - combo * 600, 900, 0.18, 0.4, 2)
}

export function dodge(): void {
  const o = out(); if (!o) return
  hiss(o, 'lowpass', 1800, 300, 0.22, 0.35)
}

export function dart(pos?: THREE.Vector3): void {
  const o = out(pos); if (!o) return
  tone(o, 'square', 1900, 700, 0.07, 0.08)
  hiss(o, 'highpass', 5000, 3000, 0.05, 0.12)
}

export function hit(pos?: THREE.Vector3): void {
  const o = out(pos); if (!o) return
  tone(o, 'sine', 150, 55, 0.14, 0.6)
  hiss(o, 'bandpass', 2600, 1800, 0.05, 0.35, 3)
}

export function block(pos?: THREE.Vector3): void {
  const o = out(pos); if (!o) return
  tone(o, 'triangle', 900, 1300, 0.12, 0.25)
}

export function hurt(): void {
  const o = out(); if (!o) return
  const lp = ctx!.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 700
  lp.connect(o)
  tone(lp, 'sawtooth', 100, 45, 0.28, 0.5)
}

export function kill(): void {
  const o = out(); if (!o) return
  ;[660, 880, 1320].forEach((f, i) => tone(o, 'triangle', f, f * 1.01, 0.14, 0.2, i * 0.07))
}

export function death(): void {
  const o = out(); if (!o) return
  tone(o, 'sawtooth', 420, 50, 0.9, 0.25)
  tone(o, 'sine', 210, 40, 0.9, 0.3)
}

/** Map event: a long, low horn. */
export function horn(): void {
  const o = out(); if (!o) return
  const lp = ctx!.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 500
  lp.connect(o)
  tone(lp, 'sawtooth', 73, 70, 1.8, 0.35)
  tone(lp, 'sawtooth', 110, 104, 1.8, 0.25, 0.15)
}

/** Boss shockwave: deep thump + rumble. */
export function quake(pos?: THREE.Vector3): void {
  const o = out(pos); if (!o) return
  tone(o, 'sine', 90, 30, 0.6, 0.8)
  hiss(o, 'lowpass', 600, 80, 0.7, 0.5)
}

export function respawn(): void {
  const o = out(); if (!o) return
  tone(o, 'sine', 220, 880, 0.5, 0.18)
}

export function splash(): void {
  const o = out(); if (!o) return
  hiss(o, 'bandpass', 1400, 500, 0.22, 0.22, 0.8)
}

export function score(): void {
  const o = out(); if (!o) return
  tone(o, 'triangle', 990, 1000, 0.12, 0.15)
}

/** Vesper's shield hum: a looped chord that fades in while the shield is up. */
let shieldHum: { gain: GainNode; oscs: OscillatorNode[] } | null = null
export function shield(on: boolean): void {
  if (!ctx) return
  const t = ctx.currentTime
  if (on && !shieldHum) {
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.15)
    gain.connect(master)
    const oscs = [110, 165.5, 220.7].map((f) => {
      const o = ctx!.createOscillator()
      o.type = 'sine'
      o.frequency.value = f
      o.connect(gain)
      o.start()
      return o
    })
    shieldHum = { gain, oscs }
  } else if (!on && shieldHum) {
    shieldHum.gain.gain.setTargetAtTime(0.0001, t, 0.06)
    for (const o of shieldHum.oscs) o.stop(t + 0.4)
    shieldHum = null
  }
}

/** Quiet background drone: two detuned low saws through a slowly breathing low-pass, plus soft wind. */
function ambient(): void {
  const c = ctx!
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 260
  const g = c.createGain()
  g.gain.value = 0.05
  lp.connect(g).connect(master)
  for (const f of [55, 55.4, 82.6]) {
    const o = c.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    o.connect(lp)
    o.start()
  }
  const lfo = c.createOscillator(), depth = c.createGain()
  lfo.frequency.value = 0.07
  depth.gain.value = 120
  lfo.connect(depth).connect(lp.frequency)
  lfo.start()

  const wind = c.createBufferSource(), wf = c.createBiquadFilter(), wg = c.createGain()
  wind.buffer = noise
  wind.loop = true
  wf.type = 'lowpass'
  wf.frequency.value = 500
  wg.gain.value = 0.025
  wind.connect(wf).connect(wg).connect(master)
  wind.start()
}
