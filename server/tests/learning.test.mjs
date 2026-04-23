// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, call, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-learning-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'learner') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Learner ${accountCounter}`,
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

describe('GET /learning/course-runtime', () => {
  it('returns the default (empty object) for an anonymous caller', async () => {
    const { response, body } = await callJson(app, 'GET', '/learning/course-runtime');
    expect(response.status).toBe(200);
    expect(body).toEqual({});
  });

  it('returns the persisted runtime for an authed user after a PUT', async () => {
    const { cookie } = await registerFresh();
    await callJson(app, 'PUT', '/learning/course-runtime/intro-101', {
      cookie,
      json: {
        courseId: 'intro-101',
        runtime: {
          currentLessonId: 'lesson-2',
          completedLessonIds: ['lesson-1'],
        },
      },
    });

    const { body } = await callJson(app, 'GET', '/learning/course-runtime', { cookie });
    expect(body['intro-101']).toBeDefined();
    expect(body['intro-101'].currentLessonId).toBe('lesson-2');
  });
});

describe('PUT /learning/course-runtime/:courseId', () => {
  it('writes runtime state keyed by the URL courseId', async () => {
    const { cookie } = await registerFresh();
    const { response, body } = await callJson(
      app,
      'PUT',
      '/learning/course-runtime/missions-201',
      {
        cookie,
        json: {
          courseId: 'missions-201',
          runtime: {
            currentLessonId: 'l-3',
            completedLessonIds: ['l-1', 'l-2'],
            viewedMaterialIds: ['m-1'],
            lastOpenedTab: 'overview',
          },
        },
      },
    );
    expect(response.status).toBe(200);
    expect(body['missions-201'].completedLessonIds).toEqual(['l-1', 'l-2']);
  });

  it('returns 401 without a session', async () => {
    const { response } = await callJson(app, 'PUT', '/learning/course-runtime/intro-101', {
      json: { courseId: 'intro-101', runtime: {} },
    });
    expect(response.status).toBe(401);
  });

  it('returns 400 when payload is missing runtime', async () => {
    const { cookie } = await registerFresh();
    const { response } = await callJson(app, 'PUT', '/learning/course-runtime/intro-101', {
      cookie,
      json: { courseId: 'intro-101' },
    });
    expect(response.status).toBe(400);
  });

  it('uses the URL :courseId even when body.courseId differs (URL wins)', async () => {
    const { cookie } = await registerFresh();
    const { body } = await callJson(app, 'PUT', '/learning/course-runtime/url-course', {
      cookie,
      json: {
        courseId: 'body-course',
        runtime: { currentLessonId: 'l-1' },
      },
    });
    // The route only keys by the URL param — body.courseId is ignored.
    expect(body['url-course']).toBeDefined();
    expect(body['body-course']).toBeUndefined();
  });
});
