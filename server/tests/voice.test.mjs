// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

// Capture every RoomServiceClient construction + updateParticipant call. The
// AccessToken side of the SDK does local HMAC signing only — no network — so
// we leave that branch untouched and only stub the management client.
const roomServiceClientCalls = {
  constructions: [],
  updateParticipant: [],
};

function resetRoomServiceClientCalls() {
  roomServiceClientCalls.constructions.length = 0;
  roomServiceClientCalls.updateParticipant.length = 0;
}

vi.mock('livekit-server-sdk', async () => {
  // Pull the real module so AccessToken keeps its real signing behaviour.
  const actual = await vi.importActual('livekit-server-sdk');
  class MockRoomServiceClient {
    constructor(url, apiKey, apiSecret) {
      this.url = url;
      this.apiKey = apiKey;
      this.apiSecret = apiSecret;
      roomServiceClientCalls.constructions.push({ url, apiKey, apiSecret });
    }
    async updateParticipant(roomName, identity, _metadata, permissions) {
      roomServiceClientCalls.updateParticipant.push({
        roomName,
        identity,
        permissions,
      });
      return { sid: `sid-${identity}` };
    }
  }
  return {
    ...actual,
    RoomServiceClient: MockRoomServiceClient,
  };
});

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

beforeEach(() => {
  resetRoomServiceClientCalls();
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

  it('makes the first joiner the host with canPublish: true', async () => {
    const { cookie, payload } = await registerFresh('host-first');
    const { response, body } = await callJson(
      app,
      'POST',
      '/voice/rooms/room-host-first/token',
      { cookie },
    );
    expect(response.status).toBe(200);
    expect(typeof body.token).toBe('string');
    expect(body.url).toBe('wss://voice-test.livekit.cloud');
    expect(body.roomName).toBe('room-host-first');
    expect(body.identity).toContain(payload.account.split('@')[0]);

    const parts = body.token.split('.');
    expect(parts).toHaveLength(3);
    const tokenPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(tokenPayload.video?.room).toBe('room-host-first');
    expect(tokenPayload.video?.canPublish).toBe(true);
    expect(tokenPayload.video?.canSubscribe).toBe(true);

    // State endpoint should now reflect the host assignment.
    const stateRes = await callJson(app, 'GET', '/voice/rooms/room-host-first/state', { cookie });
    expect(stateRes.response.status).toBe(200);
    expect(stateRes.body.hostAccount).toBe(payload.account);
    expect(stateRes.body.currentUserRole).toBe('host');
  });

  it('mints a listener (canPublish: false) for the second joiner', async () => {
    const host = await registerFresh('host-second');
    await callJson(app, 'POST', '/voice/rooms/room-listener/token', { cookie: host.cookie });

    const listener = await registerFresh('listener-second');
    const { response, body } = await callJson(
      app,
      'POST',
      '/voice/rooms/room-listener/token',
      { cookie: listener.cookie },
    );
    expect(response.status).toBe(200);
    const parts = body.token.split('.');
    const tokenPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(tokenPayload.video?.canPublish).toBe(false);
    expect(tokenPayload.video?.canSubscribe).toBe(true);

    const stateRes = await callJson(app, 'GET', '/voice/rooms/room-listener/state', {
      cookie: listener.cookie,
    });
    expect(stateRes.body.hostAccount).toBe(host.payload.account);
    expect(stateRes.body.currentUserRole).toBe('listener');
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
      // Reload the app for the remaining tests.
      const helpers = await import('./helpers.mjs');
      const reloaded = await helpers.loadApp();
      app = reloaded.app;
      closeDatabase = reloaded.closeDatabase;
    }
  });
});

describe('voice room role mutation endpoints', () => {
  it('promotes a listener to speaker via host action', async () => {
    const host = await registerFresh('promote-host');
    const speaker = await registerFresh('promote-speaker');

    await callJson(app, 'POST', '/voice/rooms/room-promote/token', { cookie: host.cookie });
    await callJson(app, 'POST', '/voice/rooms/room-promote/token', { cookie: speaker.cookie });

    // Listener requests speaker.
    const requested = await callJson(
      app,
      'POST',
      '/voice/rooms/room-promote/request-speaker',
      { cookie: speaker.cookie },
    );
    expect(requested.response.status).toBe(200);
    expect(requested.body.pendingRequests).toHaveLength(1);
    expect(requested.body.pendingRequests[0].account).toBe(speaker.payload.account);

    // Host promotes.
    const promoted = await callJson(
      app,
      'POST',
      `/voice/rooms/room-promote/promote/${encodeURIComponent(speaker.payload.account)}`,
      { cookie: host.cookie },
    );
    expect(promoted.response.status).toBe(200);
    expect(promoted.body.speakers.map((entry) => entry.account)).toContain(
      speaker.payload.account,
    );
    expect(promoted.body.pendingRequests).toHaveLength(0);

    // Verify the LiveKit RoomServiceClient was constructed once and called
    // with the right canPublish flag for the right identity.
    expect(roomServiceClientCalls.constructions.length).toBeGreaterThanOrEqual(1);
    const construction = roomServiceClientCalls.constructions.at(-1);
    // wss:// must be normalized to https:// for the management API.
    expect(construction.url).toBe('https://voice-test.livekit.cloud');
    expect(construction.apiKey).toBe('APIvoicetestkey1234');
    expect(roomServiceClientCalls.updateParticipant).toHaveLength(1);
    const call = roomServiceClientCalls.updateParticipant[0];
    expect(call.roomName).toBe('room-promote');
    expect(call.identity).toContain('promote-speaker');
    expect(call.permissions).toEqual({
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    // After promotion the next token should grant canPublish: true.
    const tokenAfter = await callJson(app, 'POST', '/voice/rooms/room-promote/token', {
      cookie: speaker.cookie,
    });
    const tokenPayload = JSON.parse(
      Buffer.from(tokenAfter.body.token.split('.')[1], 'base64url').toString('utf8'),
    );
    expect(tokenPayload.video?.canPublish).toBe(true);
  });

  it('rejects non-host promote attempts with 403', async () => {
    const host = await registerFresh('reject-promote-host');
    const intruder = await registerFresh('reject-promote-intruder');
    const target = await registerFresh('reject-promote-target');

    await callJson(app, 'POST', '/voice/rooms/room-reject-promote/token', {
      cookie: host.cookie,
    });
    await callJson(app, 'POST', '/voice/rooms/room-reject-promote/token', {
      cookie: target.cookie,
    });

    const res = await callJson(
      app,
      'POST',
      `/voice/rooms/room-reject-promote/promote/${encodeURIComponent(target.payload.account)}`,
      { cookie: intruder.cookie },
    );
    expect(res.response.status).toBe(403);
    // updateParticipant must NOT have been called for the failed attempt.
    expect(roomServiceClientCalls.updateParticipant).toHaveLength(0);
  });

  it('walks the request -> cancel -> request -> approve flow', async () => {
    const host = await registerFresh('flow-host');
    const speaker = await registerFresh('flow-speaker');

    await callJson(app, 'POST', '/voice/rooms/room-flow/token', { cookie: host.cookie });
    await callJson(app, 'POST', '/voice/rooms/room-flow/token', { cookie: speaker.cookie });

    // Request.
    const r1 = await callJson(app, 'POST', '/voice/rooms/room-flow/request-speaker', {
      cookie: speaker.cookie,
    });
    expect(r1.body.pendingRequests).toHaveLength(1);

    // Cancel.
    const c1 = await callJson(
      app,
      'POST',
      '/voice/rooms/room-flow/cancel-speaker-request',
      { cookie: speaker.cookie },
    );
    expect(c1.body.pendingRequests).toHaveLength(0);

    // Request again.
    const r2 = await callJson(app, 'POST', '/voice/rooms/room-flow/request-speaker', {
      cookie: speaker.cookie,
    });
    expect(r2.body.pendingRequests).toHaveLength(1);

    // Host approves -> request consumed and speaker added.
    const approve = await callJson(
      app,
      'POST',
      `/voice/rooms/room-flow/promote/${encodeURIComponent(speaker.payload.account)}`,
      { cookie: host.cookie },
    );
    expect(approve.body.pendingRequests).toHaveLength(0);
    expect(approve.body.speakers).toHaveLength(1);
  });

  it('declines a pending request without promoting', async () => {
    const host = await registerFresh('decline-host');
    const requester = await registerFresh('decline-requester');

    await callJson(app, 'POST', '/voice/rooms/room-decline/token', { cookie: host.cookie });
    await callJson(app, 'POST', '/voice/rooms/room-decline/token', { cookie: requester.cookie });
    await callJson(app, 'POST', '/voice/rooms/room-decline/request-speaker', {
      cookie: requester.cookie,
    });

    const declined = await callJson(
      app,
      'POST',
      `/voice/rooms/room-decline/decline-request/${encodeURIComponent(requester.payload.account)}`,
      { cookie: host.cookie },
    );
    expect(declined.response.status).toBe(200);
    expect(declined.body.pendingRequests).toHaveLength(0);
    expect(declined.body.speakers).toHaveLength(0);
    // decline-request shouldn't touch LiveKit.
    expect(roomServiceClientCalls.updateParticipant).toHaveLength(0);
  });

  it('demotes a speaker back to listener and pushes canPublish:false', async () => {
    const host = await registerFresh('demote-host');
    const speaker = await registerFresh('demote-speaker');

    await callJson(app, 'POST', '/voice/rooms/room-demote/token', { cookie: host.cookie });
    await callJson(app, 'POST', '/voice/rooms/room-demote/token', { cookie: speaker.cookie });
    await callJson(
      app,
      'POST',
      `/voice/rooms/room-demote/promote/${encodeURIComponent(speaker.payload.account)}`,
      { cookie: host.cookie },
    );
    resetRoomServiceClientCalls();

    const demote = await callJson(
      app,
      'POST',
      `/voice/rooms/room-demote/demote/${encodeURIComponent(speaker.payload.account)}`,
      { cookie: host.cookie },
    );
    expect(demote.response.status).toBe(200);
    expect(demote.body.speakers).toHaveLength(0);

    expect(roomServiceClientCalls.updateParticipant).toHaveLength(1);
    expect(roomServiceClientCalls.updateParticipant[0].permissions.canPublish).toBe(false);
  });

  it('blocks the host from demoting themselves', async () => {
    const host = await registerFresh('demote-self-host');
    await callJson(app, 'POST', '/voice/rooms/room-demote-self/token', { cookie: host.cookie });

    const res = await callJson(
      app,
      'POST',
      `/voice/rooms/room-demote-self/demote/${encodeURIComponent(host.payload.account)}`,
      { cookie: host.cookie },
    );
    expect(res.response.status).toBe(400);
  });
});
