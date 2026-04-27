// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTempDataDir, callJson } from './helpers.mjs';

const { dir: dataDir, cleanup } = createTempDataDir('amas-posts-');
process.env.AMAS_API_DATA_DIR = dataDir;
process.env.AMAS_API_SESSION_TTL_MS = '60000';

let app;
let closeDatabase;

let accountCounter = 0;
async function registerFresh(prefix = 'post') {
  accountCounter += 1;
  const payload = {
    account: `${prefix}-${accountCounter}@amas.local`,
    password: 'secret-pw',
    degree: 'M.Div',
    displayName: `Author ${accountCounter}`,
    mode: 'register',
  };
  const res = await callJson(app, 'POST', '/auth/register', { json: payload });
  return { cookie: res.cookie, payload };
}

async function createPost(cookie, overrides = {}) {
  const body = {
    content: '今天的复盘把第二讲整理得更清楚了。',
    badge: '课程感悟',
    ...overrides,
  };
  return callJson(app, 'POST', '/posts', { cookie, json: body });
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

describe('GET /posts (seed visibility)', () => {
  it('returns the Markdown-seeded posts on a fresh DB', async () => {
    const { response, body } = await callJson(app, 'GET', '/posts');
    expect(response.status).toBe(200);
    // The repo ships 4 seed posts under content/community/posts/.
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThanOrEqual(4);
    const ids = body.items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['post-1', 'post-2', 'post-3', 'post-4']));
    // Seed posts are authored under the synthetic __seed__: prefix.
    const seedPost = body.items.find((item) => item.id === 'post-1');
    expect(seedPost.authorAccount.startsWith('__seed__:')).toBe(true);
    // Anonymous viewer doesn't have a `liked` relation, but the field is
    // still present and false (false default keeps the wire shape stable).
    expect(seedPost.liked).toBe(false);
  });

  it('exposes the full inlined comments array per post', async () => {
    const { body } = await callJson(app, 'GET', '/posts');
    const seeded = body.items.find((item) => item.id === 'post-1');
    expect(Array.isArray(seeded.comments)).toBe(true);
    // post-1 ships a single comment in the Markdown.
    expect(seeded.comments.length).toBe(1);
    expect(seeded.comments[0].author).toBe('张彼得');
  });
});

describe('POST /posts', () => {
  it('returns 401 without a cookie', async () => {
    const { response } = await callJson(app, 'POST', '/posts', {
      json: { content: 'should fail' },
    });
    expect(response.status).toBe(401);
  });

  it('returns 400 when content is empty', async () => {
    const { cookie } = await registerFresh('empty');
    const { response } = await callJson(app, 'POST', '/posts', {
      cookie,
      json: { content: '   ' },
    });
    expect(response.status).toBe(400);
  });

  it('returns 400 when content exceeds 1500 chars', async () => {
    const { cookie } = await registerFresh('long');
    const huge = 'x'.repeat(1501);
    const { response } = await callJson(app, 'POST', '/posts', {
      cookie,
      json: { content: huge },
    });
    expect(response.status).toBe(400);
  });

  it('creates a post and stamps author info from the session/users row', async () => {
    const { cookie, payload } = await registerFresh('create');
    const { response, body } = await createPost(cookie, { content: '欢迎到校友动态。' });
    expect(response.status).toBe(200);
    expect(typeof body.id).toBe('string');
    expect(body.author).toBe(payload.displayName);
    // M.Div degree feeds into the displayed role on the card.
    expect(body.role).toBe('M.Div 学员');
    expect(body.authorAccount).toBe(payload.account);
    expect(body.likes).toBe(0);
    expect(body.liked).toBe(false);
    expect(body.comments).toEqual([]);
    expect(body.badge).toBe('课程感悟');
    expect(typeof body.createdAt).toBe('string');
  });

  it("stores optional voice-room metadata when provided", async () => {
    const { cookie } = await registerFresh('voice');
    const { body } = await createPost(cookie, {
      content: '会后摘要',
      voiceRoomId: 'room-x',
      voiceRoomTitle: 'X 房间',
      courseId: 'course-x',
    });
    expect(body.voiceRoomId).toBe('room-x');
    expect(body.voiceRoomTitle).toBe('X 房间');
    expect(body.courseId).toBe('course-x');
  });
});

describe('GET /posts (cross-user visibility & like state)', () => {
  it('shows posts created by user A to user B', async () => {
    const { cookie: cookieA } = await registerFresh('cross-a');
    const created = await createPost(cookieA, { content: 'A 写的帖子' });
    const { cookie: cookieB } = await registerFresh('cross-b');
    const { body } = await callJson(app, 'GET', '/posts', { cookie: cookieB });
    const found = body.items.find((item) => item.id === created.body.id);
    expect(found).toBeTruthy();
    expect(found.author).toMatch(/^Author /);
    expect(found.liked).toBe(false);
  });

  it('reflects per-viewer liked state', async () => {
    const { cookie: cookieA } = await registerFresh('like-a');
    const created = await createPost(cookieA, { content: 'liked-state-test' });
    const { cookie: cookieB } = await registerFresh('like-b');
    await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: cookieB });
    const fromB = await callJson(app, 'GET', '/posts', { cookie: cookieB });
    const foundB = fromB.body.items.find((item) => item.id === created.body.id);
    expect(foundB.liked).toBe(true);
    expect(foundB.likes).toBe(1);
    const fromA = await callJson(app, 'GET', '/posts', { cookie: cookieA });
    const foundA = fromA.body.items.find((item) => item.id === created.body.id);
    // Author has not liked their own post in this test.
    expect(foundA.liked).toBe(false);
    expect(foundA.likes).toBe(1);
  });
});

describe('POST /posts/:id/like (toggle)', () => {
  it('flips liked state on each call (idempotent toggle)', async () => {
    const { cookie: authorCookie } = await registerFresh('toggle-author');
    const created = await createPost(authorCookie, { content: 'toggle' });
    const { cookie: viewerCookie } = await registerFresh('toggle-viewer');
    const first = await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: viewerCookie });
    expect(first.response.status).toBe(200);
    expect(first.body).toEqual({ likes: 1, liked: true });
    const second = await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: viewerCookie });
    expect(second.body).toEqual({ likes: 0, liked: false });
    const third = await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: viewerCookie });
    expect(third.body).toEqual({ likes: 1, liked: true });
  });

  it('returns 401 to anonymous likers', async () => {
    const { cookie } = await registerFresh('like-401');
    const created = await createPost(cookie);
    const { response } = await callJson(app, 'POST', `/posts/${created.body.id}/like`);
    expect(response.status).toBe(401);
  });

  it('returns 404 for an unknown post id', async () => {
    const { cookie } = await registerFresh('like-404');
    const { response } = await callJson(app, 'POST', '/posts/no-such-id/like', { cookie });
    expect(response.status).toBe(404);
  });
});

describe('POST /posts/:id/comments', () => {
  it('creates a comment authored by the session user', async () => {
    const { cookie: authorCookie } = await registerFresh('comment-author');
    const created = await createPost(authorCookie, { content: 'with-comment' });
    const { cookie: commenterCookie, payload } = await registerFresh('commenter');
    const { response, body } = await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: commenterCookie,
      json: { content: '这条很有共鸣。' },
    });
    expect(response.status).toBe(200);
    expect(body.author).toBe(payload.displayName);
    expect(body.content).toBe('这条很有共鸣。');
    expect(typeof body.id).toBe('string');
  });

  it('rejects comments over 500 chars with 400', async () => {
    const { cookie: authorCookie } = await registerFresh('long-c-author');
    const created = await createPost(authorCookie);
    const { cookie } = await registerFresh('long-c');
    const { response } = await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie,
      json: { content: 'x'.repeat(501) },
    });
    expect(response.status).toBe(400);
  });

  it('appends the comment to subsequent GET /posts responses', async () => {
    const { cookie: authorCookie } = await registerFresh('list-c-author');
    const created = await createPost(authorCookie, { content: 'list-comment' });
    const { cookie: cookieB } = await registerFresh('list-c-b');
    await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: cookieB,
      json: { content: '我也认同。' },
    });
    const { body } = await callJson(app, 'GET', '/posts');
    const found = body.items.find((item) => item.id === created.body.id);
    expect(found.comments.length).toBe(1);
    expect(found.comments[0].content).toBe('我也认同。');
  });
});

describe('DELETE /posts/:id/comments/:commentId', () => {
  it('lets the comment author delete their own comment', async () => {
    const { cookie: authorCookie } = await registerFresh('cd-author');
    const created = await createPost(authorCookie);
    const { cookie: cookieB } = await registerFresh('cd-commenter');
    const c = await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: cookieB,
      json: { content: 'self-delete' },
    });
    const { response } = await callJson(
      app,
      'DELETE',
      `/posts/${created.body.id}/comments/${c.body.id}`,
      { cookie: cookieB },
    );
    expect(response.status).toBe(204);
  });

  it('lets the post author delete any comment on their post', async () => {
    const { cookie: authorCookie } = await registerFresh('pa-author');
    const created = await createPost(authorCookie);
    const { cookie: cookieB } = await registerFresh('pa-commenter');
    const c = await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: cookieB,
      json: { content: 'mod-delete' },
    });
    const { response } = await callJson(
      app,
      'DELETE',
      `/posts/${created.body.id}/comments/${c.body.id}`,
      { cookie: authorCookie },
    );
    expect(response.status).toBe(204);
  });

  it('returns 403 when a third party tries to delete a comment', async () => {
    const { cookie: authorCookie } = await registerFresh('tp-author');
    const created = await createPost(authorCookie);
    const { cookie: cookieB } = await registerFresh('tp-commenter');
    const c = await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: cookieB,
      json: { content: 'third-party' },
    });
    const { cookie: cookieC } = await registerFresh('tp-third');
    const { response } = await callJson(
      app,
      'DELETE',
      `/posts/${created.body.id}/comments/${c.body.id}`,
      { cookie: cookieC },
    );
    expect(response.status).toBe(403);
  });
});

describe('DELETE /posts/:id', () => {
  it('returns 403 for non-author', async () => {
    const { cookie: authorCookie } = await registerFresh('del-403-a');
    const created = await createPost(authorCookie);
    const { cookie: otherCookie } = await registerFresh('del-403-b');
    const { response } = await callJson(app, 'DELETE', `/posts/${created.body.id}`, {
      cookie: otherCookie,
    });
    expect(response.status).toBe(403);
  });

  it('cascades likes + comments and removes the post for everyone', async () => {
    const { cookie: authorCookie } = await registerFresh('cascade-a');
    const created = await createPost(authorCookie, { content: 'cascade-test' });
    const { cookie: cookieB } = await registerFresh('cascade-b');
    await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: cookieB });
    await callJson(app, 'POST', `/posts/${created.body.id}/comments`, {
      cookie: cookieB,
      json: { content: 'will be cascaded' },
    });
    const del = await callJson(app, 'DELETE', `/posts/${created.body.id}`, { cookie: authorCookie });
    expect(del.response.status).toBe(204);

    const list = await callJson(app, 'GET', '/posts');
    expect(list.body.items.some((item) => item.id === created.body.id)).toBe(false);

    const reLike = await callJson(app, 'POST', `/posts/${created.body.id}/like`, { cookie: cookieB });
    expect(reLike.response.status).toBe(404);
  });
});
