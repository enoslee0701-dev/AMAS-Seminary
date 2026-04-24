// Voice room token minting route. Mints short-lived LiveKit access tokens
// scoped to a single roomId for the current session owner.
//
// Phase 1 behavior:
//   - Every authed user gets canPublish + canSubscribe on any sanitized roomId.
//   - Host / speaker / listener permission splits are deferred to Phase 2.
//   - If LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not configured,
//     the route responds 503 so the UI can gracefully fall back to its mock
//     behavior without crashing.
import { AccessToken } from 'livekit-server-sdk';
import { applyClearedCookieIfNeeded, getRequestSessionContext } from '../lib/auth.mjs';

// Restrict roomId to a LiveKit-safe slug. Rejects path traversal, separators,
// anything non-ASCII, and anything longer than 64 chars.
const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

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

export function registerVoiceRoutes(app) {
  app.post('/voice/rooms/:roomId/token', async (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }

    const rawRoomId = c.req.param('roomId') ?? '';
    if (!ROOM_ID_PATTERN.test(rawRoomId)) {
      return c.json({ error: 'Invalid roomId.' }, 400);
    }

    const env = livekitEnv();
    if (!env) {
      return c.json(
        { error: 'Voice rooms are not configured. Set LIVEKIT_API_KEY and LIVEKIT_API_SECRET.' },
        503,
      );
    }

    const identity = sanitizeIdentity(session.account);
    const accessToken = new AccessToken(env.apiKey, env.apiSecret, {
      identity,
      ttl: 60 * 60, // 1 hour
    });
    accessToken.addGrant({
      roomJoin: true,
      room: rawRoomId,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    const token = await accessToken.toJwt();

    return c.json({
      token,
      url: env.url,
      roomName: rawRoomId,
      identity,
    });
  });
}
