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
  radius: 4.5, // outer shell
  wall: 0.4, // shell thickness
  height: 30,
  chamberHeight: 12, // interior glyph wall; above it the shaft fades into darkness
  doorAngle: 0.39, // half-width of the doorway, radians around the shell (~3.4 m wide)
  doorHeight: 3.4,
  plateRadius: 1.5, // stand within this of the center to deactivate
  holdTime: 2.5, // seconds holding E
} as const

export const WORLD_SIZE = 200 // half-extent of the ground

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
