import { zValidator } from '@hono/zod-validator';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
  updateUserDisplayName,
} from '../lib/auth.mjs';
import { buildResponseSnapshot, loadSnapshot, saveSnapshot } from '../lib/snapshot.mjs';
import { profileSchema } from '../schemas.mjs';

function validationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Missing profile fields.' }, 400);
}

export function registerProfileRoutes(app) {
  app.get('/profile', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    const account = session?.account ?? null;
    const user = account ? findUser(account) : null;
    const snapshot = buildResponseSnapshot(account, user, session);
    return c.json(snapshot.profile);
  });

  app.put('/profile', zValidator('json', profileSchema, validationFailure), (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }

    const payload = c.req.valid('json');
    const account = session.account;
    const user = account ? findUser(account) : null;
    const currentSnapshot = loadSnapshot(account, user);
    const nextSnapshot = {
      ...currentSnapshot,
      profile: payload,
    };
    saveSnapshot(account, nextSnapshot, user);
    if (account && typeof payload.name === 'string') {
      updateUserDisplayName(account, payload.name);
    }
    return c.json(nextSnapshot.profile);
  });
}
