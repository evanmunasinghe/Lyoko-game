# Architecture

A browser 3D arena brawler. One page, no backend except a WebSocket relay for PvP.

**Stack:** Vite · React 19 · React Three Fiber (three.js) · `@react-three/rapier` (physics, WASM) · drei · postprocessing · Zustand · TypeScript. Relay: Cloudflare Worker + Durable Object (plain JS).

```
grid-3d/
  src/
    main.tsx, App.tsx   entry; App puts the Canvas, the scene and the overlay UI together
    game/               gameplay: player, enemies, combat, projectiles, config, runtime state
    characters/         one *Model.tsx per fighter (meshes and poses) + shared rig/types
    world/              static scenery, terrain, sky, lighting, postprocessing
    net/                PvP client (net.ts) + snapshot interpolation (interp.ts)
    store/              Zustand store: phase, character, HUD values, roster, match
    ui/                 HUD, menus, touch controls (DOM over the canvas)
    input/              keyboard, mouse look, pointer lock, touch
    audio/sfx.ts        Web Audio sound effects, made in code (no audio files)
  worker/index.js       PvP relay (Durable Object `Room`)
  public/               GLB models + WebP PBR textures (binary, don't read)
```

## Scene tree (`App.tsx`)

```
<Canvas>
  <Physics paused={phase !== 'playing'}>
    <World/>                      static scenery + lights + effects
    <Player key=character+runId/> remounted on restart to reset all refs
    <Clones/>                     Susantha only
    <Darts/>                      every projectile, local and remote
    online ? <RemotePlayers/><Relics/><CursedZone/><Boss/>
           : <Enemies/>           drones exist only offline
    <Particles/> <DamageNumbers/>
</Canvas>
<HUD/> <TouchControls/> <menus by phase/>
```

## State: two places, on purpose

| | `runtime` (`game/runtime.ts`), `net` (`net/net.ts`) | `useGameStore` (`store/gameStore.ts`) |
|---|---|---|
| What | Plain mutable objects: positions, energy, enemies, timers, buffs | React state: `phase`, `character`, `online`, HUD snapshot, roster, match, settings |
| Written | Every frame inside `useFrame` | Rarely, through store actions |
| Read by | Other frame loops | React components (HUD, menus) |

Rule: **never put per-frame values in the store.** `Player.tsx` builds a `hudSnapshot()` at most every few frames and calls `syncHud`, which skips the update when nothing changed.

Phase flow: `menu → playing ⇄ paused → gameover → playing` (restart bumps `runId`, which remounts Player/Enemies).

## A frame of `Player.tsx`

`Player.tsx` is the core file (~700 lines). It runs one `useFrame` with these steps in order:

1. Tick cooldowns and energy regen (`AbilityTimers`, `runtime.energy`).
2. If the player is charmed (online), drop attack input and pull them toward the caster.
3. Character ability blocks, each marked `// --- Name:`. They read input via `pressed()` (this frame) and `k.held` (held down).
4. Movement: ground ray, a speed made by multiplying modifiers together, pushes (lunge, charge, dodge, knockback), wings.
5. Animation state (`anim.current`), read by the character model.
6. HUD sync, plus network state send (~20 Hz, see `netTimer`).

## Combat

- **Melee:** `strike()` in `game/combat.ts` runs a cone test against drones, remote players and remote clones. A `swingId` per attacker makes each target take only one hit per swing.
- **Ranged:** `fireDart()` in `Darts.tsx` uses a fixed pool. A shot aims along a camera ray through the crosshair, then flies from the hand.
- **Drones:** `damageEnemy` / `killEnemy` apply damage locally.
- **Players (online):** the attacker sends `hit` and **the victim applies the damage**. The clients trust each other; there is no server check. See [networking.md](networking.md).
- Shared attack shape: `AttackDef` in `config.ts` (range, arc, damage, knock, stun, hitStop, shake).

## Conventions

- Facing angle `f` means direction `(sin f, 0, cos f)`.
- All tuning numbers go in `config.ts` and nowhere else.
- Reuse the temp vectors (`tmp`, `tmp2`) in frame loops; don't allocate per frame.
- Tests are tiny assert scripts (`*.check.ts`, run with `npm run check`), not a framework.
