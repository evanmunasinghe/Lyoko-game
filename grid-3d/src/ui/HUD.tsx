import { useGameStore, type AbilityId } from '../store/gameStore'
import { CHARACTERS } from '../game/config'
import { net } from '../net/net'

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
function Scoreboard() {
  const roster = useGameStore((s) => s.roster)
  const feed = useGameStore((s) => s.feed)
  const sorted = [...roster].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
  return (
    <section className="panel hud__mission">
      <div className="panel__title">ARENA · {roster.length}/10 online</div>
      <table className="scoreboard">
        <thead><tr><th>Player</th><th>K</th><th>D</th></tr></thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id} className={p.id === net.id ? 'is-me' : ''}><td>{p.name}</td><td>{p.kills}</td><td>{p.deaths}</td></tr>
          ))}
        </tbody>
      </table>
      {feed.map((f) => <div key={f.id} className="killfeed">{f.text}</div>)}
    </section>
  )
}

/** Center-screen prompt while standing on the tower's core plate. */
function TowerPrompt() {
  const { visible, progress } = useGameStore((s) => s.towerPrompt)
  if (!visible) return null
  return (
    <div className="panel tower-prompt">
      <div className="panel__title">Tower core</div>
      <p>Hold <kbd>E</kbd> to deactivate</p>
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
      <div className="crosshair" />
    </div>
  )
}
