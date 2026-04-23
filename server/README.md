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
  lib/
    auth.mjs           -- bcrypt + session cookie helpers
    snapshot.mjs       -- snapshot normalization + per-account load/save
  migrations/
    0001_initial.sql
  amas-api.mjs         -- legacy path shim — re-exports ./index.mjs so the
                          pre-existing smoke-test scripts continue to work.
```
