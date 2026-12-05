# World and graphics

Everything static is composed in `src/world/World.tsx`. Theme: a dark, realistic cursed forest at night.

**Art rule:** realistic materials only. Stone and wood from Poly Haven CC0 PBR textures (`public/textures`), forest GLB models (`public/models`). No neon or "digital grid" platforms; they were removed on purpose.

| Piece | File |
|---|---|
| Ground mesh, height function | `Ground.tsx`, `terrain.ts` (`heightAt(x, z)`), `heightfield.ts` (Rapier collider) |
| Playable structures (ruins, columns, watchtower, bridge) | `Structures.tsx`: boxes + matching colliders, textures tiled in world metres |
| Trees, grass, ground cover, bamboo, pond, mountains | `Forest`, `Grass`, `GroundCover`, `Bamboo`, `Pond`, `Mountains`, `Scatter` |
| Capture tower (center objective) | `DataTower.tsx` |
| Arena boundary | `ArenaWall.tsx` (`ARENA` in config) |
| Sky, fog, moon, lights | `Sky.tsx`, `Atmosphere.tsx`, `MoonLight.tsx`, `World.tsx` |
| Postprocessing (bloom, AO) | `Effects.tsx` |
| Glow helpers / palette | `glow.ts` (`hdr`, `PALETTE`, `radialTexture`) |
| Wind sway shared by plants | `wind.ts` |
| Online-only cursed zone ring | `CursedZone.tsx` |

Map layout constants (`MAP`, `ARENA`, `WORLD_SIZE`, `SPAWN`, spawn points in `PVP.spawns`) are in `config.ts`. `terrain.check.ts` checks that the terrain stays flat where structures and spawns sit.

## Performance

- `dpr={1}` always; antialiasing comes from the effect composer's MSAA.
- `quality` (`high` | `low`) in the store; phones start on low. Moon shadows only on high (`MoonLight.tsx`, `shadows.ts`).
- Models have `_lod.glb` variants (`scripts/make-lod.mjs`).
- Particles use a fixed pool (`MAX_PARTICLES = 400` in `fx.ts`).
