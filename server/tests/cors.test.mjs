// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir } from './helpers.mjs';

// Env must be set BEFORE we import the app — `db.mjs` caches a singleton and
// the CORS layer snapshots the allowed-origins env var once createApp() runs.
const { dir: dataDir, cleanup } = createTempDataDir('amas-cors-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_ALLOWED_ORIGINS =
  'https://enoslee2025-eng.github.io,http://localhost:4174';

let app;
let closeDatabase;

beforeAll(async () => {
  vi.resetModules();
  const mod = await import('./helpers.mjs');
  const loaded = await mod.loadApp();
  app = loaded.app;
  closeDatabase = loaded.closeDatabase;
});

afterAll(() => {
  try {
    closeDatabase?.();
  } catch {
    // ignore
  }
  cleanup();
  delete process.env.AMAS_API_ALLOWED_ORIGINS;
});

describe('CORS hardening', () => {
  it('echoes an allowed origin on a simple GET', async () => {
    const response = await app.fetch(
      new Request('http://test.local/health', {
        method: 'GET',
        headers: { Origin: 'https://enoslee2025-eng.github.io' },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'https://enoslee2025-eng.github.io',
    );
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('omits Access-Control-Allow-Origin for a disallowed origin', async () => {
    const response = await app.fetch(
      new Request('http://test.local/health', {
        method: 'GET',
        headers: { Origin: 'https://evil.example.com' },
      }),
    );
    // Request itself is not rejected server-side; the browser enforces CORS
    // when ACAO is absent. What matters is the header does NOT echo the bad
    // origin and does NOT claim wildcard access.
    const allowOrigin = response.headers.get('access-control-allow-origin');
    expect(allowOrigin).not.toBe('https://evil.example.com');
    expect(allowOrigin).not.toBe('*');
    expect(allowOrigin).toBeNull();
  });

  it('preflights an allowed origin with 204 + ACAO + methods', async () => {
    const response = await app.fetch(
      new Request('http://test.local/auth/login', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://enoslee2025-eng.github.io',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'https://enoslee2025-eng.github.io',
    );
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(response.headers.get('access-control-allow-methods')).toMatch(/POST/);
  });

  it('preflights a disallowed origin without echoing it', async () => {
    const response = await app.fetch(
      new Request('http://test.local/auth/login', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.example.com',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      }),
    );
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});
