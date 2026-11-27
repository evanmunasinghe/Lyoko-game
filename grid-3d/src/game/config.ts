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

export const TOWER = {
  position: [0, 0, -90] as [number, number, number],
  reach: 14, // distance that counts as "arrived"
} as const

export const WORLD_SIZE = 200 // half-extent of the ground

export const ABILITY = {
  katana: {
    cooldown: 0.42,
    duration: 0.32, // full swing animation
    hitStart: 0.08, // hit window inside the swing
    hitEnd: 0.2,
    range: 2.6,
    arc: Math.PI * 0.75, // cone in front of the attacker
    damage: 1,
  },
  sprint: { multiplier: 2.2, drain: 22, minEnergy: 10, cooldown: 0.4 },
  triplicate: { cost: 35, duration: 9, cooldown: 14 },
  energy: { max: 100, regen: 14, regenDelay: 0.8 },
} as const

export const CLONE = { aggro: 9, speed: 9, sprintSpeed: 15, attackRange: 2.0, attackCooldown: 0.7 } as const

export const ENEMY = {
  count: 14,
  hp: 3,
  speed: 3.6,
  aggro: 20, // starts chasing inside this radius
  hover: 1.1, // height above ground (player center is at 0.9)
  contactRange: 1.1,
  damage: 10,
  touchCooldown: 1,
  respawn: 10,
} as const
