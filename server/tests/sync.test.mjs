// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-sync-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'sync') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Sync ${accountCounter}`,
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

afterAll(() => {
  try {
    closeDatabase?.();
  } catch {
    // ignore
  }
  cleanup();
});

describe('GET /sync/snapshot', () => {
  it('returns the default snapshot for an anonymous caller', async () => {
    const { response, body } = await callJson(app, 'GET', '/sync/snapshot');
    expect(response.status).toBe(200);
    expect(body.version).toBe(1);
    expect(body.authSession).toBeNull();
    expect(body.profile.name).toBe('AMAS 学员');
    expect(body.courseRuntime).toEqual({});
    expect(body.libraryRuntime).toEqual({});
  });

  it('returns an account-scoped snapshot for an authed caller', async () => {
    const { cookie, payload } = await registerFresh();
    const { body } = await callJson(app, 'GET', '/sync/snapshot', { cookie });
    expect(body.authSession).not.toBeNull();
    expect(body.authSession.account).toBe(payload.account);
    expect(body.profile.email).toBe(payload.account);
    expect(body.profile.role).toBe('M.Div 学员');
  });
});

describe('PUT /sync/snapshot', () => {
  it('returns 401 when no session cookie is present', async () => {
    const { response, body } = await callJson(app, 'PUT', '/sync/snapshot', {
      json: { version: 1, profile: { name: 'Ghost', role: '', bio: '', email: '', location: '' } },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('strips a client-supplied authSession and echoes the normalized snapshot', async () => {
    const { cookie, payload } = await registerFresh();
    const { response, body } = await callJson(app, 'PUT', '/sync/snapshot', {
      cookie,
      json: {
        version: 1,
        // Client tries to sneak in an authSession — server must strip it during
        // normalize, then re-attach its own session on the response.
        authSession: { account: payload.account, role: 'admin', degree: 'DMin' },
        profile: {
          name: 'Updated Name',
          role: 'M.Div 学员',
          bio: 'New bio',
          email: payload.account,
          location: 'Seoul',
        },
        courseRuntime: { 'intro-101': { currentLessonId: 'lesson-1' } },
        libraryRuntime: { 'book-a': { favorite: true } },
        posts: [{ id: 'p-1' }],
      },
    });
    expect(response.status).toBe(200);
    // authSession on the response reflects the real server session (not the
    // client-sent forgery).
    expect(body.authSession.account).toBe(payload.account);
    expect(body.authSession.role).toBe('student');
    // Normalized snapshot echoes what was persisted, not the client authSession.
    expect(body.profile.name).toBe('Updated Name');
    expect(body.profile.location).toBe('Seoul');
    expect(body.courseRuntime['intro-101']).toEqual({ currentLessonId: 'lesson-1' });
    expect(body.libraryRuntime['book-a']).toEqual({ favorite: true });
    expect(body.posts).toEqual([{ id: 'p-1' }]);
  });

  it('persists across a subsequent GET', async () => {
    const { cookie, payload } = await registerFresh();
    await callJson(app, 'PUT', '/sync/snapshot', {
      cookie,
      json: {
        version: 1,
        profile: {
          name: 'Persisted',
          role: 'M.Div 学员',
          bio: '',
          email: payload.account,
          location: 'Taipei',
        },
        courseRuntime: { c1: { currentLessonId: 'l-1' } },
      },
    });
    const { body } = await callJson(app, 'GET', '/sync/snapshot', { cookie });
    expect(body.profile.name).toBe('Persisted');
    expect(body.profile.location).toBe('Taipei');
    expect(body.courseRuntime.c1).toEqual({ currentLessonId: 'l-1' });
  });

  it('returns 400 on malformed body', async () => {
    const { cookie } = await registerFresh();
    const { response } = await callJson(app, 'PUT', '/sync/snapshot', {
      cookie,
      // profile is supposed to be an object with string fields; string here is
      // not a valid profile shape per profileSchema.
      json: { profile: 'not-an-object' },
    });
    expect(response.status).toBe(400);
  });

  it('ignores a forged payload.authSession.account and writes under the session owner', async () => {
    const alice = await registerFresh('alice');
    const bob = await registerFresh('bob');

    // Alice establishes a baseline snapshot.
    await callJson(app, 'PUT', '/sync/snapshot', {
      cookie: alice.cookie,
      json: {
        version: 1,
        profile: {
          name: 'Alice Baseline',
          role: 'M.Div 学员',
          bio: '',
          email: alice.payload.account,
          location: 'Bangkok',
        },
      },
    });

    // Bob tries to hijack Alice's slot by forging authSession.account.
    await callJson(app, 'PUT', '/sync/snapshot', {
      cookie: bob.cookie,
      json: {
        version: 1,
        authSession: { account: alice.payload.account, role: 'student', degree: 'M.Div' },
        profile: {
          name: 'Hijacked',
          role: 'M.Div 学员',
          bio: '',
          email: alice.payload.account,
          location: 'Attacker',
        },
      },
    });

    // Alice's slot must be untouched.
    const aliceAfter = await callJson(app, 'GET', '/sync/snapshot', { cookie: alice.cookie });
    expect(aliceAfter.body.profile.name).toBe('Alice Baseline');
    expect(aliceAfter.body.profile.location).toBe('Bangkok');

    // Bob's own slot received the write under his session.
    const bobAfter = await callJson(app, 'GET', '/sync/snapshot', { cookie: bob.cookie });
    expect(bobAfter.body.profile.name).toBe('Hijacked');
    expect(bobAfter.body.profile.location).toBe('Attacker');
  });
});
