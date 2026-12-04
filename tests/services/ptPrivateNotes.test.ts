/**
 * 反思日志只留在本机（方案 三-4 · S0-11）。
 *
 * 改之前：界面写着「仅本设备可见 · 不上传任何服务器」，
 * 可 `PUT /api/pt/state` 发的是整份状态，反思与福音练习的原文都在里面。
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const fetchAuthedMock = vi.fn();
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getAccessToken: () => 'token',
  getCurrentUser: () => ({ id: 'u1' }),
}));

const entry = (id: string, text: string) => ({ id, lessonId: 'l', lessonTitle: '', context: '', prompt: '', text, savedAt: '2026-12-01' });
const STATE = (over: object = {}) => ({
  xp: 10, streak: { current: 1, longest: 1, lastDate: '2026-12-01' },
  progress: {}, badges: [], favorites: [], journal: [], onboarded: true, ...over,
}) as any;

beforeEach(() => {
  vi.useFakeTimers();
  fetchAuthedMock.mockReset().mockResolvedValue(new Response('{}', { status: 200 }));
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = 'http://backend.test';
  (globalThis as any).__TEST_VITE_API_BASE_URL = 'http://backend.test';
});
afterEach(() => { vi.useRealTimers(); });

describe('反思日志不离开这台设备', () => {
  it('★ 同步出去的内容里没有反思，也没有福音练习的原文', async () => {
    const { schedulePtStatePush } = await import('../../services/ptSyncService');
    schedulePtStatePush(STATE({
      journal: [entry('a', '只给自己看的话')],
      lastGospelExpression: { text: '我写的福音', savedAt: '', score: 1, total: 5 },
    }), 10);
    await vi.advanceTimersByTimeAsync(20);
    expect(fetchAuthedMock).toHaveBeenCalledTimes(1);
    const body = String(fetchAuthedMock.mock.calls[0][1].body);
    expect(JSON.parse(body).state.xp).toBe(10);
    expect(body).not.toContain('只给自己看的话');
    expect(body).not.toContain('我写的福音');
  });

  it('以前已经传上去的反思，取回来一次，不会丢', async () => {
    const { mergePtState } = await import('../../services/ptSyncService');
    const merged = mergePtState(STATE(), STATE({ journal: [entry('old', '旧的')] }));
    expect(merged.journal.map(e => e.id)).toEqual(['old']);
  });

  it('★ 取回之后删掉的，不会再从服务器回来', async () => {
    const { mergePtState } = await import('../../services/ptSyncService');
    const server = STATE({ journal: [entry('old', '旧的')] });
    const first = mergePtState(STATE(), server);
    const deleted = { ...first, journal: [] };
    expect(mergePtState(deleted, server).journal).toEqual([]);
  });
});
