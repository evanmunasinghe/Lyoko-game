import { useGameStore } from '../store/gameStore'
import { useEffect, useState, type FormEvent } from 'react'
import { lockPointer, unlockPointer } from '../input/pointerLock'
import { goFullscreen, isTouch, toggleFullscreen } from '../input/touch'
import { ControlsList } from './ControlsList'
import { CHARACTERS, PVP, TEAMS, type CharacterId } from '../game/config'
import { connect, hostCommand, net, send } from '../net/net'
import { clock, useSecondTick } from './HUD'

const IDS = Object.keys(CHARACTERS) as CharacterId[]

/** `hotkeys`: number keys 1-3 pick too (the death screens keep the mouse locked to the game). */
function CharacterSelect({ hotkeys = false }: { hotkeys?: boolean }) {
  const character = useGameStore((s) => s.character)
  const setCharacter = useGameStore((s) => s.setCharacter)
  const pick = (id: CharacterId) => {
    if (id === useGameStore.getState().character) return
    setCharacter(id)
    if (net.online) send({ t: 'character', character: id }) // switching between lives
  }
  useEffect(() => {
    if (!hotkeys) return
    const onKey = (e: KeyboardEvent) => { const id = IDS[Number(e.key) - 1]; if (id) pick(id) }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [hotkeys])
  return (
    <div className={`char-select ${hotkeys ? 'char-select--compact' : ''}`}>
      {IDS.map((id, i) => {
        const c = CHARACTERS[id]
        return (
          <button key={id} className={`char-card char-card--${id} ${character === id ? 'is-selected' : ''}`} onClick={() => pick(id)}>
            <b>{hotkeys && !isTouch && <kbd>{i + 1}</kbd>} {c.name}</b>
            <small>{c.title}</small>
            <ul>{c.blurb.map((l) => <li key={l}>{l}</li>)}</ul>
          </button>
        )
      })}
    </div>
  )
}

function MuteToggle() {
  const muted = useGameStore((s) => s.muted)
  const toggle = useGameStore((s) => s.toggleMute)
  return <button className="btn btn--ghost" onClick={toggle}>Sound: {muted ? 'Off' : 'On'} <small>(M)</small></button>
}

function FullscreenToggle() {
  const [on, setOn] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const sync = () => setOn(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  if (!document.fullscreenEnabled) {
    return isTouch ? <p className="menu__tag">Full screen on iPhone: tap Share, then Add to Home Screen, and open the game from there.</p> : null
  }
  return <button className="btn btn--ghost" onClick={toggleFullscreen}>Full screen: {on ? 'On' : 'Off'}</button>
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

const saved = (key: string) => { try { return localStorage.getItem(key) ?? '' } catch { return '' } }
const save = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* private mode */ } }

/** Join the friends-only PvP room: name + shared password. */
function OnlineJoin() {
  const setPhase = useGameStore((s) => s.setPhase)
  const character = useGameStore((s) => s.character)
  const [name, setName] = useState(() => saved('grid.name'))
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState(() => { const e = net.lastError; net.lastError = ''; return e })
  const join = async (e: FormEvent) => {
    e.preventDefault()
    save('grid.name', name)
    goFullscreen() // must run inside the tap, before the await
    setStatus('Connecting…')
    try {
      await connect(name.trim() || 'Player', character, password)
      setStatus('')
      setPhase('playing')
      lockPointer()
    } catch (err) {
      setStatus((err as Error).message)
    }
  }
  return (
    <form className="online-join" onSubmit={join}>
      <h2>Online PvP · up to 10 friends</h2>
      <input placeholder="Your name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} required aria-label="Your name" />
      <input placeholder="Room password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required aria-label="Room password" />
      <button className="btn" type="submit">Play online</button>
      {status && <p className="online-join__status" role="status">{status}</p>}
    </form>
  )
}

type MenuScreen = 'root' | 'online' | 'settings' | 'controls'

/** Rising embers: pure CSS (see .embers in ui.css). */
const Embers = () => <div className="embers" aria-hidden>{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>

export function MainMenu() {
  const setPhase = useGameStore((s) => s.setPhase)
  const [screen, setScreen] = useState<MenuScreen>('root')
  const start = () => { setPhase('playing'); lockPointer(); goFullscreen() }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setScreen('root') }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const back = <button className="title-menu__back" onClick={() => setScreen('root')}>‹ Back</button>

  return (
    <div className="overlay title-screen">
      <Embers />
      <header className="title-screen__brand">
        <h1 className="title"><span>Curse of the</span>Hungry</h1>
        <p className="title-screen__tag">Something starves in the Digital Forest. Find the corrupted tower and silence it.</p>
      </header>

      <nav className="title-menu">
        {screen === 'root' && (
          <>
            <button onClick={start} autoFocus>Play solo</button>
            <button onClick={() => setScreen('online')}>Play online</button>
            <button onClick={() => setScreen('settings')}>Settings</button>
            <button onClick={() => setScreen('controls')}>Controls</button>
          </>
        )}
        {screen === 'online' && <div className="title-menu__sub">{back}<OnlineJoin /></div>}
        {screen === 'settings' && <div className="title-menu__sub">{back}<h2>Settings</h2><QualityToggle /><MuteToggle /><FullscreenToggle /></div>}
        {screen === 'controls' && <div className="title-menu__sub">{back}<h2>Controls</h2><ControlsList /></div>}
      </nav>

      <div className="title-screen__chars"><CharacterSelect /></div>
    </div>
  )
}

/** Room owner only: game mode, match length, teams, restart/end, remove players. */
function HostPanel() {
  const roster = useGameStore((s) => s.roster)
  const settings = useGameStore((s) => s.roomSettings)
  const match = useGameStore((s) => s.match)
  const teams = match?.mode === 'teams'
  const modes = [['auto', 'Auto'], ['ffa', 'Free-for-all'], ['teams', 'Red vs Blue']] as const
  const lengths = [[0, 'Default'], [3, '3 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']] as const
  return (
    <section className="host-panel">
      <h2>♛ Host controls</h2>
      <div className="host-row">
        <span>Mode</span>
        <div className="seg">{modes.map(([v, l]) => (
          <button key={v} className={settings.mode === v ? 'is-on' : ''} onClick={() => hostCommand('settings', { mode: v })}>{l}</button>
        ))}</div>
      </div>
      <div className="host-row">
        <span>Length</span>
        <div className="seg">{lengths.map(([v, l]) => (
          <button key={v} className={settings.minutes === v ? 'is-on' : ''} onClick={() => hostCommand('settings', { minutes: v })}>{l}</button>
        ))}</div>
      </div>
      <small className="host-note">Mode and length apply from the next match. Now playing: {teams ? 'Red vs Blue' : 'free-for-all'}.</small>
      <div className="host-actions">
        <button className="btn" onClick={() => hostCommand('restart')}>Start new match now</button>
        <button className="btn btn--ghost" onClick={() => hostCommand('end')}>End match</button>
        {teams && <button className="btn btn--ghost" onClick={() => hostCommand('shuffle')}>Shuffle teams</button>}
      </div>
      <h2>Players</h2>
      <ul className="host-players">
        {roster.map((p) => (
          <li key={p.id}>
            <span>{p.id === net.id ? '♛ ' : ''}{p.name} <small>{CHARACTERS[p.character].name}</small></span>
            {teams && TEAMS.names.map((n, t) => (
              <button key={n} className={`team-btn ${p.team === t ? 'is-on' : ''}`} style={{ ['--c' as string]: TEAMS.colors[t] }} onClick={() => hostCommand('team', { id: p.id, team: t })}>{n}</button>
            ))}
            {p.id !== net.id && <button className="team-btn kick" onClick={() => hostCommand('kick', { id: p.id })}>Remove</button>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PauseMenu() {
  const setPhase = useGameStore((s) => s.setPhase)
  const restart = useGameStore((s) => s.restart)
  const resume = () => { setPhase('playing'); lockPointer() }
  const restartRun = () => { restart(); lockPointer() }
  const online = useGameStore((s) => s.online)
  const isHost = useGameStore((s) => s.online && s.ownerId === net.id)

  return (
    <div className="overlay">
      <div className={`panel menu ${isHost ? 'menu--wide' : ''}`}>
        <h1>PAUSED</h1>
        {online && <p className="menu__tag">Online: the match keeps running while you're paused.</p>}
        <button className="btn" onClick={resume} autoFocus>Resume</button>
        {!online && <button className="btn btn--ghost" onClick={restartRun}>Restart sector</button>}
        {isHost && <HostPanel />}
        <QualityToggle />
        <MuteToggle />
        <FullscreenToggle />
        <button className="btn btn--ghost" onClick={() => setPhase('menu')}>Main menu</button>
        <h2>Controls</h2>
        <ControlsList />
      </div>
    </div>
  )
}

/** Online match over: winner and final table until the server starts the next match (pointer stays locked). */
export function MatchEndOverlay() {
  const match = useGameStore((s) => s.match)
  const now = useSecondTick()
  if (!match) return null
  const myTeam = match.standings.find((p) => p.id === net.id)?.team ?? -1
  const won = match.mode === 'teams' ? match.winnerTeam === myTeam : match.standings[0]?.id === net.id
  return (
    <div className={`overlay ${won ? '' : 'overlay--danger'}`}>
      <div className="panel menu">
        <h1 className={won ? '' : 'menu__danger'}>{won ? 'VICTORY' : 'MATCH OVER'}</h1>
        <p className="menu__tag">{match.winner ? `${match.winner} wins` : 'No winner'}{match.nextAt ? ` · next match in ${clock(match.nextAt - now)}` : ''}</p>
        <table className="scoreboard">
          <thead><tr><th>Player</th><th>PTS</th><th>K</th><th>D</th></tr></thead>
          <tbody>
            {match.standings.map((p) => (
              <tr key={p.id} className={p.id === net.id ? 'is-me' : ''}><td>{p.name}</td><td>{p.points}</td><td>{p.kills}</td><td>{p.deaths}</td></tr>
            ))}
          </tbody>
        </table>
        <h2>Fighter for the next match{isTouch ? '' : ': press 1 · 2 · 3'}</h2>
        <CharacterSelect hotkeys />
      </div>
    </div>
  )
}

/** Online death: no menu, just a short countdown and back in (pointer stays locked). */
export function RespawnOverlay() {
  const restart = useGameStore((s) => s.restart)
  const killedBy = useGameStore((s) => s.killedBy)
  useEffect(() => {
    const t = setTimeout(restart, PVP.respawn * 1000)
    return () => clearTimeout(t)
  }, [restart])
  return (
    <div className="overlay overlay--danger">
      <div className="panel menu">
        <h1 className="menu__danger">ELIMINATED</h1>
        <p className="menu__tag">by {killedBy || 'the grid'} · respawning in {PVP.respawn}s</p>
        <h2>{isTouch ? 'Switch fighter' : 'Switch fighter: press 1 · 2 · 3'}</h2>
        <CharacterSelect hotkeys />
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
