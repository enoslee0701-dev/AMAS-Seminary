import { zValidator } from '@hono/zod-validator';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
  updateUserDegree,
  updateUserDisplayName,
} from '../lib/auth.mjs';
import {
  anonymousAccount,
  buildResponseSnapshot,
  normalizeSnapshot,
  saveSnapshot,
} from '../lib/snapshot.mjs';
import { snapshotPutSchema } from '../schemas.mjs';

function validationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Invalid snapshot payload.' }, 400);
}

export function registerSyncRoutes(app) {
  app.get('/sync/snapshot', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    const account = session?.account ?? null;
    const user = account ? findUser(account) : null;
    return c.json(buildResponseSnapshot(account, user, session));
  });

  app.put('/sync/snapshot', zValidator('json', snapshotPutSchema, validationFailure), (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }

    const payload = c.req.valid('json');
    const currentAccount = session.account;
    const payloadAccount =
      typeof payload?.authSession?.account === 'string' ? payload.authSession.account.trim() : null;
    const targetAccount = payloadAccount || currentAccount;
    const user = targetAccount ? findUser(targetAccount) : null;

    saveSnapshot(targetAccount ?? anonymousAccount, normalizeSnapshot(payload), user);

    if (targetAccount) {
      if (typeof payload?.profile?.name === 'string') {
        updateUserDisplayName(targetAccount, payload.profile.name);
      }
      if (typeof payload?.authSession?.degree === 'string') {
        updateUserDegree(targetAccount, payload.authSession.degree);
      }
    }

    const refreshedUser = targetAccount ? findUser(targetAccount) : null;
    const responseSession =
      session && targetAccount === session.account ? session : payload?.authSession ?? null;
    return c.json(buildResponseSnapshot(targetAccount, refreshedUser, responseSession));
  });
}
