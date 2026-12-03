import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useGameStore } from '../store/gameStore'
import { CHARACTERS } from '../game/config'
import { addLook } from '../input/useMouseLook'
import { press } from '../input/touch'

// Phone controls: left half = floating joystick (→ WASD), right half = drag to look,
// buttons = the character's abilities (→ the same mouse/key codes desktop uses).

const CODE: Record<string, string> = { LMB: 'Mouse0', RMB: 'Mouse2', Q: 'KeyQ', Shift: 'ShiftLeft', Space: 'Space' }
const STICK = 56 // px of travel for a full push
const DEAD = 12
const DIAG = 0.38 // sin(22.5°): 8-way sectors

export function TouchControls() {
  const character = useGameStore((s) => s.character)
  const setPhase = useGameStore((s) => s.setPhase)
  const tower = useGameStore((s) => s.towerPrompt.visible)
  const root = useRef<HTMLDivElement>(null)
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const st = useRef({ stickId: -1, lookId: -1, ox: 0, oy: 0, lx: 0, ly: 0, held: new Set<string>() })

  const setMove = (codes: string[]) => {
    const held = st.current.held
    for (const c of held) if (!codes.includes(c)) { press(c, false); held.delete(c) }
    for (const c of codes) if (!held.has(c)) { press(c, true); held.add(c) }
  }

  // Block the browser's emulated mouse events (they'd count as attacks), scrolling and zoom.
  useEffect(() => {
    const el = root.current!
    const stop = (e: TouchEvent) => e.preventDefault()
    el.addEventListener('touchstart', stop, { passive: false })
    return () => {
      el.removeEventListener('touchstart', stop)
      window.dispatchEvent(new Event('blur')) // unmount mid-press (pause/death): useKeyboard drops all held keys
    }
  }, [])

  const down = (e: RPointerEvent) => {
    const s = st.current
    if (e.clientX < innerWidth / 2 && s.stickId < 0) {
      s.stickId = e.pointerId; s.ox = e.clientX; s.oy = e.clientY
      setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
    } else if (s.lookId < 0) {
      s.lookId = e.pointerId; s.lx = e.clientX; s.ly = e.clientY
    }
  }
  const move = (e: RPointerEvent) => {
    const s = st.current
    if (e.pointerId === s.stickId) {
      let dx = e.clientX - s.ox, dy = e.clientY - s.oy
      const d = Math.hypot(dx, dy)
      if (d > STICK) { dx *= STICK / d; dy *= STICK / d }
      setStick({ x: s.ox, y: s.oy, dx, dy })
      const codes: string[] = []
      if (d > DEAD) {
        const nx = dx / d, ny = dy / d
        if (ny < -DIAG) codes.push('KeyW')
        if (ny > DIAG) codes.push('KeyS')
        if (nx < -DIAG) codes.push('KeyA')
        if (nx > DIAG) codes.push('KeyD')
      }
      setMove(codes)
    } else if (e.pointerId === s.lookId) {
      addLook(e.clientX - s.lx, e.clientY - s.ly)
      s.lx = e.clientX; s.ly = e.clientY
    }
  }
  const up = (e: RPointerEvent) => {
    const s = st.current
    if (e.pointerId === s.stickId) { s.stickId = -1; setStick(null); setMove([]) }
    if (e.pointerId === s.lookId) s.lookId = -1
  }

  const slots = CHARACTERS[character].slots
  const buttons: [string, string][] = slots.map(([, key, name]) => [CODE[key], name])
  if (!slots.some(([, key]) => key === 'Shift')) buttons.push(['ShiftLeft', 'Sprint'])
  if (!slots.some(([, key]) => key === 'Space')) buttons.push(['Space', 'Jump']) // Nethmi's Wings button jumps too
  if (tower) buttons.push(['KeyE', 'Capture'])

  const hold = (code: string) => ({
    onPointerDown: (e: RPointerEvent) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); press(code, true) },
    onPointerUp: () => press(code, false),
    onPointerCancel: () => press(code, false),
  })

  return (
    <div ref={root} className="touch" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {stick && (
        <div className="touch__stick" style={{ left: stick.x, top: stick.y }}>
          <i style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
        </div>
      )}
      <div className="touch__buttons">
        {buttons.map(([code, name], i) => (
          <button key={code} className={`touch__btn touch__btn--${i === 0 ? 'main' : code === 'Space' ? 'jump' : 'alt'}`} {...hold(code)}>{name}</button>
        ))}
      </div>
      <button className="touch__pause" onPointerDown={(e) => { e.stopPropagation(); setPhase('paused') }} aria-label="Pause">❚❚</button>
    </div>
  )
}
