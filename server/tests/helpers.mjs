// Shared helpers for server route tests. Each test file gets its own temp data
// dir + fresh module graph via `vi.resetModules` so the `db.mjs` singleton and
// env-driven config don't leak between files.

import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Create an isolated temp data directory for a single test file and export it
 * via AMAS_API_DATA_DIR so `resolveDataDir()` picks it up. Returns the absolute
 * path and a cleanup function.
 *
 * @returns {{ dir: string, cleanup: () => void }}
 */
export function createTempDataDir(prefix = 'amas-test-') {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Lazily import the Hono app after env vars are in place. Returns the app
 * instance plus the `db.mjs` module so callers can reach into the DB directly
 * for setup/assertions.
 */
export async function loadApp() {
  const appMod = await import('../app.mjs');
  const dbMod = await import('../db.mjs');
  const authMod = await import('../lib/auth.mjs');
  return {
    app: appMod.createApp(),
    db: dbMod.getDatabase(),
    closeDatabase: dbMod.closeDatabase,
    auth: authMod,
  };
}

/**
 * Invoke the Hono app with a Fetch API Request. Accepts plain init options;
 * JSON bodies are stringified automatically if `json` is supplied.
 */
export async function call(app, method, pathname, { json, cookie, headers } = {}) {
  const init = { method, headers: { ...(headers ?? {}) } };
  if (cookie) init.headers.Cookie = cookie;
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  }
  const response = await app.fetch(new Request(`http://test.local${pathname}`, init));
  return response;
}

/**
 * Pull the `amas_session_id=...` pair out of the Set-Cookie header so we can
 * replay it on subsequent requests. Treats cookies as opaque strings.
 */
export function extractCookie(response) {
  const setCookie = response.headers.get('set-cookie');
  if (!setCookie) return null;
  // Only the first "name=value" segment — strip attributes like Path/HttpOnly.
  return setCookie.split(';', 1)[0];
}

/** Convenience for tests: call + parse JSON. */
export async function callJson(app, method, pathname, init) {
  const response = await call(app, method, pathname, init);
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { response, body, cookie: extractCookie(response) };
}
