// Tunable gameplay constants. One place to tweak feel.

export const PLAYER = {
  speed: 7, // m/s on foot
  accel: 12, // higher = snappier start/stop
  jump: 7.5, // initial jump velocity
  turnRate: 14, // how fast the model turns to face movement
  capsuleHalfHeight: 0.5,
  capsuleRadius: 0.4,
  groundRay: 1.0, // from capsule center; bottom is at 0.9
} as const

export const CAMERA = {
  distance: 6,
  minDistance: 1.2,
  height: 1.5, // look-at point above the capsule center
  sensitivity: 0.0022,
  minPitch: -0.3,
  maxPitch: 1.2,
  fov: 65,
  sprintFov: 80, // FOV kick while supersprinting
} as const

export const SPAWN = { x: 0, y: 2, z: 10 } as const

/** Online PvP tuning. Health is 100; a full katana combo deals 4 points (1+1+2). */
export const PVP = {
  katanaDamage: 14, // per combo point: 14 / 14 / 28
  dartDamage: 6,
  boltDamage: 10,
  respawn: 3, // seconds
  scoreLimit: 20, // must match the relay's SCORE_LIMIT (worker/index.js)
  spawns: [
    { x: 0, y: 2, z: 10 }, { x: 20, y: 2, z: 0 }, { x: -20, y: 2, z: 0 },
    { x: 15, y: 2, z: -35 }, { x: -15, y: 2, z: -35 }, { x: 0, y: 2, z: -60 },
  ],
} as const

export const TOWER = {
  position: [0, 0, -90] as [number, number, number],
  radius: 4.5, // outer shell
  wall: 0.4, // shell thickness
  height: 30,
  chamberHeight: 12, // interior glyph wall; above it the shaft fades into darkness
  doorAngle: 0.39, // half-width of the doorway, radians around the shell (~3.4 m wide)
  doorHeight: 3.4,
  plateRadius: 1.5, // stand within this of the center to deactivate
  holdTime: 2.5, // seconds holding E
  scoreEvery: 5, // online: seconds of holding the chamber alone per point
} as const

/** Red vs Blue: every other match, when at least 4 are online (decided by the relay). */
export const TEAMS = {
  scoreLimit: 35, // team points; must match the relay's TEAM_SCORE_LIMIT
  names: ['Red', 'Blue'],
  colors: ['#ff3b4e', '#3b8bff'],
} as const

export type EventKind = 'bloodmoon' | 'fog' | 'relicrain' | 'boss'

/** Online map events (the relay picks one every ~90s, lasting 30s). */
export const EVENTS: Record<EventKind, { name: string; blurb: string; color: string }> = {
  bloodmoon: { name: 'Blood Moon', blurb: 'All points are doubled', color: '#ff2a36' },
  fog: { name: 'Fog of the Hungry', blurb: 'Nametags hidden. Ambush them', color: '#9aa8b8' },
  relicrain: { name: 'Relic Rain', blurb: 'Every relic is back', color: '#ffd23a' },
  boss: { name: 'The Hungry One', blurb: 'A beast rises by the tower. Final blow: +5 and full heal', color: '#ff5a2a' },
}

/** The event boss: hovers by the tower, sends out a shockwave every `every` seconds (hp is on the relay). */
export const BOSS = {
  pos: [0, -72] as [number, number],
  hp: 60, // must match the relay's BOSS_HP
  points: 5,
  radius: 1.6, // body radius for hit tests
  scale: 3.2,
  every: 4, windup: 1.2, // shockwave timing (seconds, from the event start)
  waveRange: 9, waveDamage: 22, waveKnock: 14,
}

export type RelicKind = 'rage' | 'ghost' | 'haste' | 'mend'

/** Online power-ups. Slots and respawn are decided by the relay (RELIC_SLOTS must match spots.length). */
export const RELICS = {
  spots: [[30, 15], [-30, 20], [62, -20], [-78, -12], [25, -112], [-32, -118]] as [number, number][],
  pickupRadius: 1.6,
  kinds: {
    rage: { name: 'Bloodrage', color: '#ff2a2a', duration: 12, damage: 1.5 },
    ghost: { name: 'Ghost', color: '#b9a8ff', duration: 10 },
    haste: { name: 'Haste', color: '#ffd23a', duration: 10, speed: 1.4 },
    mend: { name: 'Mend', color: '#3cffb1', duration: 0 },
  } as Record<RelicKind, { name: string; color: string; duration: number; damage?: number; speed?: number }>,
}

/** Kill streaks: at `streak` kills in a row you're hunted; ending it pays `points` extra (match the relay). */
export const BOUNTY = { streak: 3, points: 2 } as const

/** Online: a cursed capture zone that jumps between clearings. Spot = f(match id, time), same for everyone. */
export const ZONE = {
  spots: [[0, -25], [55, 5], [-55, 10], [72, -60], [40, -100], [-60, -105], [0, 40], [-85, -25]] as [number, number][],
  radius: 8,
  moveEvery: 60, // seconds
  scoreEvery: 5, // seconds alone inside per point
}

/** Circular boundary wall around the whole forest (forest ring is centered on the same point, max radius 144). */
export const ARENA = { center: [0, -40] as [number, number], radius: 150, wallHeight: 14 } as const

/** Natural features (seeded scatter keeps trees out of them). */
export const MAP = {
  pond: { x: 38, z: -55, r: 9 },
  grove: { x: -45, z: -50, r: 20 }, // bamboo
  // Clearings for the structures in Structures.tsx: parkour, ruins, two watchtowers, pond bridge ends.
  structures: [
    { x: 38, z: 0, r: 9 }, { x: 56, z: 0, r: 11 }, { x: -40, z: 2, r: 16 }, { x: 60, z: -100, r: 9 }, { x: -60, z: -100, r: 9 },
    { x: 21, z: -55, r: 6 }, { x: 55, z: -55, r: 6 },
  ],
} as const

export const WORLD_SIZE = 165 // half-extent of the ground, centered on ARENA.center: 15 m past the wall

export interface AttackDef {
  duration: number // seconds for the whole move (wind-up → cut → recovery)
  hitStart: number // hit window, as 0..1 of duration
  hitEnd: number
  chainAt: number // the next combo input (buffered) starts the next move from here
  lunge: number // forward step speed (m/s) during the cut
  range: number
  arc: number // cone in front of the attacker
  damage: number
  knock: number // knockback speed on the target
  stun: number // seconds the target is staggered
  hitStop: number // freeze-frame on hit, seconds
  shake: number // camera shake on hit
}

/** 3-hit katana combo: diagonal cut, horizontal cut, overhead finisher. Poses live in KaitoModel. */
export const COMBO: AttackDef[] = [
  { duration: 0.5, hitStart: 0.36, hitEnd: 0.56, chainAt: 0.62, lunge: 4, range: 2.7, arc: Math.PI * 0.7, damage: 1, knock: 6, stun: 0.35, hitStop: 0.06, shake: 0.25 },
  { duration: 0.5, hitStart: 0.36, hitEnd: 0.56, chainAt: 0.62, lunge: 4, range: 2.9, arc: Math.PI * 0.9, damage: 1, knock: 7, stun: 0.35, hitStop: 0.06, shake: 0.3 },
  { duration: 0.75, hitStart: 0.44, hitEnd: 0.62, chainAt: 1, lunge: 7, range: 3.1, arc: Math.PI * 0.55, damage: 2, knock: 14, stun: 0.8, hitStop: 0.12, shake: 0.7 },
]

export const ABILITY = {
  katana: {
    comboWindow: 0.2, // inputs after this point of a move are buffered for the next one
    finisherRest: 0.25, // pause after the 3rd hit before a new combo
    aimAssist: { range: 4.5, angle: 1.2 }, // snap toward an enemy within this cone (radians, half-angle)
  },
  dodge: { duration: 0.4, speed: 13, invuln: 0.3, cost: 12, cooldown: 0.5 },
  sprint: { normal: 1.4, multiplier: 2.2, drain: 22, minEnergy: 10, cooldown: 0.4 },
  triplicate: { cost: 35, duration: 9, cooldown: 14 },
  energy: { max: 100, regen: 14, regenDelay: 0.8 },
} as const

/** Bhima, the heavy brawler: slow and tough, gauntlet punches, Ground Slam, Charge. Poses live in BruteModel. */
export const BRUTE = {
  hp: 140,
  speed: 0.85, // × PLAYER.speed
  combo: [
    { duration: 0.42, hitStart: 0.35, hitEnd: 0.55, chainAt: 0.55, lunge: 3, range: 2.3, arc: Math.PI * 0.6, damage: 1, knock: 9, stun: 0.4, hitStop: 0.07, shake: 0.3 },
    { duration: 0.6, hitStart: 0.4, hitEnd: 0.6, chainAt: 1, lunge: 5, range: 2.5, arc: Math.PI * 0.8, damage: 1.5, knock: 16, stun: 0.7, hitStop: 0.1, shake: 0.55 },
  ] as AttackDef[],
  comboRest: 0.3,
  slam: {
    windup: 0.4, recover: 0.35, radius: 4.5, cost: 25, cooldown: 6,
    atk: { duration: 0, hitStart: 0, hitEnd: 0, chainAt: 0, lunge: 0, range: 0, arc: 0, damage: 2, knock: 18, stun: 1, hitStop: 0.12, shake: 0.9 } as AttackDef,
  },
  charge: {
    duration: 1.0, speed: 16, cost: 20, cooldown: 8,
    atk: { duration: 0, hitStart: 0, hitEnd: 0, chainAt: 0, lunge: 0, range: 1.9, arc: Math.PI * 0.9, damage: 1.5, knock: 20, stun: 1, hitStop: 0.1, shake: 0.7 } as AttackDef,
  },
}

export const CLONE = { aggro: 9, speed: 9, sprintSpeed: 15, attackRange: 2.0, attackCooldown: 0.7 } as const

export const ENEMY = {
  count: 14,
  hp: 3,
  speed: 3.6,
  aggro: 20, // starts chasing inside this radius
  hover: 1.1, // height above ground (player center is at 0.9)
  attackRange: 3.2, // starts winding up a charge inside this distance
  windup: 0.6, // telegraph time before the charge: the player's chance to dodge
  dashSpeed: 13,
  dashTime: 0.28,
  recover: 0.5,
  attackCooldown: 1.4,
  contactRange: 1.1,
  damage: 10,
  playerKnock: 8,
  hurtInvuln: 0.6, // player can't be hit again for this long
  respawn: 10,
} as const

/** Vesper, the signal scout: wrist darts, energy shield, climbing and leaps. */
export const VESPER = {
  dart: { duration: 0, hitStart: 0, hitEnd: 0, chainAt: 0, lunge: 0, range: 0, arc: 0, damage: 1, knock: 4, stun: 0.25, hitStop: 0.025, shake: 0.1 } as AttackDef,
  fireRate: 0.16, // seconds between darts while held
  dartCost: 3,
  dartSpeed: 45,
  dartLife: 1.2,
  dartRadius: 0.6, // hit distance to a drone
  aimRange: 40,
  shield: { drain: 18, minEnergy: 10, moveScale: 0.5, stun: 1, bounce: 12 },
  jump: 9.5,
  airJump: 8,
  flipTime: 0.45,
  climbSpeed: 4,
  climbReach: 0.25, // ray past the capsule radius
  mantle: { up: 5, forward: 4 },
} as const

/** Nethmi, the wing mage: arcane bolts, sand throw, Charm, and wings (hold Space in the air; flapping drains energy). */
export const MAGE = {
  bolt: { duration: 0, hitStart: 0, hitEnd: 0, chainAt: 0, lunge: 0, range: 0, arc: 0, damage: 1.5, knock: 6, stun: 0.35, hitStop: 0.04, shake: 0.15 } as AttackDef,
  fireRate: 0.35,
  boltCost: 6,
  boltSpeed: 32,
  boltLife: 1.4,
  charm: { cost: 30, cooldown: 10, range: 12, arc: Math.PI / 2, droneTime: 6, pvpTime: 3, castTime: 0.5, pull: 0.6 },
  sand: { cost: 20, cooldown: 7, range: 6, arc: Math.PI / 2, blind: 1, droneStun: 1 }, // RMB: blinds players, stuns drones
  fly: { lift: 6, drain: 22, minEnergy: 5, glideFall: 2, maxHeight: 18, airSpeed: 1.15 },
} as const

export type CharacterId = 'kaito' | 'vesper' | 'brute' | 'mage'

/** Menu, HUD and controls text per character. Slots: [ability id, key, HUD name]. */
export const CHARACTERS = {
  kaito: {
    name: 'Susantha',
    title: 'Digital Samurai',
    blurb: ['3-hit katana combo', 'Dodge with i-frames', 'Triplicate: two fighting clones'],
    slots: [['katana', 'LMB', 'Katana'], ['sprint', 'Shift', 'Supersprint'], ['triplicate', 'Q', 'Triplicate']],
    controls: [['Left click', 'Katana (click again to combo)'], ['Right click', 'Dodge'], ['Shift', 'Supersprint (toggle)'], ['Q', 'Triplicate']],
  },
  brute: {
    name: 'Bhima',
    title: 'Iron Brawler',
    blurb: ['Gauntlet punches, 140 life', 'Ground Slam: knocks everyone back', 'Charge: rush and bowl them over'],
    slots: [['punch', 'LMB', 'Gauntlets'], ['slam', 'RMB', 'Ground Slam'], ['charge', 'Q', 'Charge']],
    controls: [['Left click', 'Gauntlet punches (click again to combo)'], ['Right click', 'Ground Slam'], ['Q', 'Charge'], ['Shift', 'Sprint (hold)']],
  },
  vesper: {
    name: 'Mahinda',
    title: 'Signal Scout',
    blurb: ['Wrist darts: rapid ranged fire', 'Energy shield bounces charges', 'Climbs walls, double jump'],
    slots: [['darts', 'LMB', 'Darts'], ['shield', 'RMB', 'Shield'], ['sprint', 'Shift', 'Sprint']],
    controls: [['Left click (hold)', 'Wrist darts, aim with the crosshair'], ['Right click (hold)', 'Energy shield'], ['Space (in air)', 'Flip jump'], ['Space (hold at a wall)', 'Climb'], ['Shift', 'Sprint (hold)']],
  },
  mage: {
    name: 'Nethmi',
    title: 'Wing Mage',
    blurb: ['Arcane bolts: heavy ranged magic', 'Sand: blinds close foes for 1s', 'Charm: enemies fight for you', 'Wings: hold Space to fly (drains energy)'],
    slots: [['bolts', 'LMB', 'Bolts'], ['sand', 'RMB', 'Sand'], ['charm', 'Q', 'Charm'], ['wings', 'Space', 'Wings']],
    controls: [['Left click (hold)', 'Arcane bolts, aim with the crosshair'], ['Right click', 'Throw sand: blinds foes in front for 1s'], ['Q', 'Charm enemies in front'], ['Space (hold in air)', 'Fly: drains energy; let go to glide'], ['Shift', 'Sprint (hold)']],
  },
} as const
