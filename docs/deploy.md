# Run and deploy

All commands run in `grid-3d/`.

| Task | Command |
|---|---|
| Install | `npm install` |
| Dev server | `npm run dev` |
| Local relay (for PvP in dev, `ws://<host>:8787`) | `npm run relay:dev` |
| Type-check + build | `npm run build` |
| Logic checks | `npm run check` |
| Deploy relay | `npm run relay:deploy` |

Dev-only: add `?shot` to the URL to hide the HUD and menus for screenshots.

## Live

- **Site:** Cloudflare builds and deploys automatically on every push to `main` (root `grid-3d`). Pushing to `main` puts it live. Work on `dev` and merge through a PR.
- **Relay:** Worker `grid-relay` at `wss://grid-relay.esmunasinghe.workers.dev`, hard-coded as the production default in `net.ts`. `VITE_SERVER_URL` overrides it at build time.
- **Protocol changes** (`src/net/`, `worker/`): deploy the relay too, or clients get stuck on "Connecting…".

## Secrets

- `ROOM_PASSWORD`: worker secret (`npx wrangler@4 secret put ROOM_PASSWORD -c worker/wrangler.toml`, pipe the value in on stdin).
- After changing a secret, redeploy the worker. The running Durable Object keeps the old value until it restarts.
- Local relay secrets: `worker/.dev.vars` (gitignored).
