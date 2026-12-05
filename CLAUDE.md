# Curse of the Hungry: agent map

Read this before searching. Jump straight to the file listed for the task.
Deeper docs: `docs/` (architecture, networking, characters, world, deploy). Read only the one you need.

## Layout
- Game: `grid-3d/`. Vite + React Three Fiber + Rapier, TypeScript, ~8k LOC.
- PvP relay: `grid-3d/worker/index.js` (Cloudflare Durable Object `grid-relay`).
- Root `index.html` is an old 2D prototype. Ignore it.

## Commands (run in `grid-3d`)
- `npm run build`: tsc + vite. This is the type-check, so run it after every change.
- `npm run check`: assert checks (net interp, terrain).
- `npm run dev`, `npm run relay:dev`, `npm run relay:deploy`

## Where things live
- Balance numbers, character menu text, slots, controls: `src/game/config.ts`
  (`PLAYER`, `COMBO`/`ABILITY` = Susantha, `BRUTE`, `VESPER`, `MAGE`, `ENEMY`, `PVP`, `BOSS`, `RELICS`, `CHARACTERS`)
- Ability input, logic and HUD cooldowns: `src/game/Player.tsx`
  - `AbilityTimers` interface and `hudSnapshot()` are at the top
  - per-character blocks are marked `// --- Katana:`, `// --- Bhima:`, `// --- Vesper:`, `// --- Nethmi:`
- Ability ids: `AbilityId` in `src/store/gameStore.ts`
- Shared mutable state: `src/game/runtime.ts`. Hits and damage: `src/game/combat.ts`
- Particles and `FX_COLORS`: `src/game/fx.ts`. Projectiles: `src/game/Darts.tsx`
- Drone AI: `think()` in `src/game/Enemies.tsx`. Boss: `Boss.tsx`. Clones: `Clones.tsx`
- Character meshes and poses: `src/characters/*Model.tsx`
  - internal ids: kaito = Susantha, vesper = Mahinda, brute = Bhima, mage = Nethmi
- PvP receive: switch on `m.t` in `src/net/net.ts`
  - the relay only handles `hit/died/take/score/character/host/bossHit` itself
  - every other message is broadcast (`toAll`) and clients filter by `m.to`, so new message types need no relay change
- Scenery: `src/world/*`, put together in `World.tsx`
  - realistic look only (stone/wood PBR, see `Structures.tsx`); no neon platforms
- HUD and menus: `src/ui/HUD.tsx`, `Menus.tsx`, `ui.css`
  - `TouchControls.tsx` builds its buttons from `CHARACTERS[*].slots`

## Recipe: add an ability
1. `config.ts`: add the numbers to the character's const, then a slot, controls line and blurb in `CHARACTERS`.
2. `gameStore.ts`: add the id to `AbilityId`.
3. `Player.tsx`: add a timer to `AbilityTimers` (initialise it, tick it down), then input in the character block, then an entry in `hudSnapshot`.
4. PvP effect: `send({ t, to: r.id, ... })`, plus a `case` in `net.ts`.

Copy Nethmi's Charm (Q) or Sand (RMB) as the template.

## Deploy rules
- Work on `dev`. Pushing to `main` deploys the live site.
- A change to `src/net` or `worker/` also needs `npm run relay:deploy`.

## Don't read
`node_modules/`, `dist/`, `package-lock.json`, `tsconfig.tsbuildinfo`, `public/` (binary models and textures)
