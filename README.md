# AMAS Seminary

This repository now serves as the recovery workspace for the AMAS Seminary project.

## What is currently preserved

- A local Git history baseline
- The recovered frontend snapshot from the iOS simulator bundle
- Recovery notes and reconstruction guidance

## Current runnable app snapshot

Recovered app files live here:

- `recovered_from_simulator/public/index.html`
- `recovered_from_simulator/public/assets/index-DLMqdEsW.js`

## Commands

- `npm run dev`
  - Runs the new editable Vite source workspace on `http://127.0.0.1:4174`
- `npm run dev:recovered`
  - Serves the recovered frontend snapshot on `http://127.0.0.1:4173`
- `npm run ios:recovered`
  - Boots the preferred simulator, starts the recovered snapshot server, installs the lightweight iOS shell app, and launches the recovered UI
- `npm run sync:simulator`
  - Refreshes the recovered snapshot from the simulator app install into both recovery folders

## Recovery direction

The original editable React/TypeScript source is gone. The next development phase is:

1. Keep the recovered bundle versioned
2. Recreate a fresh editable source workspace
3. Rebuild modules incrementally: app shell, courses, community, chat, profile, backend

## Deployment

- GitHub Pages deployment is configured in `.github/workflows/deploy-pages.yml`
- Once the repository is pushed to GitHub, enable `Settings -> Pages -> Build and deployment -> Source: GitHub Actions`
- Production builds automatically use the repository name as the Vite `base` path, so project pages like `https://<USER>.github.io/<REPO>/` work without extra edits

### Backend (Fly.io)

Deployment artifacts for the API live at the repo root (`Dockerfile`,
`.dockerignore`, `fly.toml`). See `server/README.md` for the full runbook
(`fly launch` → `fly volumes create` → `fly secrets set` → `fly deploy`).

### Production remote mode

By default, GitHub Pages builds ship in **local gateway mode** — the browser
never talks to a remote API. To point the Pages build at the deployed Fly
backend, set two build-time environment variables and redeploy:

- `VITE_APP_GATEWAY_MODE=remote`
- `VITE_API_BASE_URL=https://amas-seminary-api.fly.dev`

Both are read by `src/services/appGateway.ts` at build time, so the values
need to be present during `npm run build` inside the GitHub Actions runner.
The simplest way is to add repository variables under
`Settings -> Secrets and variables -> Actions -> Variables`, then edit the
`Build` step in `.github/workflows/deploy-pages.yml` to forward them:

```yaml
      - name: Build
        env:
          VITE_APP_GATEWAY_MODE: remote
          VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}
        run: npm run build
```

Do **not** commit the workflow change until the Fly backend is deployed and
`AMAS_API_ALLOWED_ORIGINS` includes your GitHub Pages origin — otherwise
every authenticated request from production will hit a CORS block.
Switching to remote mode is a deliberate flip, not a default.
