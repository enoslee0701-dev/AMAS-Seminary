import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * realtime 订阅清理与重复监听防护 —— T-026 的静态检查。
 *
 * 行为层面：`backend/src/test/realtime-subscription-cleanup.test.ts`（subscribeRoom 的重复取消）
 * 与 `tests/components/VoiceRoom/prayerRealtimeReconnect.test.tsx`（前台切换不重复建连、卸载中止所有流）。
 * 这里只读源码，钉住「卸载后不留、同一时刻只保留一个」的写法：
 *
 *   客户端  每个 document / window 监听都用具名 handler 注册，并在清理里按同一个 handler 移除，一对一
 *           SSE 流：开新流前先中止上一条；卸载时中止流、清掉退避与合并计时器
 *   服务端  每条 SSE 连接只订阅一次；取消只在清理里执行一次（cleaned 守卫），req / res 关闭都触发
 *           subscribeRoom 的取消函数只移除自己订阅时的那份 Set
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CLIENT_HOOKS = [
  'components/VoiceRoom/usePrayerRoomRealtime.ts',
  'components/VoiceRoom/usePrayerSession.ts',
  'components/VoiceRoom/useRoomPresence.ts',
  'components/VoiceRoom/useSharedReading.ts',
  'components/VoiceRoom/useGeminiLive.ts',
];

describe('客户端：document / window 监听一对一清理', () => {
  for (const file of CLIENT_HOOKS) {
    it(`★ ${file}`, () => {
      const src = read(file);
      const calls = (verb: 'add' | 'remove') =>
        [...src.matchAll(new RegExp(`\\b(document|window)\\.${verb}EventListener\\(\\s*'([^']+)'\\s*,\\s*([^,)]+?)\\s*[,)]`, 'g'))]
          .map(m => ({ target: m[1], type: m[2], handler: m[3] }));
      const adds = calls('add');
      const removes = calls('remove');
      expect(adds.length, '这个文件应当注册了至少一个页面级监听').toBeGreaterThan(0);

      for (const a of adds) {
        expect(a.handler, `${a.target} '${a.type}' 用了内联函数，卸载时移除不掉`).toMatch(/^[A-Za-z_$][\w$]*$/);
        const pair = removes.filter(r => r.target === a.target && r.type === a.type && r.handler === a.handler);
        expect(pair, `${a.target} '${a.type}' → ${a.handler} 没有一一对应的 removeEventListener`).toHaveLength(1);
      }
      expect(removes.length, '移除次数应与注册次数相同').toBe(adds.length);
    });
  }
});

describe('客户端：祷告室 SSE 流同一时刻只保留一条', () => {
  const src = read('components/VoiceRoom/usePrayerRoomRealtime.ts');

  it('★ connect()：先清退避计时器、中止上一条，再建新的 AbortController', () => {
    const connect = src.slice(src.indexOf('const connect = useCallback'), src.indexOf('}, [roomId, scheduleInvalidate'));
    const clearAt = connect.indexOf('window.clearTimeout(retryTimer.current)');
    const abortAt = connect.indexOf('abort.current?.abort()');
    const newAt = connect.indexOf('new AbortController()');
    expect(clearAt).toBeGreaterThanOrEqual(0);
    expect(abortAt).toBeGreaterThan(clearAt);
    expect(newAt).toBeGreaterThan(abortAt);
    expect(connect, '被取代的连接不得再排一次重连').toContain('abort.current !== ctl');
  });

  it('★ 卸载清理：标记失活、清两个计时器、中止流', () => {
    const effect = src.slice(src.indexOf('useEffect(() => {\n    if (!enabled)'));
    const cleanup = effect.slice(effect.indexOf('return () => {'), effect.indexOf('}, [enabled, connect]);'));
    for (const needle of [
      'alive.current = false', 'window.clearTimeout(coalesceTimer.current)',
      'window.clearTimeout(retryTimer.current)', 'abort.current?.abort()',
    ]) expect(cleanup, `卸载清理里缺少 ${needle}`).toContain(needle);
  });
});

describe('服务端：每条 SSE 连接一个订阅，清理只跑一次', () => {
  const stream = read('backend/src/routes/roomStream.ts');

  it('★ subscribeRoom 只调用一次，取消只出现在带 cleaned 守卫的清理里', () => {
    expect(stream.match(/subscribeRoom\(/g), '每条连接只订阅一次').toHaveLength(1);
    expect(stream.match(/\bunsub\(\);/g)).toHaveLength(1);
    const cleanup = stream.slice(stream.indexOf('const cleanup = () => {'), stream.indexOf("req.on('close', cleanup)"));
    expect(cleanup).toMatch(/if \(cleaned\) return;\s*cleaned = true;/);
    for (const needle of ['clearInterval(hb)', 'clearInterval(recheck)', 'unsub();']) {
      expect(cleanup, `清理里缺少 ${needle}`).toContain(needle);
    }
  });

  it('★ 请求与响应任一关闭都触发同一个清理', () => {
    expect(stream).toContain("req.on('close', cleanup)");
    expect(stream).toContain("res.on('close', cleanup)");
  });

  it('★ subscribeRoom 的取消函数只移除自己订阅时的那份 Set', () => {
    const events = read('backend/src/realtime/roomEvents.ts');
    const fn = events.slice(events.indexOf('export function subscribeRoom'), events.indexOf('// ---------- 去重'));
    expect(fn).toMatch(/listeners\.get\(roomId\) === mine/);
    expect(fn, '不许再按 roomId 无条件删除').not.toMatch(/if \(set!?\.size === 0\) listeners\.delete\(roomId\)/);
  });
});

/**
 * C-007 · 建连窗口。
 *
 * 原顺序：flushHeaders → await currentEventId() → send ready → await eventsSince() → subscribeRoom()。
 * 客户端拿到响应头就发起 full refresh；在两个 await 期间发出的事件，这条连接既没订阅上、
 * 其 id 又可能 ≤ ready 游标而不会被下次续传补回 —— 只能等面板 10s 轮询。
 * 同时 req/res 的 close 回调在 await 之后才注册：连接在 await 期间断开时，
 * 之后的订阅与两个定时器永远没人清理。
 */
describe('服务端：C-007 先订阅、先挂清理，再做任何 await', () => {
  const stream = read('backend/src/routes/roomStream.ts');
  /* 第一个代码里的 await（注释里也会出现「await」二字，不能按裸字符串找） */
  const firstAwait = stream.indexOf('await currentEventId()');

  it('★ subscribeRoom 在第一个 await 之前', () => {
    expect(firstAwait).toBeGreaterThan(0);
    expect(stream.indexOf('subscribeRoom(')).toBeLessThan(firstAwait);
  });

  it('★ close 清理在第一个 await 之前注册；await 之后若已关闭则不再写', () => {
    expect(stream.indexOf("req.on('close', cleanup)")).toBeLessThan(firstAwait);
    expect(stream.indexOf("res.on('close', cleanup)")).toBeLessThan(firstAwait);
    expect(stream.slice(firstAwait)).toMatch(/if \(cleaned\) return;/);
  });

  it('★ 窗口期的事件经 catch-up 缓冲，与续传按 eventId 去重后投递', () => {
    expect(stream).toMatch(/createStreamCatchUp(<[^>]*>)?\(/);
  });
});
