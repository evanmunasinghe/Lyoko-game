# Networking (online PvP)

Up to 10 players in one shared room. The relay is a single Durable Object `Room` (`idFromName('main')`) in `grid-3d/worker/index.js`. Client code is `grid-3d/src/net/net.ts`.

## Model

- **The clients decide.** Each client simulates itself and sends its own state. Damage is applied by the victim when it receives `hit`.
- **The relay** checks the password, assigns ids, keeps the roster, points, matches, relics and map events, and forwards everything else.
- Remote players are drawn ~100 ms in the past, with interpolation between snapshots (`net/interp.ts`, `INTERP_DELAY`). Checked by `interp.check.ts`.
- Server times are turned into local `Date.now()` time with the `now` field the server sends (`localMatch`, `setEvent`).

## Messages (`{ t: ... }` JSON)

Client → relay, handled by the relay:

| `t` | Meaning |
|---|---|
| `join` | `{ name, character, password }`. The reply is `welcome` or a close with a reason (4001 wrong password, 4002 full, 4003 no password set) |
| `character` | Switch fighter (while dead) |
| `hit` | Sent only to player `to` |
| `died` | `{ by }`: updates kills, deaths, streak and bounty |
| `take` | Relic pickup; the first request wins |
| `score` | Tower or zone point; ignored if it comes within 4 s of the last one |
| `bossHit` | Damage to the event boss (hp is kept on the relay) |
| `host` | `{ op: settings/team/shuffle/restart/end/kick }`; only the room owner can use it |

Client → all (forwarded as-is by `toAll`; receivers filter by `m.to` where it applies):

| `t` | Meaning |
|---|---|
| `state` | Position, facing, anim, hp, buff, clones (~20 Hz) |
| `dart` | `{ a, b, k }`: a projectile from a to b, of kind dart or bolt |
| `charm` | `{ to, d }`: Nethmi's Charm (no attacks, pulled toward her) |
| `blind` | `{ to, d }`: Nethmi's Sand (sandy screen) |

Relay → clients: `welcome`, `roster`, `matchStart`, `matchEnd`, `event`, `boss`, `relic`, plus everything forwarded.

**Adding a new message type for a player-to-player effect:** no relay change is needed. Send `{ t, to }` and add a `case` in `onMessage` in `net.ts`. Copy `charm` and keep its checks (`to === net.id`, phase is `playing`, not invulnerable, Mahinda's shield blocks it).

## Matches

- `startMatch` picks free-for-all or teams (with `auto`, teams only at 4+ players, alternating), resets scores, splits teams down the last standings, and sets an alarm for the end.
- Ends on time, `SCORE_LIMIT` (20, free-for-all) or `TEAM_SCORE_LIMIT` (35). Then `matchEnd` is sent, there is a 10 s reset, and `matchStart` follows.
- Empty room: the match is deleted and the room stays idle until someone joins.
- Map events (`bloodmoon`, `fog`, `relicrain`, `boss`) come every 90 s and last 30 s. They are checked on incoming messages, so no extra alarm is needed.
- For quick tests, env vars `MATCH_SECONDS`, `RESET_SECONDS`, `SCORE_LIMIT`, `TEAM_SCORE_LIMIT`, `EVENT_EVERY_SECONDS` and `EVENT_SECONDS` override the defaults.

## Constants that must match on both sides

The relay has its own copies of these. Change both together:

| Relay (`worker/index.js`) | Client (`src/game/config.ts`) |
|---|---|
| `RELIC_SLOTS` | `RELICS.spots.length` |
| `BOUNTY_STREAK`, `BOUNTY_POINTS` | `BOUNTY` |
| `EVENT_KINDS` | `EVENTS` |
| `CHARACTERS` | `CharacterId` |
| `SCORE_LIMIT`, `TEAM_SCORE_LIMIT` | `PVP.scoreLimit`, `TEAMS.scoreLimit` |
| `BOSS_HP`, `BOSS_POINTS` | `BOSS` |

Any protocol change means a client deploy **and** `npm run relay:deploy`. See [deploy.md](deploy.md).
