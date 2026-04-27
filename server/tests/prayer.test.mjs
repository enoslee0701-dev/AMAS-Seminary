// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-prayer-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'pray') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Pray ${accountCounter}`,
    mode: 'register',
  };
  const res = await callJson(app, 'POST', '/auth/register', { json: payload });
  return { cookie: res.cookie, payload };
}

async function createPrayer(cookie, overrides = {}) {
  const body = {
    topic: '个人成长',
    title: '为我下学期的方向祷告',
    body: '正在分辨该接哪一份服事，求主指引。',
    anonymous: false,
    ...overrides,
  };
  const res = await callJson(app, 'POST', '/prayer/requests', { cookie, json: body });
  return res;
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

describe('POST /prayer/requests', () => {
  it('returns 401 when no session cookie is present', async () => {
    const { response, body } = await callJson(app, 'POST', '/prayer/requests', {
      json: { topic: '个人成长', title: 'x', body: 'y', anonymous: false },
    });
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Authentication required.' });
  });

  it('creates a request and returns its serialized shape with currentUserPrayed=false', async () => {
    const { cookie } = await registerFresh('create');
    const { response, body } = await createPrayer(cookie, { title: '方向引导' });
    expect(response.status).toBe(200);
    expect(typeof body.id).toBe('string');
    expect(body.title).toBe('方向引导');
    expect(body.body).toBe('正在分辨该接哪一份服事，求主指引。');
    expect(body.topic).toBe('个人成长');
    expect(body.status).toBe('open');
    expect(body.intercessionCount).toBe(0);
    expect(body.currentUserPrayed).toBe(false);
    expect(body.authorAnonymous).toBe(false);
    expect(body.isAuthor).toBe(true); // author sees the flag
  });

  it('returns 400 for an empty title', async () => {
    const { cookie } = await registerFresh('reject');
    const { response } = await callJson(app, 'POST', '/prayer/requests', {
      cookie,
      json: { topic: '健康', title: '', body: 'something', anonymous: false },
    });
    expect(response.status).toBe(400);
  });
});

describe('GET /prayer/requests', () => {
  it('returns the new request to the author with currentUserPrayed=false and authorAccount visible', async () => {
    const { cookie, payload } = await registerFresh('view-self');
    const created = await createPrayer(cookie, { title: 'self-visible' });
    const { response, body } = await callJson(app, 'GET', '/prayer/requests?status=open', { cookie });
    expect(response.status).toBe(200);
    const found = body.items.find((item) => item.id === created.body.id);
    expect(found).toBeTruthy();
    expect(found.currentUserPrayed).toBe(false);
    // Author always sees their own account on their own card.
    expect(found.authorAccount).toBe(payload.account);
    expect(found.isAuthor).toBe(true);
  });

  it('returns the request to an anonymous viewer (no cookie) without authorAccount', async () => {
    const { cookie } = await registerFresh('view-anon');
    const created = await createPrayer(cookie, { title: 'anon-visible' });
    const { response, body } = await callJson(app, 'GET', '/prayer/requests?status=open');
    expect(response.status).toBe(200);
    const found = body.items.find((item) => item.id === created.body.id);
    expect(found).toBeTruthy();
    expect(found.authorAccount).toBeUndefined();
    expect(found.isAuthor).toBeUndefined();
    expect(found.currentUserPrayed).toBe(false);
  });
});

describe('POST /prayer/requests/:id/intercede', () => {
  it('increments the intercession count and flips currentUserPrayed to true', async () => {
    const { cookie: authorCookie } = await registerFresh('inter-author');
    const created = await createPrayer(authorCookie, { title: 'pray-for-me' });
    const { cookie: prayerCookie } = await registerFresh('inter-pray');
    const { response, body } = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/intercede`,
      { cookie: prayerCookie },
    );
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, intercessionCount: 1, currentUserPrayed: true });
  });

  it('is idempotent — a second intercede from the same user keeps the count at 1', async () => {
    const { cookie: authorCookie } = await registerFresh('idem-author');
    const created = await createPrayer(authorCookie, { title: 'idem-test' });
    const { cookie: prayerCookie } = await registerFresh('idem-pray');
    await callJson(app, 'POST', `/prayer/requests/${created.body.id}/intercede`, {
      cookie: prayerCookie,
    });
    const { body } = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/intercede`,
      { cookie: prayerCookie },
    );
    expect(body.intercessionCount).toBe(1);
    expect(body.currentUserPrayed).toBe(true);
  });

  it('returns 404 for a missing request id', async () => {
    const { cookie } = await registerFresh('inter-missing');
    const { response } = await callJson(app, 'POST', '/prayer/requests/no-such-id/intercede', {
      cookie,
    });
    expect(response.status).toBe(404);
  });
});

describe('DELETE /prayer/requests/:id/intercede', () => {
  it('decrements the count back to zero', async () => {
    const { cookie: authorCookie } = await registerFresh('un-author');
    const created = await createPrayer(authorCookie, { title: 'un-test' });
    const { cookie: prayerCookie } = await registerFresh('un-pray');
    await callJson(app, 'POST', `/prayer/requests/${created.body.id}/intercede`, {
      cookie: prayerCookie,
    });
    const { response, body } = await callJson(
      app,
      'DELETE',
      `/prayer/requests/${created.body.id}/intercede`,
      { cookie: prayerCookie },
    );
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, intercessionCount: 0, currentUserPrayed: false });
  });
});

describe('POST /prayer/requests/:id/answered', () => {
  it('flips status to answered when called by the author', async () => {
    const { cookie } = await registerFresh('ans-author');
    const created = await createPrayer(cookie, { title: 'ans-test' });
    const { response, body } = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/answered`,
      { cookie },
    );
    expect(response.status).toBe(200);
    expect(body.status).toBe('answered');
  });

  it('returns 403 when called by a non-author', async () => {
    const { cookie: authorCookie } = await registerFresh('ans-403-author');
    const created = await createPrayer(authorCookie, { title: '403-test' });
    const { cookie: otherCookie } = await registerFresh('ans-403-other');
    const { response } = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/answered`,
      { cookie: otherCookie },
    );
    expect(response.status).toBe(403);
  });
});

describe('POST /prayer/requests/:id/reopen', () => {
  it('reverts a previously answered request back to open for the author', async () => {
    const { cookie } = await registerFresh('reopen-author');
    const created = await createPrayer(cookie, { title: 'reopen-test' });
    await callJson(app, 'POST', `/prayer/requests/${created.body.id}/answered`, { cookie });
    const { response, body } = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/reopen`,
      { cookie },
    );
    expect(response.status).toBe(200);
    expect(body.status).toBe('open');
  });
});

describe('DELETE /prayer/requests/:id', () => {
  it('returns 403 when a non-author tries to delete', async () => {
    const { cookie: authorCookie } = await registerFresh('del-403-author');
    const created = await createPrayer(authorCookie, { title: 'del-403' });
    const { cookie: otherCookie } = await registerFresh('del-403-other');
    const { response } = await callJson(app, 'DELETE', `/prayer/requests/${created.body.id}`, {
      cookie: otherCookie,
    });
    expect(response.status).toBe(403);
  });

  it('deletes the request and cascades intercessions when the author deletes', async () => {
    const { cookie: authorCookie } = await registerFresh('del-author');
    const created = await createPrayer(authorCookie, { title: 'del-test' });
    const { cookie: prayerCookie } = await registerFresh('del-pray');
    await callJson(app, 'POST', `/prayer/requests/${created.body.id}/intercede`, {
      cookie: prayerCookie,
    });
    const delRes = await callJson(app, 'DELETE', `/prayer/requests/${created.body.id}`, {
      cookie: authorCookie,
    });
    expect(delRes.response.status).toBe(204);
    // Re-intercede should now 404 since the request and its FK rows are gone.
    const followUp = await callJson(
      app,
      'POST',
      `/prayer/requests/${created.body.id}/intercede`,
      { cookie: prayerCookie },
    );
    expect(followUp.response.status).toBe(404);
    // And it shouldn't appear in the listing any more.
    const list = await callJson(app, 'GET', '/prayer/requests?status=open', { cookie: authorCookie });
    expect(list.body.items.some((item) => item.id === created.body.id)).toBe(false);
  });
});

describe('anonymous post handling', () => {
  it('hides authorName from non-authors but reveals it to the author', async () => {
    const { cookie: authorCookie, payload } = await registerFresh('anon-author');
    const created = await createPrayer(authorCookie, {
      title: 'anon-test',
      anonymous: true,
    });
    expect(created.body.authorAnonymous).toBe(true);
    // Author still sees their actual name (so they can keep track of their own posts).
    expect(created.body.authorName).toBe(payload.displayName);

    const { cookie: viewerCookie } = await registerFresh('anon-viewer');
    const list = await callJson(app, 'GET', '/prayer/requests?status=open', { cookie: viewerCookie });
    const found = list.body.items.find((item) => item.id === created.body.id);
    expect(found).toBeTruthy();
    expect(found.authorAnonymous).toBe(true);
    expect(found.authorName).toBe('匿名同工');
    expect(found.authorAccount).toBeUndefined();
  });
});
