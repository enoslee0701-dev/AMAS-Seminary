import { zValidator } from '@hono/zod-validator';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
} from '../lib/auth.mjs';
import { buildResponseSnapshot, loadSnapshot, saveSnapshot } from '../lib/snapshot.mjs';
import { libraryRuntimePutSchema } from '../schemas.mjs';

function validationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Missing library runtime payload.' }, 400);
}

export function registerLibraryRoutes(app) {
  app.get('/library/runtime', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    const account = session?.account ?? null;
    const user = account ? findUser(account) : null;
    const snapshot = buildResponseSnapshot(account, user, session);
    return c.json(snapshot.libraryRuntime);
  });

  app.put(
    '/library/runtime/:resourceId',
    zValidator('json', libraryRuntimePutSchema, validationFailure),
    (c) => {
      const resourceId = c.req.param('resourceId');
      const sessionContext = getRequestSessionContext(c);
      applyClearedCookieIfNeeded(c, sessionContext);
      const { session } = sessionContext;
      if (!session) {
        return c.json({ error: 'Authentication required.' }, 401);
      }

      const payload = c.req.valid('json');
      if (!resourceId || !payload?.runtime) {
        return c.json({ error: 'Missing library runtime payload.' }, 400);
      }

      const account = session.account;
      const user = account ? findUser(account) : null;
      const snapshot = loadSnapshot(account, user);
      const nextSnapshot = {
        ...snapshot,
        libraryRuntime: {
          ...snapshot.libraryRuntime,
          [resourceId]: payload.runtime,
        },
      };
      saveSnapshot(account, nextSnapshot, user);
      return c.json(nextSnapshot.libraryRuntime);
    },
  );
}
