// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, call, callJson } from './helpers.mjs';

// Env must be set BEFORE we import the app — `db.mjs` caches a singleton and
// `auth.mjs` reads TTL on each call but the DB path is locked at first use.
const { dir: dataDir, cleanup } = createTempDataDir('amas-auth-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '200';

let app;
let db;
let closeDatabase;

beforeAll(async () => {
  vi.resetModules();
  const mod = await import('./helpers.mjs');
  const loaded = await mod.loadApp();
  app = loaded.app;
  db = loaded.db;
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

const registerPayload = {
  account: 'alice@amas.local',
  password: 'open-sesame',
  degree: 'M.Div',
  displayName: 'Alice',
  mode: 'register',
};

describe('POST /auth/register', () => {
  it('creates a new account and returns a session + cookie', async () => {
    const { response, body, cookie } = await callJson(app, 'POST', '/auth/register', {
      json: registerPayload,
    });
    expect(response.status).toBe(200);
    expect(body.account).toBe(registerPayload.account);
    expect(body.role).toBe('student');
    expect(body.degree).toBe(registerPayload.degree);
    expect(typeof body.lastAuthenticatedAt).toBe('string');
    expect(cookie).toMatch(/^amas_session_id=/);
  });

  it('returns 409 on duplicate account', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/register', {
      json: registerPayload,
    });
    expect(response.status).toBe(409);
    expect(body).toEqual({ error: 'Account already exists.' });
  });

  it('returns 400 on malformed body (missing degree)', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/register', {
      json: { account: 'bob@amas.local', password: 'hunter2' },
    });
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: 'Missing account, password, or degree.' });
  });

});

describe('POST /auth/login', () => {
  it('succeeds with correct password and issues a fresh session cookie', async () => {
    const { response, body, cookie } = await callJson(app, 'POST', '/auth/login', {
      json: registerPayload,
    });
    expect(response.status).toBe(200);
    expect(body.account).toBe(registerPayload.account);
    expect(cookie).toMatch(/^amas_session_id=/);
  });

  it('returns 401 on wrong password', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/login', {
      json: { ...registerPayload, password: 'nope' },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Invalid account or password.' });
  });

  it('returns 401 for unknown account', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/login', {
      json: { ...registerPayload, account: 'ghost@amas.local' },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Invalid account or password.' });
  });

  it('returns 400 on malformed body', async () => {
    const { response } = await callJson(app, 'POST', '/auth/login', {
      json: { account: 'x' },
    });
    expect(response.status).toBe(400);
  });

});

describe('GET /auth/session', () => {
  it('returns null with no cookie', async () => {
    const { response, body } = await callJson(app, 'GET', '/auth/session');
    expect(response.status).toBe(200);
    expect(body).toBeNull();
  });

  it('returns the session JSON with a valid cookie', async () => {
    const login = await callJson(app, 'POST', '/auth/login', { json: registerPayload });
    const { response, body } = await callJson(app, 'GET', '/auth/session', {
      cookie: login.cookie,
    });
    expect(response.status).toBe(200);
    expect(body.account).toBe(registerPayload.account);
  });

  it('returns null + clears cookie when the cookie is unknown to the DB', async () => {
    const response = await call(app, 'GET', '/auth/session', {
      cookie: 'amas_session_id=not-a-real-token',
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toBeNull();
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/Max-Age=0/);
  });

  it('returns null after the session TTL elapses', async () => {
    const login = await callJson(app, 'POST', '/auth/login', { json: registerPayload });
    // TTL is 200ms from setup — wait past it.
    await new Promise((r) => setTimeout(r, 300));
    const response = await call(app, 'GET', '/auth/session', { cookie: login.cookie });
    const body = await response.json();
    expect(body).toBeNull();
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/Max-Age=0/);
  });
});

describe('POST /auth/refresh', () => {
  it('extends the session expiry when called with a valid cookie', async () => {
    const login = await callJson(app, 'POST', '/auth/login', { json: registerPayload });
    const originalExpiresAt = login.body.expiresAt;
    // Wait just enough to guarantee a different lastAuthenticatedAt timestamp.
    await new Promise((r) => setTimeout(r, 10));
    const { response, body, cookie } = await callJson(app, 'POST', '/auth/refresh', {
      cookie: login.cookie,
    });
    expect(response.status).toBe(200);
    expect(body.account).toBe(registerPayload.account);
    expect(body.expiresAt).not.toBe(originalExpiresAt);
    expect(cookie).toMatch(/^amas_session_id=/);
  });

  it('returns 401 with no cookie', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/refresh');
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('returns 401 when the session has expired', async () => {
    const login = await callJson(app, 'POST', '/auth/login', { json: registerPayload });
    await new Promise((r) => setTimeout(r, 300));
    const { response } = await callJson(app, 'POST', '/auth/refresh', { cookie: login.cookie });
    expect(response.status).toBe(401);
  });
});

describe('POST /auth/logout', () => {
  it('returns 204 and clears the cookie', async () => {
    const login = await callJson(app, 'POST', '/auth/login', { json: registerPayload });
    const response = await call(app, 'POST', '/auth/logout', { cookie: login.cookie });
    expect(response.status).toBe(204);
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/Max-Age=0/);
    // The session row should be gone.
    const token = decodeURIComponent((login.cookie ?? '').split('=', 2)[1] ?? '');
    const row = db.prepare('SELECT token FROM sessions WHERE token = ?').get(token);
    expect(row).toBeUndefined();
  });

  it('is idempotent with no cookie (still 204 + clears)', async () => {
    const response = await call(app, 'POST', '/auth/logout');
    expect(response.status).toBe(204);
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/Max-Age=0/);
  });
});

describe('POST /auth/change-password', () => {
  // Per-test account so we can mutate the password without breaking the shared
  // `registerPayload` user that other suites rely on.
  const account = 'pw-change@amas.local';
  const original = 'orig-secret-1';
  const updated = 'fresh-secret-2';

  async function freshLogin() {
    // Idempotent setup: register if missing, otherwise reset the password by
    // re-registering after a delete. We just need a known starting hash here.
    await callJson(app, 'POST', '/auth/register', {
      json: {
        account,
        password: original,
        degree: 'M.Div',
        displayName: 'PW Tester',
        mode: 'register',
      },
    });
    const login = await callJson(app, 'POST', '/auth/login', {
      json: { account, password: original, degree: 'M.Div', mode: 'login' },
    });
    return login;
  }

  it('returns 401 when the caller has no session cookie', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/change-password', {
      json: { currentPassword: 'whatever', newPassword: 'newsecret' },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('returns 400 when newPassword is shorter than 6 chars', async () => {
    const login = await freshLogin();
    const { response } = await callJson(app, 'POST', '/auth/change-password', {
      cookie: login.cookie,
      json: { currentPassword: original, newPassword: 'abc' },
    });
    expect(response.status).toBe(400);
  });

  it('returns 401 when currentPassword does not match', async () => {
    const login = await freshLogin();
    const { response, body } = await callJson(app, 'POST', '/auth/change-password', {
      cookie: login.cookie,
      json: { currentPassword: 'wrong-current', newPassword: updated },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Current password is incorrect.' });
  });

  it('rotates the password on success — old fails, new succeeds', async () => {
    const login = await freshLogin();
    const { response, body } = await callJson(app, 'POST', '/auth/change-password', {
      cookie: login.cookie,
      json: { currentPassword: original, newPassword: updated },
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true });

    // Old password no longer works.
    const oldLogin = await callJson(app, 'POST', '/auth/login', {
      json: { account, password: original, degree: 'M.Div', mode: 'login' },
    });
    expect(oldLogin.response.status).toBe(401);

    // New password works.
    const newLogin = await callJson(app, 'POST', '/auth/login', {
      json: { account, password: updated, degree: 'M.Div', mode: 'login' },
    });
    expect(newLogin.response.status).toBe(200);
  });
});

describe('DELETE /auth/account', () => {
  const account = 'delete-me@amas.local';
  const password = 'temp-password';

  async function registerAndLogin() {
    await callJson(app, 'POST', '/auth/register', {
      json: { account, password, degree: 'B.Th', displayName: 'Deletable', mode: 'register' },
    });
    return callJson(app, 'POST', '/auth/login', {
      json: { account, password, degree: 'B.Th', mode: 'login' },
    });
  }

  it('returns 401 when the caller has no session cookie', async () => {
    const { response, body } = await callJson(app, 'DELETE', '/auth/account', {
      json: { confirmText: 'DELETE' },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('returns 400 when confirmText is not the literal "DELETE"', async () => {
    const login = await registerAndLogin();
    const { response, body } = await callJson(app, 'DELETE', '/auth/account', {
      cookie: login.cookie,
      json: { confirmText: 'delete' },
    });
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: 'Confirmation text must be "DELETE".' });
  });

  it('cascades through users/sessions/snapshots and lets the account re-register', async () => {
    const login = await registerAndLogin();

    // Touch a snapshot row so we can prove it gets cleaned up.
    await callJson(app, 'PUT', '/profile', {
      cookie: login.cookie,
      json: {
        name: 'Deletable',
        role: 'B.Th 学员',
        bio: 'about-to-be-erased',
        email: account,
        location: 'Bangkok',
      },
    });

    // Sanity: rows exist before deletion.
    expect(db.prepare('SELECT account FROM users WHERE account = ?').get(account)).toBeDefined();
    expect(db.prepare('SELECT account FROM sessions WHERE account = ?').get(account)).toBeDefined();
    expect(db.prepare('SELECT account FROM snapshots WHERE account = ?').get(account)).toBeDefined();

    const response = await call(app, 'DELETE', '/auth/account', {
      cookie: login.cookie,
      json: { confirmText: 'DELETE' },
    });
    expect(response.status).toBe(204);
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/Max-Age=0/);

    // Cascades: users / sessions / snapshots all gone.
    expect(db.prepare('SELECT account FROM users WHERE account = ?').get(account)).toBeUndefined();
    expect(db.prepare('SELECT account FROM sessions WHERE account = ?').get(account)).toBeUndefined();
    expect(db.prepare('SELECT account FROM snapshots WHERE account = ?').get(account)).toBeUndefined();

    // Login with the deleted credentials must fail.
    const loginAfter = await callJson(app, 'POST', '/auth/login', {
      json: { account, password, degree: 'B.Th', mode: 'login' },
    });
    expect(loginAfter.response.status).toBe(401);

    // Re-registering the same account succeeds (no leftover unique-key clash).
    const reRegister = await callJson(app, 'POST', '/auth/register', {
      json: { account, password: 'brand-new', degree: 'B.Th', displayName: 'Reborn', mode: 'register' },
    });
    expect(reRegister.response.status).toBe(200);
  });
});

describe('POST /auth/professor-applications', () => {
  it('accepts a valid body and appends a row with a receipt', async () => {
    const countBefore = db.prepare('SELECT COUNT(*) AS n FROM professor_applications').get().n;
    const { response, body } = await callJson(app, 'POST', '/auth/professor-applications', {
      json: {
        name: 'Dr. Chen',
        email: 'chen@amas.local',
        focus: 'Missiology',
        institution: 'AMAS',
      },
    });
    expect(response.status).toBe(200);
    expect(body.status).toBe('submitted');
    expect(typeof body.submittedAt).toBe('string');
    const countAfter = db.prepare('SELECT COUNT(*) AS n FROM professor_applications').get().n;
    expect(countAfter).toBe(countBefore + 1);
  });

  it('returns 400 on malformed body', async () => {
    const { response, body } = await callJson(app, 'POST', '/auth/professor-applications', {
      json: { name: 'Missing Fields' },
    });
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: 'Missing professor application fields.' });
  });
});
