// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, call, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-profile-');
process.env.AMAS_API_DATA_DIR = dataDir;
// Longer TTL here — this file isn't about expiry semantics.
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let db;
let closeDatabase;

let accountCounter = 0;
function nextUser(prefix = 'pia') {
  accountCounter += 1;
  return {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: 'Pia',
    mode: 'register',
  };
}

async function registerAndGetCookie(prefix = 'pia') {
  const payload = nextUser(prefix);
  const res = await callJson(app, 'POST', '/auth/register', { json: payload });
  return { cookie: res.cookie, payload };
}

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

describe('GET /profile', () => {
  it('returns the default profile when anonymous', async () => {
    const { response, body } = await callJson(app, 'GET', '/profile');
    expect(response.status).toBe(200);
    expect(body.name).toBe('AMAS 学员');
    expect(body.role).toBe('亚洲宣教神学院 学员');
  });

  it('returns the account-backed profile when authed', async () => {
    const { cookie, payload } = await registerAndGetCookie();
    const { response, body } = await callJson(app, 'GET', '/profile', { cookie });
    expect(response.status).toBe(200);
    expect(body.name).toBe('Pia');
    expect(body.email).toBe(payload.account);
    expect(body.role).toBe('M.Div 学员');
  });
});

describe('PUT /profile', () => {
  it('persists the profile for an authed user and updates displayName', async () => {
    const { cookie, payload } = await registerAndGetCookie();
    const { response, body } = await callJson(app, 'PUT', '/profile', {
      cookie,
      json: {
        name: 'Priscilla',
        role: 'M.Div 学员',
        bio: 'Serving in Bangkok.',
        email: payload.account,
        location: 'Bangkok',
      },
    });
    expect(response.status).toBe(200);
    expect(body.name).toBe('Priscilla');

    const row = db
      .prepare('SELECT displayName FROM users WHERE account = ?')
      .get(payload.account);
    expect(row.displayName).toBe('Priscilla');

    // GET sees the updated profile.
    const getRes = await callJson(app, 'GET', '/profile', { cookie });
    expect(getRes.body.name).toBe('Priscilla');
  });

  it('returns 401 when called without a session cookie', async () => {
    const { response, body } = await callJson(app, 'PUT', '/profile', {
      json: {
        name: 'Nobody',
        role: '',
        bio: '',
        email: '',
        location: '',
      },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('returns 400 when body is missing required fields', async () => {
    const { cookie } = await registerAndGetCookie();
    const { response } = await callJson(app, 'PUT', '/profile', {
      cookie,
      json: { name: 'Only a name' },
    });
    expect(response.status).toBe(400);
  });
});
