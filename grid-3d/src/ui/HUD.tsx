import { useEffect, useState } from 'react'
import { useGameStore, type AbilityId } from '../store/gameStore'
import { BOSS, BOUNTY, CHARACTERS, EVENTS, PVP, RELICS, TEAMS } from '../game/config'
import { net } from '../net/net'
import { isTouch } from '../input/touch'
import { activeBuff, runtime, screenAngle } from '../game/runtime'
import { zoneState } from '../world/CursedZone'

function Meter({ label, value, max, variant }: { label: string; value: number; max: number; variant: 'health' | 'energy' }) {
  return (
    <div className={`meter meter--${variant}`}>
      <div className="meter__label"><span>{label}</span><span>{Math.round(value)}/{max}</span></div>
      <div className="meter__track"><div className="meter__fill" style={{ width: `${(value / max) * 100}%` }} /></div>
    </div>
  )
}

function AbilitySlot({ id, keyLabel, name }: { id: AbilityId; keyLabel: string; name: string }) {
  const a = useGameStore((s) => s.abilities[id])
  if (!a) return null
  const cls = a.active ? 'is-active' : a.cooldown > 0 ? 'is-cooling' : a.label === 'READY' ? 'is-ready' : 'is-blocked'
  return (
    <div className={`ability ${cls}`}>
      <div className="ability__cd" style={{ height: `${a.cooldown * 100}%` }} />
      <kbd>{keyLabel}</kbd>
      <span>{name}</span>
      <small>{a.label}</small>
    </div>
  )
}

/** Online: K/D for everyone in the room plus the latest kills. */
/** Re-render every `ms` (default 1s), for countdowns and polled runtime state. */
export function useSecondTick(ms = 1000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(iv)
  }, [ms])
  return now
}

/** Online extras: active relic timer, cursed zone compass, and the hunted warning. */
function OnlineStatus() {
  useSecondTick(250)
  const me = useGameStore((s) => s.roster.find((p) => p.id === net.id))
  const match = useGameStore((s) => s.match)
  const event = useGameStore((s) => s.event)
  const now = Date.now()
  const ev = event && now < event.endAt ? EVENTS[event.kind] : null
  const buff = activeBuff()
  const z = zoneState, p = runtime.player.pos
  const dist = Math.hypot(z.x - p.x, z.z - p.z)
  const arrow = screenAngle(Math.atan2(z.x - p.x, z.z - p.z))
  return (
    <div className="hud__online">
      {ev && event && (
        <>
          {now - event.startAt < 4000 && <div key={event.startAt} className="event-banner" style={{ ['--c' as string]: ev.color }}><b>{ev.name}</b><span>{ev.blurb}</span></div>}
          <div className="event-chip" style={{ ['--c' as string]: ev.color }}>{ev.name} · {clock(event.endAt - now)}</div>
          {event.kind === 'boss' && net.bossHp > 0 && (
            <div className="boss-bar"><small>The Hungry One</small><div><i style={{ width: `${(net.bossHp / BOSS.hp) * 100}%` }} /></div></div>
          )}
        </>
      )}
      {match && !match.over && (
        <div className={`zone-chip zone-chip--${z.status}`}>
          <i className="zone-chip__arrow" style={{ transform: `rotate(${arrow}deg)` }}>▲</i>
          <span>
            <b>Cursed zone</b> · {z.status === 'mine' ? `holding ${Math.round(z.progress * 100)}%` : z.status === 'contested' ? 'contested!' : `${Math.round(dist)} m`}
            <small>moves in {clock(z.movesIn)}</small>
          </span>
        </div>
      )}
      {buff && runtime.buff && (
        <div className="buff-chip" style={{ ['--c' as string]: RELICS.kinds[buff].color }}>
          {RELICS.kinds[buff].name} <b>{Math.ceil((runtime.buff.until - performance.now()) / 1000)}s</b>
        </div>
      )}
      {performance.now() < runtime.player.blind.until && <div className="blind-overlay" key={runtime.player.blind.until} />}
      {performance.now() < runtime.player.charm.until && <div className="hunted-banner charmed-banner">♥ CHARMED · you can't attack</div>}
      {me && me.streak >= BOUNTY.streak && <div className="hunted-banner">☠ YOU ARE HUNTED · {me.streak} streak · bounty +{BOUNTY.points}</div>}
    </div>
  )
}

export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Scoreboard() {
  const roster = useGameStore((s) => s.roster)
  const feed = useGameStore((s) => s.feed)
  const match = useGameStore((s) => s.match)
  const now = useSecondTick()
  const teams = match?.mode === 'teams'
  const sorted = [...roster].sort((a, b) => (teams ? a.team - b.team : 0) || b.points - a.points || b.kills - a.kills || a.deaths - b.deaths)
  const myTeam = roster.find((p) => p.id === net.id)?.team ?? -1
  const ownerId = useGameStore((s) => s.ownerId)
  return (
    <section className="panel hud__mission">
      <div className="panel__title scoreboard__head">
        <span>ARENA · {roster.length}/10</span>
        {match && !match.over && <b className="match-timer">{clock(match.endsAt - now)}</b>}
      </div>
      {teams && match ? (
        <div className="team-score">
          <b style={{ color: TEAMS.colors[0] }}>{TEAMS.names[0]} {match.teamPoints[0]}</b>
          <small>first to {TEAMS.scoreLimit}{myTeam >= 0 ? ` · you: ${TEAMS.names[myTeam]}` : ''}</small>
          <b style={{ color: TEAMS.colors[1] }}>{match.teamPoints[1]} {TEAMS.names[1]}</b>
        </div>
      ) : (
        <p className="scoreboard__goal">First to {PVP.scoreLimit}: kills, bounties, the tower and the cursed zone score</p>
      )}
      <table className="scoreboard">
        <thead><tr><th>Player</th><th>PTS</th><th>K</th><th>D</th></tr></thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id} className={p.id === net.id ? 'is-me' : ''}><td style={teams && p.team >= 0 ? { borderLeft: `3px solid ${TEAMS.colors[p.team]}`, paddingLeft: 6 } : undefined}>{p.id === ownerId && <span className="host-crown" title="Room host">♛ </span>}{p.name}{p.streak >= BOUNTY.streak && <span className="streak"> ☠{p.streak}</span>}</td><td>{p.points}</td><td>{p.kills}</td><td>{p.deaths}</td></tr>
          ))}
        </tbody>
      </table>
      {ownerId === net.id && <div className="killfeed host-hint">You are the host · {isTouch ? 'tap ❚❚' : 'Esc'} for host controls</div>}
      {feed.map((f) => <div key={f.id} className="killfeed">{f.text}</div>)}
    </section>
  )
}

/** Crosshair X on every hit, a bigger red one plus the name on a kill; red arc toward the last attacker. */
function CombatFeedback() {
  const hitMarkAt = useGameStore((s) => s.hitMarkAt)
  const killMarkAt = useGameStore((s) => s.killMarkAt)
  const killName = useGameStore((s) => s.killName)
  const hurtAt = useGameStore((s) => s.hurtAt)
  const hurtAngle = useGameStore((s) => s.hurtAngle)
  const killed = killMarkAt > 0 && killMarkAt >= hitMarkAt
  return (
    <>
      {(hitMarkAt > 0 || killMarkAt > 0) && (
        <div key={Math.max(hitMarkAt, killMarkAt)} className={`hitmark ${killed ? 'hitmark--kill' : ''}`} />
      )}
      {killed && killName && <div key={`k${killMarkAt}`} className="kill-banner">ELIMINATED <b>{killName}</b></div>}
      {hurtAt > 0 && (
        <div key={hurtAt} className="hurt-dir" style={{ transform: `rotate(${hurtAngle}deg)` }}><i /></div>
      )}
    </>
  )
}

/** Center-screen prompt while standing on the tower's core plate. */
function TowerPrompt() {
  const { visible, progress, label } = useGameStore((s) => s.towerPrompt)
  if (!visible) return null
  return (
    <div className="panel tower-prompt">
      <div className="panel__title">Tower core</div>
      {label ? <p>{label}</p> : <p>Hold {isTouch ? <b>Capture</b> : <kbd>E</kbd>} to deactivate</p>}
      <div className="meter__track"><div className="tower-prompt__fill" style={{ width: `${progress * 100}%` }} /></div>
    </div>
  )
}

export function HUD() {
  // Narrow selectors: each piece re-renders only when its value changes (~10Hz max).
  const health = useGameStore((s) => s.health)
  const maxHealth = useGameStore((s) => s.maxHealth)
  const energy = useGameStore((s) => s.energy)
  const maxEnergy = useGameStore((s) => s.maxEnergy)
  const sector = useGameStore((s) => s.sector)
  const mission = useGameStore((s) => s.mission)
  const kills = useGameStore((s) => s.kills)
  const sprinting = useGameStore((s) => s.sprinting)
  const hitAt = useGameStore((s) => s.hitAt)
  const critical = health <= 30
  const ch = CHARACTERS[useGameStore((s) => s.character)]
  const online = useGameStore((s) => s.online)

  return (
    <div className="hud">
      <div className={`speedlines ${sprinting ? 'is-on' : ''}`} />
      {/* key restarts the CSS animation on every hit */}
      {hitAt > 0 && <div key={hitAt} className="damage-flash" />}

      <section className="panel hud__status">
        <div className="hud__name">{ch.name.toUpperCase()} <small>// {ch.title.toUpperCase()}</small></div>
        <div className="hud__state">
          <i className={`dot ${critical ? 'dot--critical' : ''}`} /> {critical ? 'CRITICAL' : 'ONLINE'} · {sector}
        </div>
        <Meter label="LIFE" value={health} max={maxHealth} variant="health" />
        <Meter label="ENERGY" value={energy} max={maxEnergy} variant="energy" />
      </section>

      {online ? <Scoreboard /> : <section className={`panel hud__mission ${mission.complete ? 'is-complete' : ''}`}>
        <div className="panel__title">MISSION · {mission.title}</div>
        <p>{mission.complete ? '✓ ' : '▸ '}{mission.objective}</p>
        <div className="hud__kills">DRONES PURGED <b>{kills}</b></div>
      </section>}

      <section className="hud__abilities">
        {ch.slots.map(([id, key, name]) => <AbilitySlot key={id} id={id} keyLabel={key} name={name} />)}
      </section>

      <TowerPrompt />
      {online && <OnlineStatus />}
      <div className="crosshair" />
      <CombatFeedback />
    </div>
  )
}
