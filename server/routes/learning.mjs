import { zValidator } from '@hono/zod-validator';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
} from '../lib/auth.mjs';
import { buildResponseSnapshot, loadSnapshot, saveSnapshot } from '../lib/snapshot.mjs';
import { courseRuntimePutSchema } from '../schemas.mjs';

function validationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Missing course runtime payload.' }, 400);
}

export function registerLearningRoutes(app) {
  app.get('/learning/course-runtime', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    const account = session?.account ?? null;
    const user = account ? findUser(account) : null;
    const snapshot = buildResponseSnapshot(account, user, session);
    return c.json(snapshot.courseRuntime);
  });

  app.put(
    '/learning/course-runtime/:courseId',
    zValidator('json', courseRuntimePutSchema, validationFailure),
    (c) => {
      const courseId = c.req.param('courseId');
      const sessionContext = getRequestSessionContext(c);
      applyClearedCookieIfNeeded(c, sessionContext);
      const { session } = sessionContext;
      if (!session) {
        return c.json({ error: 'Authentication required.' }, 401);
      }

      const payload = c.req.valid('json');
      if (!courseId || !payload?.runtime) {
        return c.json({ error: 'Missing course runtime payload.' }, 400);
      }

      const account = session.account;
      const user = account ? findUser(account) : null;
      const snapshot = loadSnapshot(account, user);
      const nextSnapshot = {
        ...snapshot,
        courseRuntime: {
          ...snapshot.courseRuntime,
          [courseId]: payload.runtime,
        },
      };
      saveSnapshot(account, nextSnapshot, user);
      return c.json(nextSnapshot.courseRuntime);
    },
  );
}
