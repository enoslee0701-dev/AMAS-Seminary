## Recovery Status

The original source tree for this workspace was deleted and could not be restored from Trash. Work has since been re-homed to the current repository root (paths below are relative to the repo root).

## What has been recovered

- A runnable frontend bundle from the installed iOS simulator app
- A local Git repository with recovery history
- A new editable Vite + React + TypeScript source workspace

Recovered snapshot files:

- `recovered_from_simulator/public/index.html`
- `recovered_from_simulator/public/assets/index-DLMqdEsW.js`
- `public/recovered/index.html`
- `public/recovered/assets/index-DLMqdEsW.js`

## New editable source workspace

The following files now exist and build successfully:

- `package.json`
- `vite.config.ts`
- `tsconfig.json`
- `tsconfig.app.json`
- `index.html`
- `src/main.tsx`
- `src/App.tsx`
- `src/styles.css`

## Current limitation

The original hand-written source modules are still missing:

- `components/`
- `services/`
- `backend/`

The project is now in a controlled rebuild state rather than a fully restored state.

## Next development direction

1. Keep the recovered bundle versioned
2. Rebuild source modules incrementally from the recovered app behavior
3. Reintroduce backend and service layers in a maintainable structure
