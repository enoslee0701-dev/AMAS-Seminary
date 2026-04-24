// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-voice-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';
// Fake LiveKit credentials — the server only uses them to sign the JWT; the
// test never talks to a real LiveKit instance. The secret just has to be
// >= 32 chars so HMAC-SHA256 has enough entropy to be happy.
process.env.LIVEKIT_URL = 'wss://voice-test.livekit.cloud';
process.env.LIVEKIT_API_KEY = 'APIvoicetestkey1234';
process.env.LIVEKIT_API_SECRET = 'voice-test-secret-0123456789abcdef';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'voice') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Voice ${accountCounter}`,
    mode: 'register',
  };
  const res = await callJson(app, 'POST', '/auth/register', { json: payload });
  return { cookie: res.cookie, payload };
}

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
});

describe('POST /voice/rooms/:roomId/token', () => {
  it('returns 401 when no session cookie is present', async () => {
    const { response, body } = await callJson(app, 'POST', '/voice/rooms/room-acts-review/token');
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('returns 400 when roomId contains path-traversal / unsafe chars', async () => {
    const { cookie } = await registerFresh('reject');
    // Hono's router will reject a raw `..` as not matching the :roomId slug for
    // most cases, but a URL-encoded traversal sneaks through until our regex
    // guard catches it.
    const { response, body } = await callJson(
      app,
      'POST',
      '/voice/rooms/%2E%2E%2Fbad/token',
      { cookie },
    );
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: 'Invalid roomId.' });
  });

  it('returns 400 for roomId with disallowed characters like spaces', async () => {
    const { cookie } = await registerFresh('reject-space');
    const { response, body } = await callJson(app, 'POST', '/voice/rooms/has%20space/token', {
      cookie,
    });
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: 'Invalid roomId.' });
  });

  it('returns a signed JWT + metadata for an authed caller with env configured', async () => {
    const { cookie, payload } = await registerFresh('mint');
    const { response, body } = await callJson(
      app,
      'POST',
      '/voice/rooms/room-acts-review/token',
      { cookie },
    );
    expect(response.status).toBe(200);
    expect(typeof body.token).toBe('string');
    expect(body.url).toBe('wss://voice-test.livekit.cloud');
    expect(body.roomName).toBe('room-acts-review');
    expect(typeof body.identity).toBe('string');
    expect(body.identity.length).toBeGreaterThan(0);
    // Identity should reflect the session account (sanitized). The stock
    // registration puts an email-like string in place — `@` is preserved by
    // the sanitizer, `.` too, but `:` would be collapsed. Spot-check that the
    // session account survives round-trip in some form.
    expect(body.identity).toContain(payload.account.split('@')[0]);

    // Token must be a JWT: three base64url-encoded segments separated by `.`.
    const parts = body.token.split('.');
    expect(parts).toHaveLength(3);
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    expect(header.alg).toBe('HS256');

    // Payload should contain the identity + video grant for the requested room.
    const tokenPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(tokenPayload.sub).toBe(body.identity);
    expect(tokenPayload.video?.room).toBe('room-acts-review');
    expect(tokenPayload.video?.roomJoin).toBe(true);
    expect(tokenPayload.video?.canPublish).toBe(true);
    expect(tokenPayload.video?.canSubscribe).toBe(true);
  });

  it('returns 503 when LiveKit env vars are not configured', async () => {
    // Tear down the module graph + env so a fresh dynamic import picks up the
    // unset credentials. We restore the fake creds after so later tests in the
    // file (if any) keep working.
    vi.resetModules();
    const { dir: isolatedDir, cleanup: isolatedCleanup } = createTempDataDir('amas-voice-503-');
    const prevUrl = process.env.LIVEKIT_URL;
    const prevKey = process.env.LIVEKIT_API_KEY;
    const prevSecret = process.env.LIVEKIT_API_SECRET;
    const prevData = process.env.AMAS_API_DATA_DIR;
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
    process.env.AMAS_API_DATA_DIR = isolatedDir;

    try {
      const helpers = await import('./helpers.mjs');
      const loaded = await helpers.loadApp();
      const scopedApp = loaded.app;
      const fresh = await callJson(scopedApp, 'POST', '/auth/register', {
        json: {
          account: 'noenv@amas.local',
          password: 'secret-pw',
          degree: 'M.Div',
          displayName: 'No Env',
          mode: 'register',
        },
      });
      const res = await callJson(scopedApp, 'POST', '/voice/rooms/room-acts-review/token', {
        cookie: fresh.cookie,
      });
      expect(res.response.status).toBe(503);
      expect(res.body).toEqual({
        error: 'Voice rooms are not configured. Set LIVEKIT_API_KEY and LIVEKIT_API_SECRET.',
      });
      loaded.closeDatabase?.();
    } finally {
      if (prevUrl !== undefined) process.env.LIVEKIT_URL = prevUrl;
      if (prevKey !== undefined) process.env.LIVEKIT_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.LIVEKIT_API_SECRET = prevSecret;
      if (prevData !== undefined) process.env.AMAS_API_DATA_DIR = prevData;
      isolatedCleanup();
      // Restore the main module graph for subsequent tests in this file, if any.
      vi.resetModules();
    }
  });
});
