import { useGameStore } from '../store/gameStore'
import { useEffect } from 'react'
import { lockPointer, unlockPointer } from '../input/pointerLock'
import { ControlsList } from './ControlsList'

function QualityToggle() {
  const quality = useGameStore((s) => s.quality)
  const toggle = useGameStore((s) => s.toggleQuality)
  return (
    <button className="btn btn--ghost" onClick={toggle}>
      Graphics: {quality === 'high' ? 'High' : 'Low (faster)'}
    </button>
  )
}

export function MainMenu() {
  const setPhase = useGameStore((s) => s.setPhase)
  const start = () => { setPhase('playing'); lockPointer() }

  return (
    <div className="overlay">
      <div className="panel menu">
        <h1>GRID<span>SAMURAI</span></h1>
        <p className="menu__tag">Enter the Digital Forest. Find the corrupted tower and shut it down.</p>
        <button className="btn" onClick={start} autoFocus>Enter the Grid</button>
        <QualityToggle />
        <h2>Controls</h2>
        <ControlsList />
      </div>
    </div>
  )
}

export function PauseMenu() {
  const setPhase = useGameStore((s) => s.setPhase)
  const restart = useGameStore((s) => s.restart)
  const resume = () => { setPhase('playing'); lockPointer() }
  const restartRun = () => { restart(); lockPointer() }

  return (
    <div className="overlay">
      <div className="panel menu">
        <h1>PAUSED</h1>
        <button className="btn" onClick={resume} autoFocus>Resume</button>
        <button className="btn btn--ghost" onClick={restartRun}>Restart sector</button>
        <QualityToggle />
        <button className="btn btn--ghost" onClick={() => setPhase('menu')}>Main menu</button>
        <h2>Controls</h2>
        <ControlsList />
      </div>
    </div>
  )
}

export function GameOverMenu() {
  const restart = useGameStore((s) => s.restart)
  const setPhase = useGameStore((s) => s.setPhase)
  const kills = useGameStore((s) => s.kills)
  useEffect(unlockPointer, [])
  const retry = () => { restart(); lockPointer() }

  return (
    <div className="overlay overlay--danger">
      <div className="panel menu">
        <h1 className="menu__danger">SIGNAL LOST</h1>
        <p className="menu__tag">Kaito's life points hit zero. Drones purged: {kills}</p>
        <button className="btn" onClick={retry} autoFocus>Re-enter sector</button>
        <button className="btn btn--ghost" onClick={() => setPhase('menu')}>Main menu</button>
      </div>
    </div>
  )
}
