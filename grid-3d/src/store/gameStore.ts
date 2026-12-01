import { create } from 'zustand'
import { CHARACTERS, type CharacterId } from '../game/config'

// Only low-frequency UI state lives here. Per-frame data (positions,
// velocities, timers) lives in game/runtime.ts; the player loop pushes a
// throttled snapshot here (~10Hz) via syncHud, and only if something changed.

export type Phase = 'menu' | 'playing' | 'paused' | 'gameover'
export type Quality = 'high' | 'low'
export type AbilityId = 'katana' | 'sprint' | 'triplicate' | 'darts' | 'shield'

export interface AbilityHud {
  active: boolean
  cooldown: number // 0..1 fraction remaining
  label: string
}

export interface HudSync {
  energy: number
  sprinting: boolean
  abilities: Partial<Record<AbilityId, AbilityHud>>
}

interface Mission {
  title: string
  objective: string
  complete: boolean
}

/** Tower deactivation prompt, synced from the tower's frame loop (~10Hz, only on change). */
export interface TowerPrompt {
  visible: boolean
  progress: number // 0..1
}

interface GameState extends HudSync {
  phase: Phase
  character: CharacterId
  setCharacter: (c: CharacterId) => void
  quality: Quality
  runId: number // bump to remount the world/player on restart
  health: number
  maxHealth: number
  maxEnergy: number
  kills: number
  hitAt: number // timestamp of last damage taken, drives the HUD flash
  sector: string
  mission: Mission
  towerPrompt: TowerPrompt
  setObjective: (objective: string) => void
  setTowerPrompt: (p: TowerPrompt) => void
  setPhase: (phase: Phase) => void
  toggleQuality: () => void
  completeMission: () => void
  damage: (amount: number) => void
  addKill: () => void
  syncHud: (hud: HudSync) => void
  restart: () => void
}

const firstMission = (): Mission => ({
  title: 'Signal Trace',
  objective: 'Find the corrupted tower at the heart of the Digital Forest',
  complete: false,
})

const ready = (): AbilityHud => ({ active: false, cooldown: 0, label: 'READY' })
const freshRun = (character: CharacterId) => ({
  health: 100,
  energy: 100,
  kills: 0,
  hitAt: 0,
  sprinting: false,
  abilities: Object.fromEntries(CHARACTERS[character].slots.map(([id]) => [id, ready()])),
  mission: firstMission(),
  towerPrompt: { visible: false, progress: 0 },
})

export const useGameStore = create<GameState>()((set, get) => ({
  phase: 'menu',
  character: 'kaito',
  setCharacter: (character) => set({ character, ...freshRun(character) }),
  quality: 'high',
  runId: 0,
  maxHealth: 100,
  maxEnergy: 100,
  sector: 'Digital Forest',
  ...freshRun('kaito'),

  setPhase: (phase) => set({ phase }),
  toggleQuality: () => set((s) => ({ quality: s.quality === 'high' ? 'low' : 'high' })),
  completeMission: () =>
    set((s) => ({ mission: { ...s.mission, objective: 'Tower deactivated. Sector freed.', complete: true } })),
  setObjective: (objective) => set((s) => (s.mission.objective === objective ? s : { mission: { ...s.mission, objective } })),
  setTowerPrompt: (p) => {
    const cur = get().towerPrompt
    if (cur.visible !== p.visible || cur.progress !== p.progress) set({ towerPrompt: p })
  },
  damage: (amount) =>
    set((s) => {
      if (s.phase !== 'playing') return s
      const health = Math.max(0, s.health - amount)
      return { health, hitAt: performance.now(), phase: health === 0 ? 'gameover' : s.phase }
    }),
  addKill: () => set((s) => ({ kills: s.kills + 1 })),
  syncHud: (hud) => {
    const s = get()
    const same = s.energy === hud.energy && s.sprinting === hud.sprinting && JSON.stringify(s.abilities) === JSON.stringify(hud.abilities)
    if (!same) set(hud)
  },
  restart: () => set((s) => ({ ...freshRun(s.character), runId: s.runId + 1, phase: 'playing' })),
}))
