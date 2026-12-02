import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { TOWER } from '../game/config'
import { gameDt, runtime } from '../game/runtime'
import { burst, emit, FX_COLORS } from '../game/fx'
import { killEnemy } from '../game/combat'
import { useGameStore } from '../store/gameStore'
import { PALETTE } from './glow'
import { net, send } from '../net/net'
import * as sfx from '../audio/sfx'
import { useCastShadow } from './shadows'

const { radius: R, wall: WALL, height: H, chamberHeight: CH, doorAngle: DA, doorHeight: DH, plateRadius, holdTime } = TOWER
const RI = R - WALL // inner radius
const TOP_R = R * 0.85 // the shell tapers above the doorway
const ARC = Math.PI * 2 - DA * 2 // shell arc that leaves the doorway open (centered on +Z, toward spawn)

const RED = new THREE.Color('#ff2b2b')
const CALM = new THREE.Color(PALETTE.cyan)
// Online capture-zone colors: who is inside the chamber.
type Zone = 'free' | 'mine' | 'theirs' | 'contested'
const ZONE_COLORS: Record<Zone, THREE.Color> = {
  free: new THREE.Color('#8a7dff'),
  mine: CALM,
  theirs: new THREE.Color(PALETTE.amber),
  contested: RED,
}
const ORIGIN = new THREE.Vector3(...TOWER.position)

/** Scrolling "data glyph" texture for the inner wall: dim characters on near-black, a few bright. */
function glyphTexture(repeatY: number): THREE.CanvasTexture {
  const size = 256, cell = 16
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#04070b'
  ctx.fillRect(0, 0, size, size)
  ctx.font = `bold ${cell - 3}px monospace`
  ctx.textAlign = 'center'
  const chars = '0123456789ABCDEF<>/\\=+:#'
  for (let x = 0; x < size; x += cell)
    for (let y = cell; y <= size; y += cell) {
      if (Math.random() < 0.35) continue
      ctx.fillStyle = `rgba(255,255,255,${Math.random() < 0.08 ? 1 : 0.15 + Math.random() * 0.35})`
      ctx.fillText(chars[Math.floor(Math.random() * chars.length)], x + cell / 2, y - 3)
    }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(10, repeatY)
  t.anisotropy = 8
  return t
}

/** Floor circuit: radial traces with jogs and end nodes, plus dashed arcs. White on black, drawn additive. */
function circuitTexture(): THREE.CanvasTexture {
  const s = 512, c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, s, s)
  ctx.translate(s / 2, s / 2)
  const px = s / 2 / RI // pixels per meter
  ctx.strokeStyle = ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.lineWidth = 2
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, jog = (i % 2 ? 1 : -1) * 0.08
    const r0 = (2.5 + (i % 3) * 0.1) * px, rj = r0 + 0.25 * px, r1 = (RI - 0.2 - (i % 4) * 0.2) * px
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
    ctx.lineTo(Math.cos(a) * rj, Math.sin(a) * rj)
    ctx.lineTo(Math.cos(a + jog) * (rj + 0.25 * px), Math.sin(a + jog) * (rj + 0.25 * px))
    ctx.lineTo(Math.cos(a + jog) * r1, Math.sin(a + jog) * r1)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(Math.cos(a + jog) * r1, Math.sin(a + jog) * r1, 4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.setLineDash([10, 14])
  for (const r of [2.1, 3.65]) { ctx.beginPath(); ctx.arc(0, 0, r * px, 0, Math.PI * 2); ctx.stroke() }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Vertical alpha gradient: opaque at the bottom, fading out toward the top. */
function fadeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1; c.height = 64
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 64, 0, 0)
  g.addColorStop(0, '#fff'); g.addColorStop(0.15, '#aaa'); g.addColorStop(1, '#000')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1, 64)
  return new THREE.CanvasTexture(c)
}

const PROGRESS_SEGS = 64

// Corruption aura: tileable value noise rising up the tower as additive flames.
const auraVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const auraFrag = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec3 uColor;
  varying vec2 vUv;
  const float PERIOD = 24.0; // noise wraps around the cylinder with no seam
  float hash(vec2 p) { p.x = mod(p.x, PERIOD); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vec2(vUv.x * PERIOD, vUv.y * 7.0 - uTime * 0.9);
    float n = noise(p) * 0.6 + noise(p * vec2(1.0, 2.1) + 3.0) * 0.4;
    float fade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
    float a = smoothstep(0.45, 0.9, n) * fade * uStrength;
    gl_FragColor = vec4(uColor * a, a);
  }
`

/**
 * The corrupted tower at the heart of the forest. Walk in through the doorway,
 * stand on the central plate and hold E to shut it down: the aura dies, the
 * glow turns from red to calm cyan, and every drone in the sector is purged.
 */
export function DataTower() {
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const groundGlow = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false }), [])
  const glyphLow = useMemo(() => glyphTexture(DH / 2), [])
  const glyphHigh = useMemo(() => glyphTexture((CH - DH) / 2), [])
  const glyphMat = useMemo(() => new THREE.MeshBasicMaterial({ map: glyphLow, side: THREE.BackSide, toneMapped: false }), [glyphLow])
  const glyphMatHigh = useMemo(() => new THREE.MeshBasicMaterial({ map: glyphHigh, side: THREE.BackSide, toneMapped: false }), [glyphHigh])
  const aura = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: auraVert, fragmentShader: auraFrag,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 1 }, uColor: { value: new THREE.Color() } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }), [])
  const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false } as const
  const circuitMat = useMemo(() => new THREE.MeshBasicMaterial({ map: circuitTexture(), ...additive }), [])
  const columnTex = useMemo(() => { const t = glyphTexture(CH / 2); t.repeat.set(4, CH / 3); return t }, [])
  const columnMat = useMemo(() => new THREE.MeshBasicMaterial({ map: columnTex, alphaMap: fadeTexture(), side: THREE.DoubleSide, opacity: 0.55, ...additive }), [columnTex])
  const progressMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const progressGeo = useMemo(() => new THREE.RingGeometry(1.72, 1.92, PROGRESS_SEGS, 1, Math.PI / 2, Math.PI * 2), [])
  const ribMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0b1118', roughness: 0.35, metalness: 0.8 }), [])
  const root = useRef<THREE.Group>(null)
  useCastShadow(root)
  const beam = useRef<THREE.MeshBasicMaterial>(null)
  const lightIn = useRef<THREE.PointLight>(null)
  const lightTop = useRef<THREE.PointLight>(null)
  const consoleRings = useRef<THREE.Group>(null)
  const fx = useMemo(() => ({ calm: 0, rise: 0, moteT: 0, hud: 0, hold: 0, zone: 'free' as Zone, color: new THREE.Color(), pos: new THREE.Vector3(), vel: new THREE.Vector3() }), [])

  useFrame(({ clock }, realDt) => {
    const dt = gameDt(realDt)
    const t = clock.elapsedTime
    const tw = runtime.tower
    const store = useGameStore.getState()
    const playing = store.phase === 'playing'

    // ---- Player interaction
    const p = runtime.player.pos
    const dist = Math.hypot(p.x - ORIGIN.x, p.z - ORIGIN.z)
    fx.hud += realDt
    const hudTick = fx.hud > 0.1
    if (hudTick) fx.hud = 0
    if (net.online) controlZone()
    else {
      const onPlate = playing && tw.state === 'active' && dist < plateRadius && Math.abs(p.y - 0.9) < 1
      // Inside the chamber: new objective (setObjective is a no-op when unchanged).
      if (playing && dist < RI - 0.2 && tw.state === 'active') store.setObjective('Stand on the core plate and hold E to deactivate the tower')
      if (tw.state === 'active') {
        tw.progress = onPlate && runtime.player.interact ? tw.progress + dt / holdTime : Math.max(0, tw.progress - (dt / holdTime) * 2)
        if (tw.progress >= 1) deactivate()
      }
      if (hudTick) store.setTowerPrompt({ visible: onPlate, progress: Math.round(Math.min(1, tw.progress) * 20) / 20 })
    }

    /** Online: king of the hill. Alone inside the chamber → +1 point every TOWER.scoreEvery seconds. */
    function controlZone() {
      const inZone = (q: THREE.Vector3) => Math.hypot(q.x - ORIGIN.x, q.z - ORIGIN.z) < RI - 0.3 && q.y < 3
      const mine = playing && inZone(p)
      let others = 0
      for (const r of net.remotes.values()) if (!r.dead && inZone(r.pos)) others++
      const holding = mine && others === 0
      fx.hold = holding ? fx.hold + dt : 0
      if (fx.hold >= TOWER.scoreEvery) {
        fx.hold -= TOWER.scoreEvery
        send({ t: 'score' })
        sfx.score()
      }
      tw.progress = fx.hold / TOWER.scoreEvery // drives the progress arc around the plate
      fx.zone = mine ? (others ? 'contested' : 'mine') : others ? 'theirs' : 'free'
      if (hudTick) {
        store.setTowerPrompt({
          visible: mine,
          progress: Math.round(tw.progress * 20) / 20,
          label: holding ? `Holding the tower · +1 point every ${TOWER.scoreEvery}s` : 'Contested! Clear the tower to score',
        })
      }
    }

    function deactivate() {
      tw.state = 'off'
      tw.progress = 1
      fx.pos.set(ORIGIN.x, 1.5, ORIGIN.z)
      burst(fx.pos, FX_COLORS.energy, 80, 9, 0.16)
      runtime.shake = Math.max(runtime.shake, 0.8)
      for (const e of runtime.enemies) if (e.alive) killEnemy(e)
      store.completeMission()
    }

    // ---- Visual state: red & aura while active, calm cyan once off.
    // Online: color shows who holds the chamber; the aura burns only while contested.
    const off = tw.state === 'off'
    const auraTarget = net.online ? (fx.zone === 'contested' ? 0 : 0.75) : off ? 1 : 0
    fx.calm = THREE.MathUtils.damp(fx.calm, auraTarget, 1.2, realDt)
    fx.rise = THREE.MathUtils.damp(fx.rise, off && !net.online ? 1 : 0, 2, realDt)
    const pulse = off ? 1 : 0.8 + Math.sin(t * 3) * 0.2 + tw.progress * 0.8
    if (net.online) fx.color.lerp(ZONE_COLORS[fx.zone], 1 - Math.exp(-6 * realDt))
    else fx.color.copy(RED).lerp(CALM, fx.calm)
    glow.color.copy(fx.color).multiplyScalar(2.6 * pulse)
    groundGlow.color.copy(fx.color).multiplyScalar(2)
    glyphMat.color.copy(fx.color).multiplyScalar(1.7)
    glyphMatHigh.color.copy(glyphMat.color)
    glyphLow.offset.y -= dt * 0.12
    glyphHigh.offset.y = glyphLow.offset.y
    circuitMat.color.copy(fx.color).multiplyScalar(1.3 * pulse)
    columnMat.color.copy(fx.color).multiplyScalar(1.4 + tw.progress * 2)
    columnTex.offset.y -= dt * (0.35 + tw.progress * 2) // data streams up the core, faster as it shuts down
    progressMat.color.copy(fx.color).multiplyScalar(4)
    progressGeo.setDrawRange(0, Math.round(Math.min(1, tw.progress) * PROGRESS_SEGS) * 6)
    if (lightIn.current) lightIn.current.intensity = 40 + tw.progress * 60
    aura.uniforms.uTime.value = t
    aura.uniforms.uStrength.value = 1 - fx.calm
    aura.uniforms.uColor.value.copy(fx.color).multiplyScalar(2.2)
    if (beam.current) { beam.current.color.copy(fx.color).multiplyScalar(1.6); beam.current.opacity = 0.16 + Math.sin(t * 3) * 0.04 * (1 - fx.calm) }
    lightIn.current?.color.copy(fx.color)
    lightTop.current?.color.copy(fx.color)

    // Console: rings spin (faster as you deactivate), then rise and fan out when done.
    const cr = consoleRings.current
    if (cr) {
      cr.position.y = 1.5 + fx.rise * 2.5
      cr.children.forEach((r, i) => {
        r.rotation.x += dt * (0.6 + i * 0.4 + tw.progress * 4) * (i % 2 ? -1 : 1)
        r.rotation.y += dt * (0.3 + i * 0.2)
        r.scale.setScalar(1 + fx.rise * (1 + i * 0.6))
      })
    }

    // Corruption motes drifting up around the base while active.
    if (!off && !net.online && dt > 0) {
      fx.moteT += dt
      while (fx.moteT > 0.06) {
        fx.moteT -= 0.06
        const a = Math.random() * Math.PI * 2, r = R + 0.6 + Math.random() * 2.5
        fx.pos.set(ORIGIN.x + Math.sin(a) * r, Math.random() * 2, ORIGIN.z + Math.cos(a) * r)
        fx.vel.set(0, 1.2 + Math.random() * 1.5, 0)
        emit(fx.pos, fx.vel, 2.5, FX_COLORS.virus, 0.1, 0.2)
      }
    }
  })

  // Wall colliders: a ring of boxes with a gap at the doorway, plus a lintel over it.
  const walls = useMemo(() => {
    const n = 16, rm = R - WALL / 2, half = rm * Math.sin(Math.PI / n) * 1.05
    const out: { pos: [number, number, number]; rot: number; half: [number, number, number] }[] = []
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < DA) continue
      out.push({ pos: [Math.sin(a) * rm, H / 2, Math.cos(a) * rm], rot: a, half: [half, H / 2, WALL / 2 + 0.1] })
    }
    out.push({ pos: [0, DH + (H - DH) / 2, rm], rot: 0, half: [R * Math.sin(DA) + 0.2, (H - DH) / 2, WALL / 2 + 0.1] })
    return out
  }, [])

  // Outer light channels, skipping the doorway; they follow the taper.
  const channels = useMemo(() => {
    const out: number[] = []
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > DA + 0.15) out.push(a)
    }
    return out
  }, [])
  // Interior ribs, skipping the doorway.
  const ribs = useMemo(() => {
    const out: number[] = []
    for (let i = 0; i < 14; i++) {
      const a = ((i + 0.5) / 14) * Math.PI * 2
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > DA + 0.12) out.push(a)
    }
    return out
  }, [])
  const taper = Math.atan((R - TOP_R) / (H - DH))
  const radiusAt = (y: number) => (y <= DH ? R : R - ((y - DH) / (H - DH)) * (R - TOP_R))

  return (
    <group ref={root} position={TOWER.position}>
      <RigidBody type="fixed" colliders={false}>
        {walls.map((w, i) => <CuboidCollider key={i} args={w.half} position={w.pos} rotation={[0, w.rot, 0]} />)}
      </RigidBody>

      {/* ---- Outside: pale monolith with a doorway facing the spawn ---- */}
      <mesh position={[0, DH / 2, 0]}>
        <cylinderGeometry args={[R, R, DH, 64, 1, true, DA, ARC]} />
        <meshStandardMaterial color="#d3d9de" roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh position={[0, DH + (H - DH) / 2, 0]}>
        <cylinderGeometry args={[TOP_R, R, H - DH, 64, 1, true]} />
        <meshStandardMaterial color="#d3d9de" roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh position={[0, H, 0]} scale={[1, 0.45, 1]}>
        <sphereGeometry args={[TOP_R, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#d3d9de" roughness={0.35} metalness={0.1} />
      </mesh>
      {/* Door jambs (wall thickness) + glowing frame */}
      {[-1, 1].map((s) => (
        <group key={s} rotation={[0, s * DA, 0]}>
          <mesh position={[0, DH / 2, R - WALL / 2]}><boxGeometry args={[0.06, DH, WALL]} /><meshStandardMaterial color="#aab3ba" roughness={0.4} /></mesh>
          <mesh position={[0, DH / 2, R + 0.01]} material={glow}><boxGeometry args={[0.07, DH, 0.03]} /></mesh>
        </group>
      ))}
      <mesh position={[0, DH, R * Math.cos(DA) + 0.05]} material={glow}><boxGeometry args={[2 * R * Math.sin(DA) + 0.1, 0.07, 0.03]} /></mesh>

      {/* Vertical light channels and horizontal bands */}
      {channels.map((a) => {
        const y = DH + (H - DH) / 2
        return (
          <group key={a} rotation={[0, a, 0]}>
            <mesh position={[0, y, radiusAt(y) + 0.02]} rotation={[-taper, 0, 0]} material={glow}><boxGeometry args={[0.07, H - DH - 1.5, 0.03]} /></mesh>
          </group>
        )
      })}
      {[DH + 0.4, 12, 20, 26].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={glow}>
          <torusGeometry args={[radiusAt(y) + 0.02, 0.035, 4, 96]} />
        </mesh>
      ))}

      {/* Corruption aura */}
      <mesh position={[0, (H + 4) / 2, 0]} material={aura}>
        <cylinderGeometry args={[TOP_R + 1.2, R + 1.0, H + 4, 64, 1, true]} />
      </mesh>

      {/* Ground rings around the base */}
      {[9, 12, 16].map((r, i) => (
        <mesh key={r} position={[0, 0.05 + i * 0.01, 0]} rotation={[-Math.PI / 2, 0, i * 0.3]} material={groundGlow}>
          <ringGeometry args={[r - 0.12, r, 64]} />
        </mesh>
      ))}

      {/* Sky beam: visible from anywhere in the forest */}
      <mesh position={[0, H + 62, 0]}>
        <cylinderGeometry args={[0.6, 1.4, 120, 16, 1, true]} />
        <meshBasicMaterial ref={beam} toneMapped={false} transparent opacity={0.16} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} fog={false} />
      </mesh>
      <pointLight ref={lightTop} position={[0, H + 3, 0]} intensity={400} distance={70} />

      {/* ---- Inside: glyph-covered chamber, floor rings, central plate + console ---- */}
      <mesh position={[0, DH / 2, 0]} material={glyphMat}>
        <cylinderGeometry args={[RI, RI, DH, 64, 1, true, DA, ARC]} />
      </mesh>
      <mesh position={[0, DH + (CH - DH) / 2, 0]} material={glyphMatHigh}>
        <cylinderGeometry args={[RI, RI, CH - DH, 64, 1, true]} />
      </mesh>
      {/* The shaft above the chamber fades into darkness */}
      <mesh position={[0, CH + (H - CH) / 2, 0]}>
        <cylinderGeometry args={[TOP_R - WALL, RI, H - CH, 64, 1, true]} />
        <meshBasicMaterial color="#010204" side={THREE.BackSide} />
      </mesh>
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[RI, 64]} />
        <meshStandardMaterial color="#0a0e13" roughness={0.3} metalness={0.6} />
      </mesh>
      {[plateRadius, 2.4, 3.3].map((r) => (
        <mesh key={r} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glow}>
          <ringGeometry args={[r - 0.04, r, 64]} />
        </mesh>
      ))}
      {/* Spokes on the plate */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, (i / 6) * Math.PI * 2]} material={glow}>
          <planeGeometry args={[0.04, plateRadius * 2 - 0.3]} />
        </mesh>
      ))}
      {/* Circuit traces across the floor */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} material={circuitMat}>
        <circleGeometry args={[RI, 64]} />
      </mesh>
      {/* Progress arc: fills around the plate while E is held */}
      <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={progressGeo} material={progressMat} />
      {/* Glow seam where floor meets wall, open at the doorway */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glow}>
        <ringGeometry args={[RI - 0.06, RI, 64, 1, Math.PI * 1.5 + DA, Math.PI * 2 - DA * 2]} />
      </mesh>
      {/* Wall ribs with a light strip each, and bands above the doorway and at the chamber top */}
      {ribs.map((a) => (
        <group key={a} rotation={[0, a, 0]}>
          <mesh position={[0, CH / 2, RI - 0.1]} material={ribMat}><boxGeometry args={[0.28, CH, 0.2]} /></mesh>
          <mesh position={[0, CH / 2, RI - 0.21]} material={glow}><boxGeometry args={[0.04, CH - 0.6, 0.02]} /></mesh>
        </group>
      ))}
      {[DH + 0.25, CH - 0.15].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={glow}>
          <torusGeometry args={[RI - 0.22, 0.03, 4, 96]} />
        </mesh>
      ))}
      {/* Holographic data column rising from the plate */}
      <mesh position={[0, CH / 2, 0]} material={columnMat}>
        <cylinderGeometry args={[plateRadius, plateRadius, CH, 48, 1, true]} />
      </mesh>
      <group ref={consoleRings} position={[0, 1.5, 0]}>
        {[0.85, 0.62, 0.4].map((r) => (
          <mesh key={r} material={glow}><torusGeometry args={[r, 0.02, 6, 64]} /></mesh>
        ))}
        <mesh material={glow}><octahedronGeometry args={[0.14, 0]} /></mesh>
      </group>
      <pointLight ref={lightIn} position={[0, 3, 0]} intensity={40} distance={14} />
    </group>
  )
}
