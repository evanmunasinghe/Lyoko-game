import { useGameStore } from '../store/gameStore'
import { CHARACTERS } from '../game/config'
import { isTouch } from '../input/touch'

const MOVE: (readonly [string, string])[] = [
  ['W A S D', 'Move'],
  ['Space', 'Jump'],
  ['Mouse', 'Rotate camera'],
]
const AFTER: (readonly [string, string])[] = [
  ['E (hold)', 'Deactivate tower'],
  ['Esc', 'Release mouse / pause'],
]

const TOUCH: (readonly [string, string])[] = [
  ['Left thumb', 'Drag anywhere on the left to move'],
  ['Right thumb', 'Drag on the right to look'],
  ['Buttons', 'Attack, abilities and jump'],
  ['Capture', 'Hold on the tower plate'],
  ['❚❚', 'Pause'],
]

export function ControlsList() {
  const character = useGameStore((s) => s.character)
  if (isTouch) return <ul className="controls">{TOUCH.map(([key, action]) => <li key={key}><kbd>{key}</kbd><span>{action}</span></li>)}</ul>
  return (
    <ul className="controls">
      {[...MOVE, ...CHARACTERS[character].controls, ...AFTER].map(([key, action]) => (
        <li key={key}><kbd>{key}</kbd><span>{action}</span></li>
      ))}
    </ul>
  )
}
