import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'

// Floating damage numbers: a fixed pool of labels reused round-robin (no React state per hit).

const POOL = 8
const LIFE = 0.8 // seconds
const slots = Array.from({ length: POOL }, () => ({ pos: new THREE.Vector3(), text: '', age: LIFE, drift: 0 }))
let cursor = 0

export function spawnDamageNumber(pos: THREE.Vector3, amount: number): void {
  const s = slots[cursor]
  cursor = (cursor + 1) % POOL
  s.pos.set(pos.x, pos.y + 1.2, pos.z)
  s.text = String(Math.round(amount))
  s.age = 0
  s.drift = (Math.random() - 0.5) * 0.6
}

function Label({ i }: { i: number }) {
  const group = useRef<THREE.Group>(null)
  const el = useRef<HTMLDivElement>(null)
  useFrame((_, dt) => {
    const s = slots[i]
    s.age += dt
    const g = group.current, d = el.current
    if (!g || !d) return
    const live = s.age < LIFE
    g.visible = live
    if (!live) { d.style.opacity = '0'; return }
    const k = s.age / LIFE
    g.position.set(s.pos.x + s.drift * k, s.pos.y + k * 0.9, s.pos.z)
    if (d.textContent !== s.text) d.textContent = s.text
    d.style.opacity = String(1 - k * k)
  })
  return (
    <group ref={group}>
      <Html center className="dmg-number" zIndexRange={[20, 0]}><div ref={el} /></Html>
    </group>
  )
}

export function DamageNumbers() {
  return <>{slots.map((_, i) => <Label key={i} i={i} />)}</>
}
