/**
 * T-011 · realtime 恢复分支的日志脱敏边界
 *
 * ── 恢复分支都记什么 ────────────────────────────────────────────────
 * realtime 在 Postgres 读写失败时一律「记日志 + 降级」，不让通知失败拖垮业务：
 *
 *   分支                         降级                    日志字段
 *   emitRoomEvent                返回 null               room · type · 错误信息
 *   eventsSince（断线续传）       返回 []                 错误信息
 *   currentEventId（起始游标）    返回 0                  错误信息
 *   sweepRealtimeEvents          返回 0                  错误信息
 *   pollOnce（全局轮询）          返回 0                  —— 静默
 *   roomStream membership 复查   不断开，下个周期再查     错误信息
 *
 * room / type 是路由与枚举值，不敏感。**错误信息**不是：它原样来自下层，
 * 修复前直接 `(e as Error).message` 打出去。实测两条会把凭据带进日志的路径：
 *
 *   1. SUPABASE_URL 带 userinfo（`https://user:pass@host`）时，fetch 抛
 *      `Request cannot be constructed from a URL that includes credentials: <整条 URL>`
 *   2. 网关 / 代理把请求头回显进错误响应体时，StagingRequestError 会把
 *      响应体（前 300 字）拼进 message —— 里面就是 service-role key
 *
 * 这里对每个会记日志的恢复分支都走一遍这两条路径，断言日志里没有凭据，
 * 同时仍保留可排障的信息（分支名、HTTP 状态）。
 * roomStream 那一支挂在 30 秒定时器里，由根目录的静态检查
 * `tests/scripts/realtimeLogRedaction.test.ts` 覆盖。
 */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const SERVICE_KEY = 'sk-t011-service-role-SECRET-0123456789';
const URL_PASSWORD = 'T011-URL-PASSWORD';

process.env.DB_PATH = ':memory:';
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;

let bus: typeof import('../realtime/roomEvents.js');
let cfg: typeof import('../config.js')['config'];
let echoServer: http.Server;
let echoOrigin = '';

/** 模拟一个把请求头回显进 401 响应体的网关。 */
function startEchoGateway(): Promise<void> {
  echoServer = http.createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      message: 'Invalid API key',
      hint: `apikey=${String(req.headers.apikey)}`,
      authorization: String(req.headers.authorization),
    }));
  });
  return new Promise(resolve => echoServer.listen(0, '127.0.0.1', () => {
    echoOrigin = `http://127.0.0.1:${(echoServer.address() as AddressInfo).port}`;
    resolve();
  }));
}

/** 收集 console.error / warn / log 的输出。 */
async function captureLogs(fn: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const orig = { error: console.error, warn: console.warn, log: console.log };
  const grab = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  console.error = grab; console.warn = grab; console.log = grab;
  try { await fn(); } finally { Object.assign(console, orig); }
  return lines.join('\n');
}

function assertNoSecrets(logs: string): void {
  assert.ok(!logs.includes(SERVICE_KEY), `日志里出现了 service-role key：\n${logs}`);
  assert.ok(!logs.includes(URL_PASSWORD), `日志里出现了 URL 里的密码：\n${logs}`);
}

before(async () => {
  await startEchoGateway();
  cfg = (await import('../config.js')).config;
  bus = await import('../realtime/roomEvents.js');
});

after(() => {
  bus?.stopEventPoller();
  echoServer?.close();
});

const branches: Array<[string, () => Promise<unknown>, unknown]> = [
  ['emitRoomEvent', () => bus.emitRoomEvent('prayer_room', 'prayer.changed', 'p1', 2), null],
  ['eventsSince（断线续传）', () => bus.eventsSince('prayer_room', 5), []],
  ['currentEventId（起始游标）', () => bus.currentEventId(), 0],
  ['sweepRealtimeEvents', () => bus.sweepRealtimeEvents(), 0],
];

const leaks: Array<[string, () => void, RegExp]> = [
  ['SUPABASE_URL 带 user:pass@', () => {
    cfg.supabase.url = `http://svc:${URL_PASSWORD}@127.0.0.1:9`;
  }, /credentials/],
  ['网关把 apikey / Authorization 回显进响应体', () => {
    cfg.supabase.url = echoOrigin;
  }, /HTTP 401/],
];

for (const [leakLabel, arrange, stillUseful] of leaks) {
  describe(`T-011 · ${leakLabel}`, () => {
    beforeEach(arrange);

    for (const [name, run, degraded] of branches) {
      test(`★ ${name}：照常降级，日志不含凭据但保留排障信息`, async () => {
        let result: unknown;
        const logs = await captureLogs(async () => { result = await run(); });
        assert.deepEqual(result, degraded);
        assert.match(logs, /\[realtime\]/, '恢复分支必须留下日志');
        assert.match(logs, stillUseful, `脱敏不能把排障信息一起抹掉：\n${logs}`);
        assertNoSecrets(logs);
      });
    }

    test('pollOnce（全局轮询）：失败时静默，不产生任何日志', async () => {
      bus.__testing.primeCursor(10);
      let delivered = -1;
      const logs = await captureLogs(async () => { delivered = await bus.__testing.pollOnce(); });
      assert.equal(delivered, 0);
      assert.equal(logs, '');
    });
  });
}

describe('T-011 · redactSecrets / safeErrorMessage', () => {
  let r: typeof import('../realtime/logRedact.js');
  before(async () => { r = await import('../realtime/logRedact.js'); });

  test('抹掉：配置里的密钥原值、URL userinfo、Bearer、JWT、key=value 形式', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJl';
    const text = [
      `raw ${SERVICE_KEY}`,
      'https://svc:pw-123@db.example.com/rest/v1',
      'Authorization: Bearer abc.def.ghi',
      `token ${jwt}`,
      'apikey=zzz111 password: "hunter22" access_token=qqq',
    ].join('\n');
    const out = r.redactSecrets(text, [SERVICE_KEY]);
    for (const leaked of [SERVICE_KEY, 'pw-123', 'abc.def.ghi', jwt, 'zzz111', 'hunter22', 'qqq']) {
      assert.ok(!out.includes(leaked), `仍含 ${leaked}：\n${out}`);
    }
    assert.match(out, /https:\/\/\[REDACTED\]@db\.example\.com\/rest\/v1/);
  });

  test('不误伤：普通排障信息原样保留', () => {
    const msg = 'Supabase staging 请求失败 (HTTP 409): duplicate key value violates unique constraint "app_room_realtime_events_pkey"';
    assert.equal(r.redactSecrets(msg, [SERVICE_KEY]), msg);
    assert.equal(r.redactSecrets('fetch failed', [SERVICE_KEY]), 'fetch failed');
  });

  test('过短的配置值不做全文替换（避免把普通单词抹掉）', () => {
    assert.equal(r.redactSecrets('room prayer_room', ['room']), 'room prayer_room');
  });

  test('safeErrorMessage：非 Error 也能处理，压成一行并截断', () => {
    assert.equal(r.safeErrorMessage('boom'), 'boom');
    assert.equal(r.safeErrorMessage(new Error('a\n  b')), 'a | b');
    const long = r.safeErrorMessage(new Error('x'.repeat(1000)));
    assert.ok(long.length <= 301, `长度 ${long.length}`);
  });
});
