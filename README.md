<div align="center">

# 🩸 CURSE OF THE HUNGRY 🩸

**A dark-horror 3D arena brawler that runs in your browser.**
*The forest is cursed. The Hungry One is waking. Only one of you walks out.*

### [▶ Play it in your browser](https://lyoko-game.esmunasinghe.workers.dev/)

![React Three Fiber](https://img.shields.io/badge/React_Three_Fiber-000?logo=threedotjs&logoColor=white)
![Rapier](https://img.shields.io/badge/Rapier-physics-c0145a)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Durable_Objects-f38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Players](https://img.shields.io/badge/online-up_to_10_players-ff3b4e)

</div>

---

## ⚔️ Choose your cursed

| | Fighter | Style | Moves |
|---|---|---|---|
| 🗡️ | **Susantha** · *Digital Samurai* | Fast melee | 3-hit katana combo · dodge with i-frames · **Triplicate**: two fighting clones |
| 🛡️ | **Mahinda** · *Signal Scout* | Ranged and mobile | Wrist darts · energy shield · wall climb and double jump |
| 👊 | **Bhima** · *Iron Brawler* | Heavy tank (140 HP) | Gauntlet combo · **Ground Slam** knocks back everyone near you · **Charge** rams the first enemy in your path |
| 🪽 | **Nethmi** · *Wing Mage* | Ranged caster, flies | Arcane bolts · **Sand** blinds close foes for 1s · **Charm** turns enemies to your side · hold Space to fly |
| 🪽 | **Nethmi** · *Wing Mage* | Ranged and flying | Arcane bolts · **Charm**: drones fight for you, players can't attack for 3s · **Wings**: hold Space in the air to fly (drains energy), let go to glide |

Died? On the death screen, press **1 – 4** to come back as a different fighter.

## 🌑 Online PvP

Fight up to **10 friends** in one shared room.

- **Free-for-all** or **Red vs Blue** teams. Matches alternate between them, or the host chooses.
- 💎 **Relics:** pick them up for *Rage* (×1.5 damage), *Ghost* (fade out of sight), *Haste* (faster movement) or *Mend* (instant heal).
- ☠️ **Bounty:** a player on a 3-kill streak is marked **HUNTED**. Whoever ends the streak gets bonus points.
- 🔴 **Cursed Zone:** a ring that moves to a new spot every minute. Stand in it with no enemies inside to score.
- 🌕 **Map events** every ~90 seconds:
  - **Blood Moon:** every point counts double.
  - **Fog of the Hungry:** fog rolls in and nametags disappear.
  - **Relic Rain:** every relic respawns at once.
  - **The Hungry One:** a giant boss rises. Whoever lands the killing blow takes +5 points.
- ♛ **Host controls:** the first player in the room is the host. They can set the mode and match length, start or end matches, move players between teams, and remove players.

## 🎮 Controls

| Key | Action |
|---|---|
| `WASD` | Move |
| `Mouse` | Look |
| `Space` | Jump |
| `Left click` | Main attack |
| `Right click` | Second ability (dodge, shield or slam, depending on fighter) |
| `Q` | Special ability (Triplicate, Charge or Charm) |
| `Space` (hold, in the air) | Fly with wings (Nethmi) |
| `Shift` | Supersprint (toggle, Susantha) · Sprint (hold, others) |
| `Esc` | Pause menu (host controls for the host) |

📱 **On a phone:** hold it sideways. Drag on the left side to move, drag on the right side to look, and use the on-screen buttons to attack, use abilities and jump. Tap ❚❚ to pause.

## 🛠️ Run it locally

```bash
npm install
npm run dev          # game at http://localhost:5173
```

For online play, also run the relay:

```bash
echo 'ROOM_PASSWORD=test' > worker/.dev.vars
npm run relay:dev    # relay on ws://localhost:8787
```

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Type-check and build the production bundle |
| `npm run check` | Network interpolation self-checks |
| `npm run relay:deploy` | Deploy the relay Worker |

## 🚀 Deploying

- **Site:** pushing to `main` deploys the site automatically.
- **Relay:** after any change to `worker/` or `src/net/`, run `npm run relay:deploy`. Set the room password once with:
  ```bash
  npx wrangler secret put ROOM_PASSWORD -c worker/wrangler.toml
  ```
- **Relay URL:** to point the client at a different relay, set `VITE_SERVER_URL`.

## 🧬 How it works

```
 browser ──ws──▶  Cloudflare Worker  ──▶  Durable Object "Room"
 (R3F + Rapier)    (grid-relay)            relics · streaks · teams
                                           events · boss HP · host
```

- **Client-side combat:** each browser runs its own physics and movement, and players report their own hits.
- **Relay-side rules:** the relay decides everything players must agree on: scores, relic pickups, events, boss HP and who the host is.
- **The Cursed Zone sends no messages:** every client works out where it is from the match id and the time.

| Folder | Contents |
|---|---|
| `src/game/` | Player, combat, relics, boss, config |
| `src/characters/` | The fighter models, all built in code |
| `src/world/` | Terrain, sky, tower, Cursed Zone |
| `src/net/` | WebSocket client and interpolation |
| `src/ui/` | Menus and HUD |
| `worker/` | Relay Worker and Durable Object |

## ✏️ Tuning

Fighter stats, relics, events, boss values and score limits are all in **`src/game/config.ts`**. The relay's own limits can be overridden with environment variables: `MATCH_SECONDS`, `SCORE_LIMIT`, `TEAM_SCORE_LIMIT`, `EVENT_EVERY_SECONDS` and `EVENT_SECONDS`.

## 🤝 Contributing

This is a for-fun project, and anyone is welcome to help: developers, designers, artists, sound people and players. You don't need any experience, and there are no deadlines.

**Ways to help**

- 🗡️ **Fighters and abilities:** design a new fighter, or a new move for one that already exists.
- 👹 **Bosses and events:** create a new map event or a new boss fight.
- 🌲 **World and effects:** add new places to the map, structures, particles or lighting.
- 🔊 **Sound and music:** sound effects are in `src/audio/sfx.ts`. The game has no music yet.
- ⚖️ **Balance and testing:** play matches and report what feels too strong, too weak or broken.
- 🌐 **Multiplayer:** improve the networking, or make the relay harder to cheat.

Not ready to write code? Open an issue with an idea or a bug report. That helps too.

**Getting started**

1. Fork the repo and clone your fork.
2. Go into the game folder with `cd grid-3d`, then follow the steps in **Run it locally** above.
3. Create a branch from `dev`: `git checkout -b my-change dev`.
4. Make your change, then run `npm run build` and `npm run check`. Both must pass.
5. Open a pull request into **`dev`**, not `main`, because pushing to `main` puts changes live. Add a screenshot or a short clip if your change is something people can see.

**Tips**

- Most numbers that affect gameplay are in `src/game/config.ts`. It's a good place to start.
- If you change `src/net/` or `worker/`, the browser game and the relay have to change together. Mention it in your PR so the relay gets redeployed when the change is merged.
- Keep changes small and focused. Several small PRs are easier to review than one big one.

Questions? Open an issue, or message the maintainer on LinkedIn.

---

<div align="center"><i>Feed the curse, or become its next meal.</i></div>
