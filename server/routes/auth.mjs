import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { randomUUID } from 'node:crypto';
import { getDatabase } from '../db.mjs';
import {
  applyClearedCookieIfNeeded,
  buildAuthSession,
  clearSessionCookie,
  deleteSessionRow,
  findUser,
  getRequestSessionContext,
  insertUser,
  newSessionToken,
  refreshAuthSession,
  saveSessionRow,
  setSessionCookie,
  verifyPasswordAndUpgradeIfLegacy,
} from '../lib/auth.mjs';
import { loadSnapshot, normalizeSnapshot, saveSnapshot, createDefaultSnapshot } from '../lib/snapshot.mjs';
import { authCredentialsSchema, professorApplicationSchema } from '../schemas.mjs';

function badRequest(c, message) {
  return c.json({ error: message }, 400);
}

function invalidCredentials(c) {
  return c.json({ error: 'Invalid account or password.' }, 401);
}

function validationFailure(result, c) {
  if (result.success) return;
  // Mirror the legacy wire format — 400 with a single "error" string.
  return badRequest(c, 'Missing account, password, or degree.');
}

function professorValidationFailure(result, c) {
  if (result.success) return;
  return badRequest(c, 'Missing professor application fields.');
}

export function registerAuthRoutes(app) {
  app.get('/auth/session', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    return c.json(sessionContext.session ?? null);
  });

  app.post('/auth/refresh', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { sessionId, session } = sessionContext;
    if (!session || !sessionId) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const nextSession = refreshAuthSession(session);
    saveSessionRow(sessionId, nextSession);
    setSessionCookie(c, sessionId);
    return c.json(nextSession);
  });

  app.post('/auth/login', zValidator('json', authCredentialsSchema, validationFailure), async (c) => {
    const payload = c.req.valid('json');
    const user = findUser(payload.account);
    if (!user) return invalidCredentials(c);

    const { matches } = await verifyPasswordAndUpgradeIfLegacy(user, payload.password);
    if (!matches) return invalidCredentials(c);

    const nextSession = buildAuthSession({ account: user.account, degree: user.degree, role: user.role });
    const nextSessionId = newSessionToken();
    saveSessionRow(nextSessionId, nextSession);
    // Touch the snapshot so the stored profile reflects the current user row.
    saveSnapshot(user.account, loadSnapshot(user.account, user), user);
    setSessionCookie(c, nextSessionId);
    return c.json(nextSession);
  });

  app.post('/auth/register', zValidator('json', authCredentialsSchema, validationFailure), (c) => {
    const payload = c.req.valid('json');
    const existing = findUser(payload.account);
    if (existing) {
      return c.json({ error: 'Account already exists.' }, 409);
    }

    const nextUser = insertUser({
      account: payload.account,
      password: payload.password,
      degree: payload.degree,
      displayName: payload.displayName,
    });

    const nextSession = buildAuthSession({
      account: nextUser.account,
      degree: nextUser.degree,
      role: nextUser.role,
    });
    const nextSessionId = newSessionToken();
    saveSessionRow(nextSessionId, nextSession);

    const initialSnapshot = normalizeSnapshot(createDefaultSnapshot(), {
      profile: {
        name: nextUser.displayName,
        role: `${nextUser.degree} 学员`,
        email: nextUser.account,
      },
    });
    saveSnapshot(nextUser.account, initialSnapshot, nextUser);

    setSessionCookie(c, nextSessionId);
    return c.json(nextSession);
  });

  app.post('/auth/logout', (c) => {
    const { sessionId } = getRequestSessionContext(c);
    if (sessionId) {
      deleteSessionRow(sessionId);
    }
    clearSessionCookie(c);
    c.status(204);
    return c.body(null);
  });

  app.post(
    '/auth/professor-applications',
    zValidator('json', professorApplicationSchema, professorValidationFailure),
    (c) => {
      const payload = c.req.valid('json');
      const receipt = {
        submittedAt: new Date().toISOString(),
        status: 'submitted',
      };
      const db = getDatabase();
      db.prepare(
        `INSERT INTO professor_applications (id, name, email, institution, focus, submittedAt, status, payloadJson)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        randomUUID(),
        payload.name,
        payload.email,
        payload.institution ?? null,
        payload.focus,
        receipt.submittedAt,
        receipt.status,
        JSON.stringify({ ...payload, ...receipt }),
      );
      return c.json(receipt);
    },
  );
}
