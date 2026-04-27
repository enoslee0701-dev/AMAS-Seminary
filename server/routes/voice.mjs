// Voice room routes. Phase 2 enforces real listener / speaker roles backed by
// LiveKit's RoomServiceClient + a small SQLite "who's the host / who got
// promoted" ledger.
//
// Token endpoint:
//   - First joiner of a previously-unknown roomId becomes the host (canPublish
//     true). The host's account is recorded in voice_room_state.
//   - Subsequent joiners are listeners (canPublish false) unless the host has
//     already promoted them (row in voice_room_speakers).
//   - When LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are missing the
//     route returns 503 — same shape Phase 1 used so the UI keeps its mock
//     fallback.
//
// Role mutation endpoints (request/cancel/promote/demote/decline) authenticate
// via the existing session cookie, mutate the SQLite ledger, and (for the
// promote/demote pair) call RoomServiceClient.updateParticipant so already-
// connected clients get a ParticipantPermissionsChanged event in real time.
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { getDatabase } from '../db.mjs';
import { applyClearedCookieIfNeeded, getRequestSessionContext } from '../lib/auth.mjs';

// Restrict roomId to a LiveKit-safe slug. Rejects path traversal, separators,
// anything non-ASCII, and anything longer than 64 chars.
const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

const LIVEKIT_NOT_CONFIGURED_ERROR =
  'Voice rooms are not configured. Set LIVEKIT_API_KEY and LIVEKIT_API_SECRET.';

// Identities are echoed verbatim into the JWT `sub` and are shown to other
// participants. Collapse anything that isn't URL-safe to an underscore so the
// stock `account` value (usually an email address) survives the trip.
function sanitizeIdentity(rawAccount) {
  if (typeof rawAccount !== 'string' || !rawAccount.trim()) {
    return 'amas-user';
  }
  const cleaned = rawAccount.trim().replace(/[^a-zA-Z0-9_.\-@]/g, '_');
  // LiveKit identity cap is 256 chars — our sessions are much smaller, but
  // clamp defensively so a degenerate input can't produce an oversized token.
  return cleaned.slice(0, 128) || 'amas-user';
}

function livekitEnv() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) {
    return null;
  }
  return { url, apiKey, apiSecret };
}

// LiveKit Cloud hands us the realtime URL (`wss://...`) but the
// RoomServiceClient is an HTTPS-on-top-of-Twirp REST client. The SDK accepts
// both shapes in practice, but to keep things explicit we normalize wss/ws to
// https/http here so the management API call goes to the right scheme.
function toRoomServiceUrl(url) {
  if (typeof url !== 'string') return url;
  if (url.startsWith('wss://')) return `https://${url.slice('wss://'.length)}`;
  if (url.startsWith('ws://')) return `http://${url.slice('ws://'.length)}`;
  return url;
}

function buildRoomServiceClient(env) {
  return new RoomServiceClient(toRoomServiceUrl(env.url), env.apiKey, env.apiSecret);
}

// ---------------------------------------------------------------------------
// SQLite helpers
// ---------------------------------------------------------------------------

function loadRoomStateRow(roomId) {
  return getDatabase()
    .prepare('SELECT roomId, hostAccount, createdAt, updatedAt FROM voice_room_state WHERE roomId = ?')
    .get(roomId);
}

function loadSpeakerRows(roomId) {
  return getDatabase()
    .prepare(
      'SELECT account, promotedAt FROM voice_room_speakers WHERE roomId = ? ORDER BY promotedAt ASC',
    )
    .all(roomId);
}

function loadPendingRequestRows(roomId) {
  return getDatabase()
    .prepare(
      'SELECT account, requestedAt FROM voice_room_speaker_requests WHERE roomId = ? ORDER BY requestedAt ASC',
    )
    .all(roomId);
}

function isSpeaker(roomId, account) {
  const row = getDatabase()
    .prepare('SELECT 1 FROM voice_room_speakers WHERE roomId = ? AND account = ?')
    .get(roomId, account);
  return Boolean(row);
}

function hasPendingRequest(roomId, account) {
  const row = getDatabase()
    .prepare('SELECT 1 FROM voice_room_speaker_requests WHERE roomId = ? AND account = ?')
    .get(roomId, account);
  return Boolean(row);
}

function ensureRoomState(roomId, joiningAccount) {
  const db = getDatabase();
  const existing = loadRoomStateRow(roomId);
  if (existing) {
    return { state: existing, hostAssigned: false };
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO voice_room_state (roomId, hostAccount, createdAt, updatedAt)
     VALUES (?, ?, ?, ?)`,
  ).run(roomId, joiningAccount, now, now);
  return {
    state: { roomId, hostAccount: joiningAccount, createdAt: now, updatedAt: now },
    hostAssigned: true,
  };
}

function resolveCurrentUserRole(state, account) {
  if (!state || !account) return 'listener';
  if (state.hostAccount === account) return 'host';
  if (isSpeaker(state.roomId, account)) return 'speaker';
  return 'listener';
}

function buildStatePayload(roomId, viewerAccount) {
  const state = loadRoomStateRow(roomId);
  const speakers = loadSpeakerRows(roomId).map((row) => ({
    account: row.account,
    promotedAt: row.promotedAt,
  }));
  const pendingRequests = loadPendingRequestRows(roomId).map((row) => ({
    account: row.account,
    requestedAt: row.requestedAt,
  }));
  let currentUserRole = null;
  if (viewerAccount) {
    if (!state) {
      currentUserRole = 'listener';
    } else if (state.hostAccount === viewerAccount) {
      currentUserRole = 'host';
    } else if (speakers.some((entry) => entry.account === viewerAccount)) {
      currentUserRole = 'speaker';
    } else {
      currentUserRole = 'listener';
    }
  }
  return {
    hostAccount: state?.hostAccount ?? null,
    speakers,
    pendingRequests,
    currentUserRole,
  };
}

function touchRoomState(roomId) {
  const now = new Date().toISOString();
  getDatabase()
    .prepare('UPDATE voice_room_state SET updatedAt = ? WHERE roomId = ?')
    .run(now, roomId);
}

function consumeSpeakerRequest(roomId, account) {
  getDatabase()
    .prepare('DELETE FROM voice_room_speaker_requests WHERE roomId = ? AND account = ?')
    .run(roomId, account);
}

function insertSpeakerRow(roomId, account, promotedBy) {
  const promotedAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT OR REPLACE INTO voice_room_speakers (roomId, account, promotedBy, promotedAt)
       VALUES (?, ?, ?, ?)`,
    )
    .run(roomId, account, promotedBy, promotedAt);
}

function deleteSpeakerRow(roomId, account) {
  getDatabase()
    .prepare('DELETE FROM voice_room_speakers WHERE roomId = ? AND account = ?')
    .run(roomId, account);
}

function insertSpeakerRequestRow(roomId, account) {
  const requestedAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT OR IGNORE INTO voice_room_speaker_requests (roomId, account, requestedAt)
       VALUES (?, ?, ?)`,
    )
    .run(roomId, account, requestedAt);
}

// ---------------------------------------------------------------------------
// Auth + roomId guards
// ---------------------------------------------------------------------------

function requireAuthAndRoomId(c) {
  const sessionContext = getRequestSessionContext(c);
  applyClearedCookieIfNeeded(c, sessionContext);
  const { session } = sessionContext;
  if (!session) {
    return { error: c.json({ error: 'Authentication required.' }, 401) };
  }
  const rawRoomId = c.req.param('roomId') ?? '';
  if (!ROOM_ID_PATTERN.test(rawRoomId)) {
    return { error: c.json({ error: 'Invalid roomId.' }, 400) };
  }
  return { session, roomId: rawRoomId };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function registerVoiceRoutes(app) {
  // POST /voice/rooms/:roomId/token
  // Mints a LiveKit access token. Side-effect: registers the caller as host on
  // first-join. Subsequent joiners get canPublish based on the speaker ledger.
  app.post('/voice/rooms/:roomId/token', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;

    const env = livekitEnv();
    if (!env) {
      return c.json({ error: LIVEKIT_NOT_CONFIGURED_ERROR }, 503);
    }

    const { session, roomId } = guard;
    const account = session.account;
    const { state } = ensureRoomState(roomId, account);

    // The host always gets canPublish. Otherwise consult the speaker ledger.
    const isHost = state.hostAccount === account;
    const canPublish = isHost || isSpeaker(roomId, account);

    const identity = sanitizeIdentity(account);
    const accessToken = new AccessToken(env.apiKey, env.apiSecret, {
      identity,
      ttl: 60 * 60, // 1 hour
    });
    accessToken.addGrant({
      roomJoin: true,
      room: roomId,
      canPublish,
      canSubscribe: true,
      canPublishData: true,
    });
    const token = await accessToken.toJwt();

    return c.json({
      token,
      url: env.url,
      roomName: roomId,
      identity,
    });
  });

  // GET /voice/rooms/:roomId/state
  // Returns the host + speaker + pending-request triple so the UI can render
  // the right buttons and chip without re-deriving from the mock state.
  app.get('/voice/rooms/:roomId/state', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const { session, roomId } = guard;
    return c.json(buildStatePayload(roomId, session.account));
  });

  // POST /voice/rooms/:roomId/request-speaker
  // Caller must NOT already be host or speaker. Idempotent — repeat calls just
  // re-return the current state without erroring.
  app.post('/voice/rooms/:roomId/request-speaker', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const { session, roomId } = guard;
    const account = session.account;

    const stateRow = loadRoomStateRow(roomId);
    if (stateRow && stateRow.hostAccount === account) {
      return c.json({ error: 'Host cannot request to speak.' }, 400);
    }
    if (isSpeaker(roomId, account)) {
      return c.json({ error: 'Already a speaker.' }, 400);
    }
    insertSpeakerRequestRow(roomId, account);
    return c.json(buildStatePayload(roomId, account));
  });

  // POST /voice/rooms/:roomId/cancel-speaker-request
  app.post('/voice/rooms/:roomId/cancel-speaker-request', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const { session, roomId } = guard;
    consumeSpeakerRequest(roomId, session.account);
    return c.json(buildStatePayload(roomId, session.account));
  });

  // POST /voice/rooms/:roomId/promote/:account
  // Host-only. Inserts speaker row, drops any pending request, and pushes the
  // permission change to LiveKit so the connected client gets a real-time
  // ParticipantPermissionsChanged event.
  app.post('/voice/rooms/:roomId/promote/:account', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const env = livekitEnv();
    if (!env) {
      return c.json({ error: LIVEKIT_NOT_CONFIGURED_ERROR }, 503);
    }

    const { session, roomId } = guard;
    const stateRow = loadRoomStateRow(roomId);
    if (!stateRow || stateRow.hostAccount !== session.account) {
      return c.json({ error: 'Only the host can promote speakers.' }, 403);
    }
    const targetAccount = c.req.param('account') ?? '';
    if (!targetAccount) {
      return c.json({ error: 'Missing target account.' }, 400);
    }
    if (targetAccount === session.account) {
      return c.json({ error: 'Host already has speaker permission.' }, 400);
    }

    insertSpeakerRow(roomId, targetAccount, session.account);
    consumeSpeakerRequest(roomId, targetAccount);
    touchRoomState(roomId);

    // Push the permission change to LiveKit. If the user isn't currently
    // connected the call will fail; we swallow that since the persisted
    // speaker row will take effect on the user's next join (which re-mints a
    // token with canPublish: true).
    try {
      const svc = buildRoomServiceClient(env);
      await svc.updateParticipant(roomId, sanitizeIdentity(targetAccount), undefined, {
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      });
    } catch {
      // Tolerate "participant not found" — see comment above.
    }

    return c.json(buildStatePayload(roomId, session.account));
  });

  // POST /voice/rooms/:roomId/demote/:account
  // Host-only. Removes the speaker row + pushes canPublish:false to LiveKit.
  app.post('/voice/rooms/:roomId/demote/:account', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const env = livekitEnv();
    if (!env) {
      return c.json({ error: LIVEKIT_NOT_CONFIGURED_ERROR }, 503);
    }

    const { session, roomId } = guard;
    const stateRow = loadRoomStateRow(roomId);
    if (!stateRow || stateRow.hostAccount !== session.account) {
      return c.json({ error: 'Only the host can demote speakers.' }, 403);
    }
    const targetAccount = c.req.param('account') ?? '';
    if (!targetAccount) {
      return c.json({ error: 'Missing target account.' }, 400);
    }
    if (targetAccount === session.account) {
      return c.json({ error: 'Host cannot demote themselves.' }, 400);
    }

    deleteSpeakerRow(roomId, targetAccount);
    touchRoomState(roomId);

    try {
      const svc = buildRoomServiceClient(env);
      await svc.updateParticipant(roomId, sanitizeIdentity(targetAccount), undefined, {
        canPublish: false,
        canSubscribe: true,
        canPublishData: true,
      });
    } catch {
      // See promote — connection may already be gone.
    }

    return c.json(buildStatePayload(roomId, session.account));
  });

  // POST /voice/rooms/:roomId/decline-request/:account
  // Host-only. Drops the pending request without promoting.
  app.post('/voice/rooms/:roomId/decline-request/:account', async (c) => {
    const guard = requireAuthAndRoomId(c);
    if (guard.error) return guard.error;
    const { session, roomId } = guard;
    const stateRow = loadRoomStateRow(roomId);
    if (!stateRow || stateRow.hostAccount !== session.account) {
      return c.json({ error: 'Only the host can decline requests.' }, 403);
    }
    const targetAccount = c.req.param('account') ?? '';
    if (!targetAccount) {
      return c.json({ error: 'Missing target account.' }, 400);
    }
    consumeSpeakerRequest(roomId, targetAccount);
    return c.json(buildStatePayload(roomId, session.account));
  });
}
