# Characters and abilities

| Internal id | Name | Role | LMB | RMB | Q | Other |
|---|---|---|---|---|---|---|
| `kaito` | Susantha, Digital Samurai | fast melee | katana 3-hit combo | dodge (i-frames) | Triplicate (2 clones) | Shift toggles Supersprint |
| `vesper` | Mahinda, Signal Scout | ranged, mobile | wrist darts (hold) | energy shield (hold), blocks charm/blind | n/a | double jump, wall climb |
| `brute` | Bhima, Iron Brawler | tank, 140 HP | gauntlet 2-hit combo | Ground Slam (AoE knockback) | Charge | slower |
| `mage` | Nethmi, Wing Mage | ranged caster | arcane bolts (hold) | Sand: cone, blinds players / stuns drones 1 s | Charm: cone, drones fight for you, players can't attack | hold Space in air to fly |

Every number is in `src/game/config.ts`: `COMBO` + `ABILITY` (Susantha), `VESPER`, `BRUTE`, `MAGE`, with PvP damage scaling in `PVP`.

## Where a character lives

| Piece | File |
|---|---|
| Numbers, menu blurb, HUD slots, controls text | `config.ts` → its const + `CHARACTERS[id]` |
| Input + ability logic + HUD cooldown labels | `Player.tsx` → `// --- Name:` block, `AbilityTimers`, `hudSnapshot()` |
| Mesh, poses, ability animations | `characters/<Name>Model.tsx` (reads `anim.current`, see `characters/types.ts`) |
| Model on other players' screens | `MODELS` map in `Player.tsx` and `RemotePlayers.tsx` |
| Relay whitelist | `CHARACTERS` in `worker/index.js` |

## Add an ability

1. `config.ts`: add a numbers block to the character's const; add `[id, key, label]` to `slots` and a line to `controls`.
2. `store/gameStore.ts`: add `id` to `AbilityId`.
3. `Player.tsx`:
   - add a cooldown field to `AbilityTimers`, initialise it, tick it down with the others;
   - trigger it in the character's block (`pressed('Mouse2')`, `k.held.has(...)`);
   - add an entry to `hudSnapshot()` for that character.
4. Cone abilities: use `aimCone(range, arc)` to get `{ f, inCone }`.
5. Effect on other players: `send({ t, to: r.id, d })` plus a `case` in `net.ts` (see [networking.md](networking.md)).
6. Effects: add a colour to `FX_COLORS` in `fx.ts`; use `burst` / `emit`. Sound: `audio/sfx.ts`.

The touch buttons and HUD slot are built from `slots` automatically.

## Add a fighter

New `CharacterId` in `config.ts` and the relay's `CHARACTERS`, a `*Model.tsx`, an entry in both `MODELS` maps, a block in `Player.tsx` and `hudSnapshot()`. Copy `MAGE` / `NethmiModel.tsx` as the template; it's the newest.

## Balance notes

- Every fighter needs an answer to melee pressure (dodge, shield, slam, sand).
- Crowd control on players is shorter than on drones (Charm: 6 s drones / 3 s players).
- Energy is the shared resource (max 100, regen 14/s after a 0.8 s delay). Costs gate spam more than cooldowns do.
