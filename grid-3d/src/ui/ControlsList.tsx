const CONTROLS: [string, string][] = [
  ['W A S D', 'Move'],
  ['Space', 'Jump'],
  ['Mouse', 'Rotate camera'],
  ['Left click', 'Katana (click again to combo)'],
  ['Right click', 'Dodge'],
  ['Shift', 'Supersprint (toggle)'],
  ['Q', 'Triplicate'],
  ['E (hold)', 'Deactivate tower'],
  ['Esc', 'Release mouse / pause'],
]

export function ControlsList() {
  return (
    <ul className="controls">
      {CONTROLS.map(([key, action]) => (
        <li key={key}><kbd>{key}</kbd><span>{action}</span></li>
      ))}
    </ul>
  )
}
