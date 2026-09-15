import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * C-010 · 与 C-003 同类：服务器答了 2xx，body 读不出，不许说成「连不上服务器」。
 *
 * libraryService / coursesService / friendsService 里读 body 的函数，原来都把
 * 「拿到响应之后」的异常和「请求没到」落进同一个 catch → `network`。
 * 读路径会说「连不上服务器」（服务器明明答了）；写路径（新建书目、课程）2xx 说明
 * 多半已经做成，按 network 说会让人以为没提交而再提交一遍。
 *
 * 合同：拿到响应后出错 → server-error + 状态码；没拿到响应 → network。
 * 只替换 fetch / fetchAuthed，不连后端。
 */

const BASE = 'https://api.example.test';
const authedMock = vi.fn();
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => authedMock(...a),
}));

let fetchMock: ReturnType<typeof vi.fn>;
const unreadable = (status: number) => new Response('<html>not json</html>', { status });

beforeEach(() => {
  vi.resetModules();
  (globalThis as any).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = BASE;
  authedMock.mockReset();
  fetchMock = vi.fn();
  (globalThis as any).fetch = fetchMock;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete (globalThis as any).__TEST_VITE_API_BASE_URL;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
  vi.restoreAllMocks();
});

const book = { title: 't', author: 'a', category: 'c' };
const course = { title: 't', instructor: 'i', category: 'c', level: 'l', thumbnail: '', totalLessons: 1 };

const calls: Array<[string, number, () => Promise<any>]> = [
  ['libraryService.listBooks', 200, async () => (await import('../../services/libraryService')).listBooks()],
  ['libraryService.createBook', 201, async () => (await import('../../services/libraryService')).createBook(book)],
  ['libraryService.updateBook', 200, async () => (await import('../../services/libraryService')).updateBook('b1', { title: 'x' })],
  ['coursesService.listCourses', 200, async () => (await import('../../services/coursesService')).listCourses()],
  ['coursesService.createCourse', 201, async () => (await import('../../services/coursesService')).createCourse(course)],
  ['coursesService.updateCourse', 200, async () => (await import('../../services/coursesService')).updateCourse('c1', { title: 'x' })],
  ['coursesService.listCourseFiles', 200, async () => (await import('../../services/coursesService')).listCourseFiles('c1')],
  ['friendsService.listFriends', 200, async () => (await import('../../services/friendsService')).listFriends()],
];

describe('C-010 · 2xx 但 body 读不出 → server-error', () => {
  for (const [name, status, call] of calls) {
    it(`★ ${name}：${status} + 非 JSON → server-error(${status})，不说连不上`, async () => {
      fetchMock.mockResolvedValue(unreadable(status));
      authedMock.mockResolvedValue(unreadable(status));
      const r = await call();
      expect(r).toMatchObject({ ok: false, reason: 'server-error', status });
    });
  }
});

describe('C-010 · 请求根本没到 → 仍然是 network', () => {
  for (const [name, , call] of calls) {
    it(`☐ ${name}`, async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      authedMock.mockRejectedValue(new TypeError('Failed to fetch'));
      const r = await call();
      expect(r).toMatchObject({ ok: false, reason: 'network' });
    });
  }
});
