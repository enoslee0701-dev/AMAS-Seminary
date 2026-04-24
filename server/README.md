# AMAS Local API

Local development API for the AMAS Seminary rebuild. Built on
[Hono](https://hono.dev) running under `@hono/node-server`, with request
validation via [zod](https://zod.dev) (`@hono/zod-validator`) and persistence
via [better-sqlite3](https://github.com/WiseLibs/better-sqlite3).

## Start

```bash
npm run api
```

The server listens on `http://127.0.0.1:8787` by default. Override the port
with `AMAS_API_PORT`. Override the data directory with `AMAS_API_DATA_DIR`
(useful for isolated test data). Override the session TTL with
`AMAS_API_SESSION_TTL_MS` when exercising expiry / re-login flows.

## Use with the app

```bash
VITE_APP_GATEWAY_MODE=remote VITE_API_BASE_URL=http://127.0.0.1:8787 npm run dev
```

## Smoke checks

```bash
npm run smoke:remote
npm run smoke:remote:recovery
npm run smoke:remote:expiry
```

The first verifies auth, profile, course runtime, library runtime, sync, and
logout. The second verifies restart persistence and a full snapshot
write-back. The third verifies session TTL expiry, stale cookie clearing,
protected-write rejection, and re-login recovery.

The auth surface includes `POST /auth/refresh` for extending an active
session before it expires.

## Voice rooms (LiveKit)

The `POST /voice/rooms/:roomId/token` route mints a short-lived JWT that the
browser hands to [LiveKit Cloud](https://livekit.io) to open a WebRTC session.
It is gated behind three environment variables:

| Name                  | Example                                 |
| --------------------- | --------------------------------------- |
| `LIVEKIT_URL`         | `wss://amas-<project>.livekit.cloud`    |
| `LIVEKIT_API_KEY`     | `APIxxxxxxxxxxxx`                       |
| `LIVEKIT_API_SECRET`  | `your_api_secret_here`                  |

Locally, drop them into `.env` (see `.env.example` at the repo root). In
production, use `fly secrets set LIVEKIT_URL=... LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=...`.

Without these vars set, the token route responds `503 { error: "Voice rooms
are not configured..." }` and the front-end degrades gracefully — the voice
room UI still works with its mock member list, but no real audio flows. The
rest of the app is unaffected.

## Persistence

All state lives in a single SQLite database: `server/data/amas.db`
(or `$AMAS_API_DATA_DIR/amas.db`). Tables:

- `users` — one row per registered account (bcrypt `passwordHash`).
- `sessions` — one row per active session token (FK → `users.account`).
- `professor_applications` — append-only record of inbound applications.
- `snapshots` — one normalized `AppDomainSnapshot` JSON blob per account,
  with the anonymous workspace stored under the `__anonymous__` key.
- `schema_migrations` — internal migration bookkeeping.

Migrations live in `server/migrations/*.sql` and are applied automatically
at startup. There is no separate `db:migrate` script.

## Deploy to Fly.io

The repo root ships a `Dockerfile` + `fly.toml` tuned for a 256MB shared-CPU
VM in `nrt` (Tokyo) with a 1GB volume mounted at `/data` for the SQLite
database. First-time deploy from the repo root:

```bash
fly auth login
fly launch --copy-config --no-deploy
fly volumes create amas_data --size 1 --region nrt
fly secrets set AMAS_API_ALLOWED_ORIGINS="https://<your-github-pages-host>"
fly deploy
```

The `--copy-config` flag tells `fly launch` to use the committed `fly.toml`
verbatim instead of prompting. `--no-deploy` is important: we need the volume
to exist before the first machine boots, otherwise the app will crash on
startup trying to open the SQLite file under `/data`.

### Secrets & environment

The CORS allow-list is the one value that MUST be set before the first
public request. Everything else has a safe default in `fly.toml`:

| Name                        | Where it's set           | Default                                    |
| --------------------------- | ------------------------ | ------------------------------------------ |
| `AMAS_API_ALLOWED_ORIGINS`  | `fly secrets set`        | local dev origins only                     |
| `AMAS_API_SESSION_TTL_MS`   | `fly secrets set`        | 12h                                        |
| `AMAS_API_PORT`             | `fly.toml` `[env]`       | `8080`                                     |
| `AMAS_API_HOST`             | `fly.toml` `[env]`       | `0.0.0.0` (bind all, required in-container)|
| `AMAS_API_DATA_DIR`         | `fly.toml` `[env]`       | `/data` (mounted volume)                   |

Secrets only take effect on the next machine restart (`fly deploy` restarts;
so does `fly machine restart`). If you change the allow-list without
redeploying, the browser will keep getting 403s at the CORS layer.

### Day-two ops

```bash
fly logs                       # stream structured logs from the live machine
fly status                     # show machine state, last deploy, health
fly ssh console                # open a shell on the running VM
# From inside the VM:
sqlite3 /data/amas.db          # inspect / repair the database
```

Keep in mind `fly ssh console` opens against whatever machine Fly picks; if
you scale to multiple instances, the volume is single-writer and only one
machine can hold it at a time.

### Changing region

Fly volumes are pinned to a region and cannot be migrated in place. To move
to e.g. `sin`:

1. Edit `fly.toml` → `primary_region = "sin"`.
2. `fly volumes create amas_data --size 1 --region sin`
3. `fly deploy`
4. Destroy the old `nrt` volume once you've verified the new one is healthy:
   `fly volumes list` then `fly volumes destroy <old-id>`.

If you need to preserve data across the move, snapshot first:
`fly volumes snapshots create <old-id>` → `fly volumes create --snapshot-id ...`.

### Cost estimate

With `auto_stop_machines = "stop"` and `min_machines_running = 0`, a single
shared-cpu-1x / 256MB machine plus a 1GB volume fits inside Fly's free
allowance for a low-traffic prototype (≈ $0/month). Past the free tier the
machine costs roughly $1.94/month of on-time plus $0.15/GB/month for the
volume, so expect $5-ish/month if the app is lightly used and you go over.

## Source layout

```
server/
  index.mjs            -- entrypoint: boots @hono/node-server + the Hono app
  app.mjs              -- builds & exports the Hono app (importable for tests)
  db.mjs               -- SQLite connection + migration runner
  schemas.mjs          -- zod schemas, one per route body
  routes/
    auth.mjs
    profile.mjs
    learning.mjs
    library.mjs
    sync.mjs
    voice.mjs          -- LiveKit access token minter (feature-gated on env vars)
  lib/
    auth.mjs           -- bcrypt + session cookie helpers
    snapshot.mjs       -- snapshot normalization + per-account load/save
  migrations/
    0001_initial.sql
  amas-api.mjs         -- legacy path shim — re-exports ./index.mjs so the
                          pre-existing smoke-test scripts continue to work.
```
