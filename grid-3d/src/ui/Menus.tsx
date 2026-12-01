import { useGameStore } from '../store/gameStore'
import { useEffect } from 'react'
import { lockPointer, unlockPointer } from '../input/pointerLock'
import { ControlsList } from './ControlsList'
import { CHARACTERS, type CharacterId } from '../game/config'

function CharacterSelect() {
  const character = useGameStore((s) => s.character)
  const setCharacter = useGameStore((s) => s.setCharacter)
  return (
    <div className="char-select">
      {(Object.keys(CHARACTERS) as CharacterId[]).map((id) => {
        const c = CHARACTERS[id]
        return (
          <button key={id} className={`char-card char-card--${id} ${character === id ? 'is-selected' : ''}`} onClick={() => setCharacter(id)}>
            <b>{c.name}</b>
            <small>{c.title}</small>
            <ul>{c.blurb.map((l) => <li key={l}>{l}</li>)}</ul>
          </button>
        )
      })}
    </div>
  )
}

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
        <CharacterSelect />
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
  const name = CHARACTERS[useGameStore((s) => s.character)].name
  useEffect(unlockPointer, [])
  const retry = () => { restart(); lockPointer() }

  return (
    <div className="overlay overlay--danger">
      <div className="panel menu">
        <h1 className="menu__danger">SIGNAL LOST</h1>
        <p className="menu__tag">{name}'s life points hit zero. Drones purged: {kills}</p>
        <button className="btn" onClick={retry} autoFocus>Re-enter sector</button>
        <button className="btn btn--ghost" onClick={() => setPhase('menu')}>Main menu</button>
      </div>
    </div>
  )
}
