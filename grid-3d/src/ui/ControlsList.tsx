import { useGameStore } from '../store/gameStore'
import { CHARACTERS } from '../game/config'

const MOVE: (readonly [string, string])[] = [
  ['W A S D', 'Move'],
  ['Space', 'Jump'],
  ['Mouse', 'Rotate camera'],
]
const AFTER: (readonly [string, string])[] = [
  ['E (hold)', 'Deactivate tower'],
  ['Esc', 'Release mouse / pause'],
]

export function ControlsList() {
  const character = useGameStore((s) => s.character)
  return (
    <ul className="controls">
      {[...MOVE, ...CHARACTERS[character].controls, ...AFTER].map(([key, action]) => (
        <li key={key}><kbd>{key}</kbd><span>{action}</span></li>
      ))}
    </ul>
  )
}
