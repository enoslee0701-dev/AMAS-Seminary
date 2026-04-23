// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-library-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'reader') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Reader ${accountCounter}`,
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

describe('GET /library/runtime', () => {
  it('returns an empty object by default for anonymous callers', async () => {
    const { response, body } = await callJson(app, 'GET', '/library/runtime');
    expect(response.status).toBe(200);
    expect(body).toEqual({});
  });

  it('reflects persisted state for the authed account', async () => {
    const { cookie } = await registerFresh();
    await callJson(app, 'PUT', '/library/runtime/book-a', {
      cookie,
      json: {
        resourceId: 'book-a',
        runtime: { favorite: true, viewed: true, progressPercent: 42 },
      },
    });
    const { body } = await callJson(app, 'GET', '/library/runtime', { cookie });
    expect(body['book-a']).toEqual({ favorite: true, viewed: true, progressPercent: 42 });
  });
});

describe('PUT /library/runtime/:resourceId', () => {
  it('writes runtime keyed by URL resourceId and echoes the map', async () => {
    const { cookie } = await registerFresh();
    const { response, body } = await callJson(app, 'PUT', '/library/runtime/article-x', {
      cookie,
      json: {
        resourceId: 'article-x',
        runtime: { favorite: false, downloaded: true, lastViewedAt: '2026-04-01T00:00:00Z' },
      },
    });
    expect(response.status).toBe(200);
    expect(body['article-x'].downloaded).toBe(true);
  });

  it('returns 401 when unauthenticated', async () => {
    const { response } = await callJson(app, 'PUT', '/library/runtime/book-a', {
      json: { resourceId: 'book-a', runtime: { favorite: true } },
    });
    expect(response.status).toBe(401);
  });

  it('returns 400 when the runtime field is missing', async () => {
    const { cookie } = await registerFresh();
    const { response } = await callJson(app, 'PUT', '/library/runtime/book-a', {
      cookie,
      json: { resourceId: 'book-a' },
    });
    expect(response.status).toBe(400);
  });

  it('ignores body.resourceId when it disagrees with the URL (URL wins)', async () => {
    const { cookie } = await registerFresh();
    const { body } = await callJson(app, 'PUT', '/library/runtime/url-res', {
      cookie,
      json: { resourceId: 'body-res', runtime: { favorite: true } },
    });
    expect(body['url-res']).toBeDefined();
    expect(body['body-res']).toBeUndefined();
  });
});
