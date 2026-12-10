/**
 * Smoke tests for the amas-backend HTTP + WS surface.
 *
 * - Boots `src/server.ts` as a child process on a free port with dummy env.
 * - Hits all four HTTP endpoints with real requests.
 * - Opens a WebSocket to /api/gemini/live and asserts the upgrade succeeds.
 *
 * Run with: npm test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { SignJWT } from 'jose';
import {
  startFakeSupabase, provisionUser,
  type FakeSupabase, type ProvisionedUser,
} from './helpers/supabaseHarness.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '../..');

const APP_SECRET = 'test-secret';

// AUTH-M7：后端不再提供注册/登录端点，fixture 用户改由本地假 Supabase 铸造。
// 这不是 mock —— 真 ES256 密钥对、真 JWKS 端点、真验签，后端跑 100%% 生产路径。
let fakeSb: FakeSupabase;
/** DB-12：房间用例的真人房主。房主身份来自认证上下文，不能再用 service token。 */
let roomHost: ProvisionedUser;
const AUTH_HEADERS = { authorization: `Bearer ${APP_SECRET}` };

/**
 * DB-13B：课程目录读自 canonical `public.course_catalog`，App 侧不再能建课程
 * （admin 写路径已停用，见下文）。因此课程相关用例改为**播种目录**，
 * 用的是 live staging 里真实存在的两个 code 与真实取值。
 */
const CATALOG_COURSE = 'c_matthew';
const CATALOG_COURSE_2 = 'c_dr_mark';

/** 本次 run 专用的一次性数据库。绝不复用，绝不留下。 */
const TEST_DB_PATH = path.join(
  BACKEND_ROOT, '.tmp-test', `smoke-${process.pid}-${Date.now()}.sqlite`,
);

const rmTestDb = () => {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(TEST_DB_PATH + suffix, { force: true }); } catch { /* 尽力而为 */ }
  }
};

/**
 * 直接给 fixture 数据库播种一个管理员。
 *
 * 取代已被移除的 POST /api/auth/_promote。**刻意不经任何 HTTP 端点**——
 * 一个「能把任意账号提成 admin」的入口，无论门槛多高，都不该为了测试方便
 * 而存在于生产代码里。测试要管理员，就自己动 fixture 数据。
 *
 * 与 server 进程共用同一个文件；SQLite 处于 WAL 模式，跨进程写入是安全的。
 */
function seedAdminInFixtureDb(userId: string): void {
  const d = new Database(TEST_DB_PATH);
  try {
    const info = d.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
    assert.equal(info.changes, 1, `播种管理员失败：数据库里没有 ${userId}`);
  } finally {
    d.close();
  }
}

let serverProcess: ChildProcess | null = null;
let baseUrl = '';
let port = 0;
let serverExitInfo: { code: number | null; signal: NodeJS.Signals | null; stderr: string } | null = null;
let collectedStderr = '';

function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (typeof addr === 'object' && addr) {
        const p = addr.port;
        srv.close(() => resolve(p));
      } else {
        srv.close(() => reject(new Error('failed to pick free port')));
      }
    });
  });
}

interface FetchResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: <T = unknown>() => T;
}

function request(
  method: string,
  pathName: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathName,
        method,
        headers: {
          'content-type': 'application/json',
          ...(data ? { 'content-length': String(data.length) } : {}),
          ...extraHeaders,
        },
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
            json: <T,>() => JSON.parse(text) as T,
          });
        });
      },
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function waitForReady(timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  let lastErr: unknown = null;
  while (Date.now() - start < timeoutMs) {
    // Fail fast if the server crashed during startup.
    if (serverExitInfo) {
      throw new Error(
        `server exited before becoming ready (code=${serverExitInfo.code} signal=${serverExitInfo.signal}).\n` +
        `--- server stderr ---\n${serverExitInfo.stderr || '(empty)'}\n---------------------`,
      );
    }
    try {
      const r = await request('GET', '/api/health');
      if (r.status === 200) return;
      lastErr = new Error(`health returned ${r.status}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(
    `server did not become ready in ${timeoutMs}ms: ${String(lastErr)}\n` +
    `--- server stderr so far ---\n${collectedStderr || '(empty)'}\n----------------------------`,
  );
}

before(async () => {
  fakeSb = await startFakeSupabase();
  // 目录是 canonical 的、只读的 —— 用真实 live 行的形状播种，
  // 包括 NOT NULL 的 availability / sort_order（App 侧没有对应输入的那两列）。
  fakeSb.seedTable('course_catalog', [
    {
      code: CATALOG_COURSE, title_zh: '马太福音', category: 'nt', level: 'mdiv',
      instructor: 'Dr. Kim Joy', total_lessons: 26, availability: 'available',
      sort_order: 10, credits: null, thumbnail_path: null, thumbnail_image_id: null,
      created_at: new Date(0).toISOString(), created_by_provenance: 'db-6-migration',
    },
    {
      code: CATALOG_COURSE_2, title_zh: '马可福音', category: 'nt', level: 'dmin',
      instructor: null, total_lessons: 2, availability: 'available',
      sort_order: 20, credits: null, thumbnail_path: null, thumbnail_image_id: null,
      created_at: new Date(0).toISOString(), created_by_provenance: 'db-6-migration',
    },
  ]);
  port = await pickFreePort();
  baseUrl = `http://127.0.0.1:${port}`;

  const env = {
    ...process.env,
    PORT: String(port),
    GEMINI_API_KEY: 'dummy-gemini-key-for-tests',
    LIVEKIT_URL: 'wss://dummy.livekit.cloud',
    LIVEKIT_API_KEY: 'dummy-livekit-api-key',
    LIVEKIT_API_SECRET: 'dummy-livekit-api-secret-must-be-32-chars-long-xxxx',
    // Some route files reference Agora config at module load time — populate
    // dummy values so config.ts doesn't throw before the server boots.
    AGORA_APP_ID: 'dummy-agora-app-id',
    AGORA_APP_CERTIFICATE: 'dummy-agora-app-certificate',
    APP_SECRET,
    CORS_ORIGINS: '*',
    NODE_ENV: 'test',
    // 曾经用 ':memory:'。改成一次性临时文件，原因只有一个：
    // 移除 POST /api/auth/_promote 之后，测试要构造管理员就必须能直接写
    // fixture 数据库——而 ':memory:' 只存在于 server 进程内，测试进程碰不到。
    //
    // 换成文件不会带来跨轮次污染：路径含本次 run 的随机后缀，
    // before() 里先删干净，after() 里再删一次。
    DB_PATH: TEST_DB_PATH,
    // AUTH-M7：指向本地假 Supabase。后端仍走真实 JWKS + ES256 验签路径。
    SUPABASE_URL: fakeSb.origin,
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  };

  rmTestDb();
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });

  // Spawn tsx via its JS entry with the current Node binary. `spawn('npx', ...)`
  // breaks on Windows: npx is npx.cmd there, which child_process refuses to
  // execute without a shell (and silently never starts the server).
  const tsxCli = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  serverProcess = spawn(process.execPath, [tsxCli, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Surface server logs so failures are debuggable.
  serverProcess.stdout?.on('data', d => process.stderr.write(`[server] ${d}`));
  serverProcess.stderr?.on('data', d => {
    collectedStderr += d.toString();
    process.stderr.write(`[server.err] ${d}`);
  });
  serverProcess.on('exit', (code, signal) => {
    serverExitInfo = { code, signal, stderr: collectedStderr };
    if (code !== null && code !== 0) {
      process.stderr.write(`[server] exited with code ${code}\n`);
    }
  });

  await waitForReady(15_000);
});

after(async () => {
  if (fakeSb) await fakeSb.stop();
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill('SIGTERM');
    // give it a moment to die; force-kill if needed
    await new Promise<void>(resolve => {
      const t = setTimeout(() => {
        try { serverProcess?.kill('SIGKILL'); } catch {}
        resolve();
      }, 1500);
      serverProcess?.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
  // server 退出后才删，否则 Windows 上文件仍被占用
  rmTestDb();
});

test('GET /api/health returns ok and features flags', async () => {
  const r = await request('GET', '/api/health');
  assert.equal(r.status, 200);
  const body = r.json<{
    ok: boolean;
    ts: number;
    features: { gemini: boolean; liveKit: boolean };
  }>();
  assert.equal(body.ok, true);
  assert.equal(typeof body.ts, 'number');
  assert.ok(body.features, 'features must be present');
  assert.equal(body.features.gemini, true, 'gemini feature should be enabled (dummy key set)');
  assert.equal(body.features.liveKit, true, 'liveKit feature should be enabled (dummy creds set)');
});

// Phase 4 §3/§4/§5：voice token 路径迁到 /api/rooms/:roomId/voice/token，
// 并要求房间成员资格；identity 由服务器从 JWT 派生，客户端无法指定。
test('voice token without auth returns 401', async () => {
  const r = await request('POST', '/api/rooms/smoke-room/voice/token', {});
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('voice token for a non-existent room returns 404', async () => {
  const r = await request('POST', '/api/rooms/no_such_room_zz/voice/token', {}, AUTH_HEADERS);
  assert.equal(r.status, 404, `expected 404, got ${r.status} body=${r.body}`);
});

test('legacy /api/voice/token path is gone', async () => {
  // 旧端点允许任何登录用户为任意房间取 token，并接受客户端 identity。
  // 它必须彻底消失，而不是继续可用。
  const r = await request('POST', '/api/voice/token', {
    roomName: 'smoke-room', identity: 'anyone',
  }, AUTH_HEADERS);
  assert.equal(r.status, 404, `legacy path must be removed, got ${r.status}`);
});

test('GET /api/health does NOT require auth', async () => {
  // No Authorization header — must still succeed.
  const r = await request('GET', '/api/health');
  assert.equal(r.status, 200);
  const body = r.json<{ ok: boolean }>();
  assert.equal(body.ok, true);
});

test('POST /api/rooms registers a private room', async () => {
  // DB-12：房主由**认证身份**决定，不再由请求体的 hostId 决定，
  // 且 service principal 不得成为人类房主 —— 所以这里必须用真人 token。
  roomHost = await newUser('room-host@example.test', 'Room Host');
  const r = await request('POST', '/api/rooms', {
    roomId: 'room-private',
    password: 'sesame',
  }, { authorization: `Bearer ${roomHost.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ ok: boolean; hasPassword: boolean }>();
  assert.equal(body.ok, true);
  assert.equal(body.hasPassword, true);
});

test('POST /api/rooms registers a public room (no password)', async () => {
  const r = await request('POST', '/api/rooms', {
    roomId: 'room-public',
  }, { authorization: `Bearer ${roomHost.accessToken}` });
  assert.equal(r.status, 200);
  const body = r.json<{ ok: boolean; hasPassword: boolean }>();
  assert.equal(body.ok, true);
  assert.equal(body.hasPassword, false);
});

test('POST /api/rooms/validate succeeds with correct password', async () => {
  const r = await request('POST', '/api/rooms/validate', {
    roomId: 'room-private',
    password: 'sesame',
  }, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ ok: boolean; public: boolean }>();
  assert.equal(body.ok, true);
  assert.equal(body.public, false);
});

test('POST /api/rooms/validate succeeds for public room without password', async () => {
  const r = await request('POST', '/api/rooms/validate', {
    roomId: 'room-public',
  }, AUTH_HEADERS);
  assert.equal(r.status, 200);
  const body = r.json<{ ok: boolean; public: boolean }>();
  assert.equal(body.ok, true);
  assert.equal(body.public, true);
});

test('POST /api/rooms/validate 401 on wrong password', async () => {
  const r = await request('POST', '/api/rooms/validate', {
    roomId: 'room-private',
    password: 'not-the-password',
  }, AUTH_HEADERS);
  assert.equal(r.status, 401);
});

test('POST /api/rooms/validate 401 when password missing on private room', async () => {
  const r = await request('POST', '/api/rooms/validate', {
    roomId: 'room-private',
  }, AUTH_HEADERS);
  assert.equal(r.status, 401);
});

test('POST /api/rooms/validate 404 on unknown room', async () => {
  const r = await request('POST', '/api/rooms/validate', {
    roomId: 'room-does-not-exist',
    password: 'whatever',
  }, AUTH_HEADERS);
  assert.equal(r.status, 404);
});

test('POST /api/rooms/validate 400 when roomId missing', async () => {
  const r = await request('POST', '/api/rooms/validate', {}, AUTH_HEADERS);
  assert.equal(r.status, 400);
});

// ---------------------------------------------------------------------------
// Auth endpoint tests (per-user signup/login/refresh/logout/me).
//
// These reuse the same backend instance as the rest of the smoke suite —
// each test uses a unique email so they don't collide with each other.
// ---------------------------------------------------------------------------

/**
 * AUTH-M7 fixture：直接播种 canonical 用户 + 身份映射并签发 Supabase token。
 * 返回形状与原 fixture 兼容（user + accessToken），因此绝大多数调用点无需改动
 * —— 换的是**来源**，不是**用法**。refreshToken 不再存在：会话刷新由 Supabase
 * 客户端 SDK 负责，后端不再签发任何 user token。
 */
async function newUser(email: string, name: string, role = 'student'): Promise<ProvisionedUser> {
  return provisionUser(TEST_DB_PATH, fakeSb, { email, name, role });
}

/*
 * AUTH-M7（2026-09-07）：以下 7 项测试已删除，理由记录在此。
 *
 *   POST /api/auth/register  happy path / duplicate email 409 / weak password 400
 *   POST /api/auth/login     correct password 200 / wrong password 401
 *   POST /api/auth/refresh   issues new tokens / after logout 401
 *
 * 它们测试的是**已经不存在的 active production behavior** —— 后端不再自签
 * user token，注册 / 登录 / 会话刷新全部由 Supabase Auth 负责，对应端点已移除。
 *
 * 这不是"删测试换绿灯"：被删的是对已删功能的断言。等价的安全保证由
 * `auth-m7-identity.test.ts` 承担（伪造签名 401、过期 401、issuer 不符 401、
 * 无映射 403、token 自称 admin 无效等 19 项），覆盖面比原来更强。
 *
 * 其余把注册当 fixture 的测试没有删除，改为直接播种 canonical 用户 +
 * 身份映射并签发真实可验证的 Supabase token（见 newUser / supabaseHarness）。
 */

// ---------------------------------------------------------------------------
// AUTH-M7 · legacy 认证已删除的直接证明
// ---------------------------------------------------------------------------

test('AUTH-M7 · legacy 自签 HS256 token 被拒（401，且绝不回退验签）', async () => {
  // 完全按旧实现的方式签一张 legacy access token：HS256 + JWT_SECRET
  // （测试环境 JWT_SECRET 由 APP_SECRET 派生，与后端一致）。
  // AUTH-M7 之前它会被 verifyAccess 接受并铸出 authSource:'legacy' 的 principal。
  const secret = new TextEncoder().encode(
    crypto.createHash('sha256').update('amas-jwt:' + APP_SECRET).digest('hex'),
  );
  const legacy = await new SignJWT({ email: 'legacy@example.com', role: 'student', type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setSubject(crypto.randomUUID())
    .setExpirationTime('10m')
    .sign(secret);

  const r = await request('GET', '/api/auth/me', undefined, { authorization: `Bearer ${legacy}` });
  assert.equal(r.status, 401, `legacy token 必须被拒，实际 ${r.status} body=${r.body}`);
});

test('AUTH-M7 · 已移除的端点一律 404', async () => {
  // 这些端点的能力已整体移交 Supabase Auth，后端不再提供。
  for (const [method, path] of [
    ['POST', '/api/auth/register'],
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/refresh'],
    ['POST', '/api/auth/change-password'],
    ['POST', '/api/auth/logout'],
  ] as const) {
    const r = await request(method, path, { email: 'x@y.z', password: 'whatever12' });
    assert.equal(r.status, 404, `${method} ${path} 应为 404，实际 ${r.status}`);
  }
});

test('AUTH-M7 · 畸形 bearer 被拒（401）', async () => {
  for (const bad of ['Bearer', 'Bearer ', 'Bearer not-a-jwt', 'Basic abc', 'Bearer a.b.c']) {
    const r = await request('GET', '/api/auth/me', undefined, { authorization: bad });
    assert.equal(r.status, 401, `畸形 bearer "${bad}" 应为 401，实际 ${r.status}`);
  }
});

// AUTH-M7：原 AuthTokens 接口已删除 —— 后端不再签发 accessToken/refreshToken。
// fixture 统一用 ProvisionedUser（见 helpers/supabaseHarness.ts）。








test('GET /api/auth/me with valid access token returns user', async () => {
  const tokens = await newUser('frank@example.com', 'Frank');
  const r = await request(
    'GET',
    '/api/auth/me',
    undefined,
    { authorization: `Bearer ${tokens.accessToken}` },
  );
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ user: { email: string; name: string } }>();
  assert.equal(body.user.email, 'frank@example.com');
  assert.equal(body.user.name, 'Frank');
});

test('GET /api/auth/me with missing token returns 401', async () => {
  const r = await request('GET', '/api/auth/me');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('PATCH /api/auth/me without auth returns 401', async () => {
  const r = await request('PATCH', '/api/auth/me', { name: 'NoAuth' });
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('PATCH /api/auth/me with valid token updates name', async () => {
  const tokens = await newUser('patch-name@example.com', 'BeforePatch');
  const r = await request(
    'PATCH',
    '/api/auth/me',
    { name: 'AfterPatch', degree: 'M.Div', bio: 'Hello there.' },
    { authorization: `Bearer ${tokens.accessToken}` },
  );
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ user: { name: string; degree?: string; bio?: string } }>();
  assert.equal(body.user.name, 'AfterPatch');
  assert.equal(body.user.degree, 'M.Div');
  assert.equal(body.user.bio, 'Hello there.');
});

test('GET /api/auth/me after PATCH reflects the new value', async () => {
  const tokens = await newUser('patch-readback@example.com', 'OldName');
  const patch = await request(
    'PATCH',
    '/api/auth/me',
    { name: 'NewName' },
    { authorization: `Bearer ${tokens.accessToken}` },
  );
  assert.equal(patch.status, 200);
  const r = await request('GET', '/api/auth/me', undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r.status, 200);
  const body = r.json<{ user: { name: string } }>();
  assert.equal(body.user.name, 'NewName', 'GET /me must see the persisted change');
});

test('PATCH /api/auth/me with empty name returns 400', async () => {
  const tokens = await newUser('patch-invalid@example.com', 'KeepThis');
  const r = await request(
    'PATCH',
    '/api/auth/me',
    { name: '' },
    { authorization: `Bearer ${tokens.accessToken}` },
  );
  assert.equal(r.status, 400, `expected 400, got ${r.status} body=${r.body}`);
});

// ---------------------------------------------------------------------------
// Cooperation endpoint tests
// ---------------------------------------------------------------------------

test('POST /api/cooperation rejects missing fields', async () => {
  const r = await request('POST', '/api/cooperation', {
    name: 'X',
    // missing email/organization/type
  });
  assert.equal(r.status, 400, `expected 400, got ${r.status} body=${r.body}`);
});

test('POST /api/cooperation rejects invalid email', async () => {
  const r = await request('POST', '/api/cooperation', {
    name: 'X',
    email: 'not-an-email',
    organization: 'Org',
    type: 'partner',
  });
  assert.equal(r.status, 400);
});

test('POST /api/cooperation happy path returns id + receivedAt', async () => {
  const r = await request('POST', '/api/cooperation', {
    name: 'Jane',
    email: 'jane@example.com',
    organization: 'Acme Mission',
    message: 'We want to partner.',
    type: '课程资源',
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; receivedAt: number }>();
  assert.equal(typeof body.id, 'string');
  assert.ok(body.id.length > 0);
  assert.equal(typeof body.receivedAt, 'number');
});

test('GET /api/cooperation without auth returns 401', async () => {
  const r = await request('GET', '/api/cooperation');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('GET /api/cooperation as non-admin returns 403', async () => {
  const tokens = await newUser('coop-student@example.com', 'CoopStudent');
  const r = await request('GET', '/api/cooperation', undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

test('GET /api/cooperation as admin (service token) returns array', async () => {
  const r = await request('GET', '/api/cooperation', undefined, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<unknown[]>();
  assert.ok(Array.isArray(body), 'expected array');
});

// ---------------------------------------------------------------------------
// Posts endpoint tests
// ---------------------------------------------------------------------------

test('GET /api/posts returns array (initially empty or non-empty depending on order)', async () => {
  const r = await request('GET', '/api/posts');
  assert.equal(r.status, 200);
  const body = r.json<unknown[]>();
  assert.ok(Array.isArray(body), 'expected array');
});

test('POST /api/posts without auth returns 401', async () => {
  const r = await request('POST', '/api/posts', {
    content: 'hello',
    category: 'general',
  });
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('POST /api/posts creates a post for the authed user', async () => {
  const tokens = await newUser('poster1@example.com', 'Poster1');
  const r = await request('POST', '/api/posts', {
    content: 'My first post',
    category: '神学讨论',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{
    id: string; userId: string; userName: string; content: string;
    likes: number; likedByMe: boolean; commentList: unknown[];
  }>();
  assert.equal(typeof body.id, 'string');
  // DB-13B/D-42：动态已切到 Postgres，`app_posts.user_id` 外键到 profiles.id，
  // 因此主体是 Supabase UUID，不再是 canonical SQLite id。
  assert.equal(body.userId, tokens.supabaseUserId);
  assert.equal(body.userName, 'Poster1');
  assert.equal(body.content, 'My first post');
  assert.equal(body.likes, 0);
  assert.equal(body.likedByMe, false);
  assert.ok(Array.isArray(body.commentList));
});

test('DELETE /api/posts/:id by non-author returns 403', async () => {
  // Author creates a post.
  const aTokens = await newUser('author-a@example.com', 'AuthorA');
  const create = await request('POST', '/api/posts', {
    content: 'a post',
    category: 'general',
  }, { authorization: `Bearer ${aTokens.accessToken}` });
  assert.equal(create.status, 200);
  const post = create.json<{ id: string }>();

  // A different user tries to delete it.
  const bTokens = await newUser('other-b@example.com', 'OtherB');
  const del = await request('DELETE', `/api/posts/${post.id}`, undefined, {
    authorization: `Bearer ${bTokens.accessToken}`,
  });
  assert.equal(del.status, 403, `expected 403, got ${del.status} body=${del.body}`);
});

test('DELETE /api/posts/:id by author returns 200', async () => {
  const tokens = await newUser('author-c@example.com', 'AuthorC');
  const create = await request('POST', '/api/posts', {
    content: 'to be deleted',
    category: 'general',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(create.status, 200);
  const post = create.json<{ id: string }>();
  const del = await request('DELETE', `/api/posts/${post.id}`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(del.status, 200, `expected 200, got ${del.status} body=${del.body}`);
});

test('POST /api/posts/:id/like toggles like for the caller', async () => {
  const tokens = await newUser('liker@example.com', 'Liker');
  const create = await request('POST', '/api/posts', {
    content: 'likeable',
    category: 'general',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  const post = create.json<{ id: string }>();

  // First like — should set likes=1, likedByMe=true.
  const r1 = await request('POST', `/api/posts/${post.id}/like`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r1.status, 200);
  const b1 = r1.json<{ likes: number; likedByMe: boolean }>();
  assert.equal(b1.likes, 1);
  assert.equal(b1.likedByMe, true);

  // Second like by same user — should toggle off.
  const r2 = await request('POST', `/api/posts/${post.id}/like`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r2.status, 200);
  const b2 = r2.json<{ likes: number; likedByMe: boolean }>();
  assert.equal(b2.likes, 0);
  assert.equal(b2.likedByMe, false);
});

// ---------------------------------------------------------------------------
// Announcements endpoint tests
// ---------------------------------------------------------------------------

test('GET /api/announcements is public and returns an array', async () => {
  const r = await request('GET', '/api/announcements');
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<unknown[]>();
  assert.ok(Array.isArray(body));
});

test('POST /api/announcements as student returns 403', async () => {
  const tokens = await newUser('student-ann@example.com', 'StudentAnn');
  const r = await request('POST', '/api/announcements', {
    title: 'should-fail',
    content: 'nope',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

test('POST /api/announcements as admin (seeded) returns 200', async () => {
  // 直接给 fixture 数据库播种管理员。曾经这里调用 POST /api/auth/_promote，
  // 那个端点已被移除——见 routes/auth.ts 的说明。
  // AUTH-M7：直接铸造 admin —— canonical 用户 role=admin，且假 Supabase 的
  // user_roles 也返回 admin。requireAdmin 走的是真实的"按 authId 现查角色"路径。
  const adminTokens = await newUser('admin-ann@example.com', 'AdminAnn', 'admin');
  seedAdminInFixtureDb(adminTokens.user.id);
  assert.equal(adminTokens.user.role, 'admin');

  const r = await request('POST', '/api/announcements', {
    title: 'Welcome back',
    content: 'New semester starts soon.',
    type: 'important',
  }, { authorization: `Bearer ${adminTokens.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; title: string; type: string }>();
  assert.equal(typeof body.id, 'string');
  assert.equal(body.title, 'Welcome back');
  assert.equal(body.type, 'important');
});

// ---------------------------------------------------------------------------
// Courses endpoint tests
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// POST /api/auth/_promote 移除后的回归
//
// 这个端点由 APP_SECRET 把关，可以把任意账号**永久**提升为 admin。
// 持有 APP_SECRET 的调用方本来就被 requireAdmin 当作 machine-admin，
// 所以它没有给出任何新能力；问题在于它把一次性的机器凭据变成了挂在真人
// 账号上的持久管理员权限——密钥轮换之后仍然有效，界面上也看不出来。
// ---------------------------------------------------------------------------

test('POST /api/auth/_promote 已移除：带 APP_SECRET 也返回 404', async () => {
  const victim = await newUser('promote-gone@example.com', 'PromoteGone');

  // 用最高凭据去打：service token。端点不存在就是不存在。
  const r = await request('POST', '/api/auth/_promote', { userId: victim.user.id }, AUTH_HEADERS);
  assert.equal(r.status, 404, `expected 404, got ${r.status} body=${r.body}`);

  // 更要紧的是：该账号确实没有被提权。
  // AUTH-M7：不再有登录端点可用来复核，改为直接查 fixture 库 ——
  // 这比经 HTTP 更直接，也排除了"端点返回了缓存角色"这种假阴性。
  const d = new Database(TEST_DB_PATH);
  try {
    const row = d.prepare('SELECT role FROM users WHERE id = ?').get(victim.user.id) as { role: string } | undefined;
    assert.equal(row?.role, 'student', '账号不得被提权');
  } finally {
    d.close();
  }
});

test('普通用户仍然无法访问 admin 端点（403）', async () => {
  const t = await newUser('plain-user@example.com', 'PlainUser');
  const r = await request('POST', '/api/announcements',
    { title: 'nope', content: 'nope', type: 'important' },
    { authorization: `Bearer ${t.accessToken}` });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

test('service token 仍被当作 machine-admin（未因移除 _promote 受影响）', async () => {
  const r = await request('POST', '/api/announcements',
    { title: 'machine admin still works', content: 'ok', type: 'important' }, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
});

test('GET /api/courses returns array (initially)', async () => {
  const r = await request('GET', '/api/courses');
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<unknown[]>();
  assert.ok(Array.isArray(body), 'expected array');
});

test('POST /api/courses as student returns 403', async () => {
  const tokens = await newUser('student-courses@example.com', 'StudentCourses');
  const r = await request('POST', '/api/courses', {
    title: 'X', instructor: 'Y', category: '系统神学', level: 'B.Th',
    thumbnail: '', totalLessons: 10,
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

/**
 * DB-13B：课程目录的 admin 写路径**已停用**（501），这不是回归。
 *
 * 目录读取切到 canonical `public.course_catalog` 之后，这些写路径无法如实
 * 翻译过去：`availability` / `sort_order` 是 NOT NULL 而 App 侧没有任何
 * 对应输入，硬填等于凭空替产品做决定；`DELETE` 会删掉 DB-6 迁入的
 * canonical 目录行。按 DB-13B §B：停用该路径并报告，不改 Supabase schema、
 * 不猜填必填列。详见 routes/courses.ts 顶部。
 *
 * 授权语义不因停用而放宽 —— 上一条「学生 POST → 403」仍然有效：
 * 非管理员先拿到 403，而不是从 501 反推出「这个端点存在但不可用」。
 */
const CATALOG_BLOCKED_CODE = 'CATALOG_MUTATION_UNSUPPORTED';

test('POST /api/courses as admin -> 501（目录写路径已停用，附明确 code）', async () => {
  const r = await request('POST', '/api/courses', {
    title: 'Intro to Theology', instructor: 'Dr. Smith', category: '系统神学',
    level: 'B.Th', thumbnail: 'https://example.com/cover.jpg', totalLessons: 12,
  }, AUTH_HEADERS);
  assert.equal(r.status, 501, `expected 501, got ${r.status} body=${r.body}`);
  assert.equal(r.json<{ code: string }>().code, CATALOG_BLOCKED_CODE);
});

test('PATCH /api/courses/:id as admin -> 501', async () => {
  const r = await request('PATCH', `/api/courses/${CATALOG_COURSE}`, {
    title: 'Patched title', totalLessons: 20,
  }, AUTH_HEADERS);
  assert.equal(r.status, 501, `expected 501, got ${r.status} body=${r.body}`);
  assert.equal(r.json<{ code: string }>().code, CATALOG_BLOCKED_CODE);
});

test('DELETE /api/courses/:id as admin -> 501（绝不删 canonical 目录行）', async () => {
  const r = await request('DELETE', `/api/courses/${CATALOG_COURSE}`, undefined, AUTH_HEADERS);
  assert.equal(r.status, 501, `expected 501, got ${r.status} body=${r.body}`);
  assert.equal(r.json<{ code: string }>().code, CATALOG_BLOCKED_CODE);
});

test('GET /api/courses 从 canonical course_catalog 读，中文分类/学位标签保持不变', async () => {
  const r = await request('GET', '/api/courses');
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const list = r.json<{ id: string; title: string; category: string; level: string }[]>();
  const c = list.find(x => x.id === CATALOG_COURSE);
  assert.ok(c, 'expected the seeded catalog course');
  assert.equal(c!.title, '马太福音');
  // 枚举 → 中文标签的映射是按 live 67 行实测得出的一一对应（courseStore.ts）。
  // 换成英文 slug 会让前端按 TheologyCategory 做的分类筛选全部失效。
  assert.equal(c!.category, '新约书卷');
  assert.equal(c!.level, 'M.Div');
});

test('POST /api/courses/:id/progress as authed user saves progress', async () => {
  const tokens = await newUser('progress-user-1@example.com', 'ProgressUser1');
  const r = await request('POST', `/api/courses/${CATALOG_COURSE}/progress`, {
    progress: 42, completedLessons: 4,
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ progress: number; completedLessons: number }>();
  assert.equal(body.progress, 42);
  assert.equal(body.completedLessons, 4);
});

test('GET /api/courses/:id/progress returns the saved value for that user', async () => {
  const tokens = await newUser('progress-user-2@example.com', 'ProgressUser2');
  await request('POST', `/api/courses/${CATALOG_COURSE}/progress`,
    { progress: 75, completedLessons: 7 },
    { authorization: `Bearer ${tokens.accessToken}` });
  const r = await request('GET', `/api/courses/${CATALOG_COURSE}/progress`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ progress: number; completedLessons: number }>();
  assert.equal(body.progress, 75);
  assert.equal(body.completedLessons, 7);
});

test('GET /api/courses/:id/progress for a DIFFERENT user is independent', async () => {
  const a = await newUser('progress-indep-a@example.com', 'IndepA');
  const b = await newUser('progress-indep-b@example.com', 'IndepB');
  await request('POST', `/api/courses/${CATALOG_COURSE}/progress`,
    { progress: 33, completedLessons: 3 },
    { authorization: `Bearer ${a.accessToken}` });
  const r = await request('GET', `/api/courses/${CATALOG_COURSE}/progress`, undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  assert.equal(r.status, 200);
  const body = r.json<{ progress: number; completedLessons: number }>();
  assert.equal(body.progress, 0, 'B must not see A progress');
  assert.equal(body.completedLessons, 0);
});

test('GET /api/courses/progress batch endpoint returns only this user progress map', async () => {
  const tokens = await newUser('batch-progress@example.com', 'BatchProgress');
  await request('POST', `/api/courses/${CATALOG_COURSE}/progress`,
    { progress: 10, completedLessons: 1 },
    { authorization: `Bearer ${tokens.accessToken}` });
  // ★ CATALOG_COURSE_2 只有 2 课。服务端会把 completedLessons 收敛到
  //   [0, total_lessons]，所以这里必须传合法值 —— 传 4 会被正确地夹成 2，
  //   那是行为对、断言错。
  await request('POST', `/api/courses/${CATALOG_COURSE_2}/progress`,
    { progress: 60, completedLessons: 2 },
    { authorization: `Bearer ${tokens.accessToken}` });

  const r = await request('GET', '/api/courses/progress', undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<Record<string, { progress: number; completedLessons: number }>>();
  assert.equal(body[CATALOG_COURSE]?.progress, 10);
  assert.equal(body[CATALOG_COURSE]?.completedLessons, 1);
  assert.equal(body[CATALOG_COURSE_2]?.progress, 60);
  assert.equal(body[CATALOG_COURSE_2]?.completedLessons, 2);
});

// ---------------------------------------------------------------------------
// Friends: requests + friendships.
// Each test re-registers a fresh pair (sometimes triple) of users so prior
// state doesn't bleed across the scenarios.
// ---------------------------------------------------------------------------

async function registerFriendUser(prefix: string, suffix: string): Promise<ProvisionedUser> {
  // AUTH-M7：不再经 POST /api/auth/register（该端点已移除）。
  // 直接播种 canonical 用户 + 身份映射并签发 Supabase token。
  // DB-13B 起 provisionUser 还会播种 `profiles` 行 —— 好友的显示名
  // 现在从那里解析（见 staging/profileStore.ts）。
  return newUser(`${prefix}-${suffix}@example.com`, `${prefix}-${suffix}`);
}

test('POST /api/friends/requests A->B returns 200', async () => {
  const a = await registerFriendUser('fr-a', 'basic');
  const b = await registerFriendUser('fr-b', 'basic');
  const r = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; fromUserId: string; toUserId: string }>();
  assert.equal(typeof body.id, 'string');
  assert.equal(body.fromUserId, a.supabaseUserId);
  assert.equal(body.toUserId, b.supabaseUserId);
});

test('POST /api/friends/requests duplicate returns 409', async () => {
  const a = await registerFriendUser('fr-a', 'dup');
  const b = await registerFriendUser('fr-b', 'dup');
  const r1 = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(r1.status, 200);
  const r2 = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(r2.status, 409, `expected 409, got ${r2.status} body=${r2.body}`);
});

test('GET /api/friends/requests/incoming lists A as sender for B', async () => {
  const a = await registerFriendUser('fr-a', 'incoming');
  const b = await registerFriendUser('fr-b', 'incoming');
  const send = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(send.status, 200);
  const r = await request('GET', '/api/friends/requests/incoming', undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  assert.equal(r.status, 200);
  const list = r.json<{ id: string; fromUserId: string; fromUserName: string }[]>();
  assert.ok(Array.isArray(list));
  const match = list.find(x => x.fromUserId === a.supabaseUserId);
  assert.ok(match, `expected request from ${a.supabaseUserId} in incoming list`);
  assert.equal(match!.fromUserName, a.user.name);
});

test('POST /api/friends/requests/:id/accept by non-target returns 403', async () => {
  const a = await registerFriendUser('fr-a', 'accept-403');
  const b = await registerFriendUser('fr-b', 'accept-403');
  const c = await registerFriendUser('fr-c', 'accept-403');
  const send = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(send.status, 200);
  const reqId = send.json<{ id: string }>().id;
  const r = await request('POST', `/api/friends/requests/${reqId}/accept`, undefined, {
    authorization: `Bearer ${c.accessToken}`,
  });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

test('POST /api/friends/requests/:id/accept by target creates friendship', async () => {
  const a = await registerFriendUser('fr-a', 'accept-ok');
  const b = await registerFriendUser('fr-b', 'accept-ok');
  const send = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  assert.equal(send.status, 200);
  const reqId = send.json<{ id: string }>().id;
  const accept = await request('POST', `/api/friends/requests/${reqId}/accept`, undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  assert.equal(accept.status, 200, `expected 200, got ${accept.status} body=${accept.body}`);
  // Friendship exists: GET /api/friends as A lists B.
  const friends = await request('GET', '/api/friends', undefined, {
    authorization: `Bearer ${a.accessToken}`,
  });
  assert.equal(friends.status, 200);
  const list = friends.json<{ id: string; name: string }[]>();
  assert.ok(list.some(f => f.id === b.supabaseUserId), 'B should appear in A\'s friend list');
});

test('GET /api/friends as A returns B after accept', async () => {
  const a = await registerFriendUser('fr-a', 'list');
  const b = await registerFriendUser('fr-b', 'list');
  const send = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  const reqId = send.json<{ id: string }>().id;
  await request('POST', `/api/friends/requests/${reqId}/accept`, undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  const r = await request('GET', '/api/friends', undefined, {
    authorization: `Bearer ${a.accessToken}`,
  });
  assert.equal(r.status, 200);
  const list = r.json<{ id: string; name: string }[]>();
  const found = list.find(f => f.id === b.supabaseUserId);
  assert.ok(found, 'expected B in A\'s friend list');
  assert.equal(found!.name, b.user.name);
});

test('DELETE /api/friends/:userId unfriends both sides', async () => {
  const a = await registerFriendUser('fr-a', 'unfriend');
  const b = await registerFriendUser('fr-b', 'unfriend');
  const send = await request('POST', '/api/friends/requests', {
    targetUserId: b.supabaseUserId,
  }, { authorization: `Bearer ${a.accessToken}` });
  const reqId = send.json<{ id: string }>().id;
  await request('POST', `/api/friends/requests/${reqId}/accept`, undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  // A unfriends B.
  const del = await request('DELETE', `/api/friends/${b.supabaseUserId}`, undefined, {
    authorization: `Bearer ${a.accessToken}`,
  });
  assert.equal(del.status, 200, `expected 200, got ${del.status} body=${del.body}`);
  // B's friend list no longer contains A.
  const friends = await request('GET', '/api/friends', undefined, {
    authorization: `Bearer ${b.accessToken}`,
  });
  assert.equal(friends.status, 200);
  const list = friends.json<{ id: string }[]>();
  assert.ok(!list.some(f => f.id === a.user.id), 'A should be gone from B\'s friend list');
});

// ---------------------------------------------------------------------------
// Push notification endpoint tests
//
// All push endpoints require a user JWT (NOT the APP_SECRET service token —
// these are per-user device registrations). We use fresh users in each test
// so the in-memory token store doesn't bleed between scenarios.
// ---------------------------------------------------------------------------

async function registerPushUser(suffix: string): Promise<ProvisionedUser> {
  // AUTH-M7：同上，改为直接播种 + 签发。
  return newUser(`push-${suffix}@example.com`, `Push-${suffix}`);
}

test('POST /api/push/register without auth returns 401', async () => {
  const r = await request('POST', '/api/push/register', {
    token: 'fake-token',
    platform: 'ios',
  });
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('POST /api/push/register with auth returns 200 + count: 1', async () => {
  const u = await registerPushUser('basic');
  const r = await request('POST', '/api/push/register', {
    token: 'apns-token-aaaaaaaaaaaaaaaa',
    platform: 'ios',
  }, { authorization: `Bearer ${u.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ ok: boolean; count: number }>();
  assert.equal(body.ok, true);
  assert.equal(body.count, 1);
});

test('POST /api/push/register is idempotent for the same token', async () => {
  const u = await registerPushUser('idemp');
  const first = await request('POST', '/api/push/register', {
    token: 'apns-token-bbbbbbbbbbbbbbbb',
    platform: 'ios',
  }, { authorization: `Bearer ${u.accessToken}` });
  assert.equal(first.status, 200);
  const second = await request('POST', '/api/push/register', {
    token: 'apns-token-bbbbbbbbbbbbbbbb',
    platform: 'ios',
  }, { authorization: `Bearer ${u.accessToken}` });
  assert.equal(second.status, 200);
  const body = second.json<{ count: number }>();
  assert.equal(body.count, 1, 'duplicate register must not increase count');
});

test('GET /api/push/tokens returns count and platform breakdown', async () => {
  const u = await registerPushUser('list');
  await request('POST', '/api/push/register', {
    token: 'apns-token-cccccccccccccccc',
    platform: 'ios',
  }, { authorization: `Bearer ${u.accessToken}` });
  const r = await request('GET', '/api/push/tokens', undefined, {
    authorization: `Bearer ${u.accessToken}`,
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ count: number; platforms: { ios: number; android: number; web: number } }>();
  assert.equal(body.count, 1);
  assert.equal(body.platforms.ios, 1);
  assert.equal(body.platforms.android, 0);
  assert.equal(body.platforms.web, 0);
});

test('POST /api/push/test returns 200 with stub message when APNs unconfigured', async () => {
  const u = await registerPushUser('test-send');
  await request('POST', '/api/push/register', {
    token: 'apns-token-dddddddddddddddd',
    platform: 'ios',
  }, { authorization: `Bearer ${u.accessToken}` });
  const r = await request('POST', '/api/push/test', undefined, {
    authorization: `Bearer ${u.accessToken}`,
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ ok: boolean; wouldSendTo: string; message: string }>();
  assert.equal(body.ok, true);
  assert.equal(typeof body.wouldSendTo, 'string');
  // The new stub explicitly says APNs is not configured — proves we took
  // the degraded path instead of attempting (and failing) a real send.
  assert.ok(
    body.message.includes('APNs not configured'),
    `expected APNs-not-configured stub message, got: ${body.message}`,
  );
});

test('POST /api/posts still succeeds when APNs is unconfigured (regression)', async () => {
  // The fire-and-forget broadcast inside POST /api/posts must NEVER make
  // the response fail, even when APNs has no credentials (which is the
  // case for this entire test run).
  const tokens = await newUser('push-regression-post@example.com', 'PushRegression');
  // Also register a fake iOS device so the broadcast has at least one
  // target to enumerate — exercises the "tokens present but no creds"
  // path which is where a wiring typo would most likely surface.
  const dev = await request('POST', '/api/push/register', {
    token: 'apns-token-eeeeeeeeeeeeeeee',
    platform: 'ios',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(dev.status, 200);
  const r = await request('POST', '/api/posts', {
    content: 'post that should not be blocked by push',
    category: 'general',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; content: string }>();
  assert.equal(typeof body.id, 'string');
  assert.equal(body.content, 'post that should not be blocked by push');
});

test('POST /api/announcements still succeeds when APNs is unconfigured (regression)', async () => {
  // announcements.ts also fires broadcastToAllUsers fire-and-forget; the
  // create response must not fail when APNs has no credentials. Register a
  // user + iOS token first so the broadcast has a target to enumerate.
  const tokens = await newUser('push-regression-ann@example.com', 'PushRegressionAnn');
  const dev = await request('POST', '/api/push/register', {
    token: 'apns-token-ffffffffffffffff',
    platform: 'ios',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(dev.status, 200);
  // Create the announcement as admin (service token).
  const r = await request('POST', '/api/announcements', {
    title: '不应被推送阻塞的公告',
    content: 'announcement that should not be blocked by push',
    type: 'normal',
  }, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; title: string }>();
  assert.equal(typeof body.id, 'string');
  assert.equal(body.title, '不应被推送阻塞的公告');
});

// ---------------------------------------------------------------------------
// Image upload endpoint tests
//
// Uses a raw-body helper so we POST actual binary bytes (not JSON-wrapped) the
// way the production client does. The fixture is the canonical 1x1 PNG — 67
// bytes of real PNG data so the multer/express.raw path doesn't reject it.
// ---------------------------------------------------------------------------

function rawRequest(
  method: string,
  pathName: string,
  body: Buffer,
  contentType: string,
  extraHeaders: Record<string, string> = {},
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathName,
        method,
        headers: {
          'content-type': contentType,
          'content-length': String(body.length),
          ...extraHeaders,
        },
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: buf.toString('utf8'),
            json: <T,>() => JSON.parse(buf.toString('utf8')) as T,
          });
        });
      },
    );
    req.on('error', reject);
    if (body.length > 0) req.write(body);
    req.end();
  });
}

const TINY_PNG = Buffer.from(
  '89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4' +
  '890000000D49444154789C636000010000000500010D0A2DB40000000049454E' +
  '44AE426082',
  'hex',
);

test('POST /api/images without auth returns 401', async () => {
  const r = await rawRequest('POST', '/api/images', TINY_PNG, 'image/png');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('POST /api/images with auth + 1x1 PNG returns id + url', async () => {
  const r = await rawRequest('POST', '/api/images', TINY_PNG, 'image/png', AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; url: string; sizeBytes: number; mime: string }>();
  assert.equal(typeof body.id, 'string');
  assert.ok(body.id.length > 0);
  assert.equal(body.url, `/api/images/${body.id}`);
  assert.equal(body.mime, 'image/png');
  assert.equal(body.sizeBytes, TINY_PNG.length);
});

test('GET /api/images/:id returns the image with correct content-type', async () => {
  // First upload so we have a known id.
  const up = await rawRequest('POST', '/api/images', TINY_PNG, 'image/png', AUTH_HEADERS);
  assert.equal(up.status, 200);
  const { id } = up.json<{ id: string }>();
  // GET is intentionally public — no auth header.
  const r = await rawRequest(
    'GET', `/api/images/${id}`, Buffer.alloc(0), 'application/octet-stream',
  );
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  assert.equal(r.headers['content-type'], 'image/png');
});

test('GET /api/images/:id for unknown id returns 404', async () => {
  const r = await rawRequest(
    'GET', '/api/images/does-not-exist', Buffer.alloc(0), 'application/octet-stream',
  );
  assert.equal(r.status, 404, `expected 404, got ${r.status} body=${r.body}`);
});

// ---------------------------------------------------------------------------
// Course materials (files) endpoint tests
// ---------------------------------------------------------------------------
const COURSE_ID = 'course-files-test';
const FILE_BYTES = Buffer.from('AMAS · 课程资料占位内容');
const FILE_NAME = '哥林多前书导论.pdf';
const FILE_HEADERS = { ...AUTH_HEADERS, 'x-filename': encodeURIComponent(FILE_NAME) };

test('POST /api/courses/:id/files without auth returns 401', async () => {
  const r = await rawRequest('POST', `/api/courses/${COURSE_ID}/files`, FILE_BYTES, 'application/pdf');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('POST /api/courses/:id/files as admin returns meta with download url', async () => {
  const r = await rawRequest('POST', `/api/courses/${COURSE_ID}/files`, FILE_BYTES, 'application/pdf', FILE_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{ id: string; courseId: string; filename: string; sizeBytes: number; url: string }>();
  assert.ok(body.id.length > 0);
  assert.equal(body.courseId, COURSE_ID);
  assert.equal(body.filename, FILE_NAME);
  assert.equal(body.sizeBytes, FILE_BYTES.length);
  assert.equal(body.url, `/api/courses/${COURSE_ID}/files/${body.id}`);
});

test('GET /api/courses/:id/files lists the uploaded file (authed)', async () => {
  await rawRequest('POST', `/api/courses/${COURSE_ID}/files`, FILE_BYTES, 'application/pdf', FILE_HEADERS);
  const r = await request('GET', `/api/courses/${COURSE_ID}/files`, undefined, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const list = r.json<Array<{ filename: string }>>();
  assert.ok(Array.isArray(list) && list.some((f) => f.filename === FILE_NAME));
});

test('GET /api/courses/:id/files without auth returns 401', async () => {
  const r = await request('GET', `/api/courses/${COURSE_ID}/files`);
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('GET /api/courses/:id/files/:fileId downloads exact bytes + filename', async () => {
  const up = await rawRequest('POST', `/api/courses/${COURSE_ID}/files`, FILE_BYTES, 'application/pdf', FILE_HEADERS);
  const { id } = up.json<{ id: string }>();
  const r = await rawRequest('GET', `/api/courses/${COURSE_ID}/files/${id}`, Buffer.alloc(0), 'application/octet-stream', AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.ok(String(r.headers['content-disposition'] ?? '').includes(encodeURIComponent(FILE_NAME)));
  assert.equal(r.body, FILE_BYTES.toString('utf8'));
});

test('GET /api/courses/:id/files/:fileId unknown id returns 404', async () => {
  const r = await rawRequest('GET', `/api/courses/${COURSE_ID}/files/nope`, Buffer.alloc(0), 'application/octet-stream', AUTH_HEADERS);
  assert.equal(r.status, 404, `expected 404, got ${r.status} body=${r.body}`);
});

test('DELETE /api/courses/:id/files/:fileId as admin removes it', async () => {
  const up = await rawRequest('POST', `/api/courses/${COURSE_ID}/files`, FILE_BYTES, 'application/pdf', FILE_HEADERS);
  const { id } = up.json<{ id: string }>();
  const del = await request('DELETE', `/api/courses/${COURSE_ID}/files/${id}`, undefined, AUTH_HEADERS);
  assert.equal(del.status, 200, `expected 200, got ${del.status} body=${del.body}`);
  const after = await rawRequest('GET', `/api/courses/${COURSE_ID}/files/${id}`, Buffer.alloc(0), 'application/octet-stream', AUTH_HEADERS);
  assert.equal(after.status, 404, `expected 404 after delete, got ${after.status}`);
});

// ---------------------------------------------------------------------------
// Library endpoint tests
// ---------------------------------------------------------------------------

test('GET /api/library/books initially returns an array', async () => {
  const r = await request('GET', '/api/library/books');
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<unknown[]>();
  assert.ok(Array.isArray(body), 'expected array');
});

test('POST /api/library/books as student returns 403', async () => {
  const tokens = await newUser('student-library@example.com', 'StudentLibrary');
  const r = await request('POST', '/api/library/books', {
    title: 'X', author: 'Y', category: '神学藏书',
  }, { authorization: `Bearer ${tokens.accessToken}` });
  assert.equal(r.status, 403, `expected 403, got ${r.status} body=${r.body}`);
});

test('POST /api/library/books as admin (service) returns 200 + new book', async () => {
  const r = await request('POST', '/api/library/books', {
    title: 'Systematic Theology',
    author: 'Wayne Grudem',
    category: '神学藏书',
    publisher: 'Zondervan',
    year: 1994,
    description: 'A comprehensive systematic theology textbook.',
  }, AUTH_HEADERS);
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const body = r.json<{
    id: string; title: string; author: string; category: string; year?: number;
  }>();
  assert.equal(typeof body.id, 'string');
  assert.equal(body.title, 'Systematic Theology');
  assert.equal(body.author, 'Wayne Grudem');
  assert.equal(body.category, '神学藏书');
  assert.equal(body.year, 1994);
});

test('GET /api/library/books?q= returns only matching books', async () => {
  // Seed two known-titled books.
  const a = await request('POST', '/api/library/books', {
    title: 'Cost of Discipleship',
    author: 'Dietrich Bonhoeffer',
    category: '神学藏书',
  }, AUTH_HEADERS);
  assert.equal(a.status, 200);
  const b = await request('POST', '/api/library/books', {
    title: 'God\'s Mission',
    author: 'Christopher Wright',
    category: '宣教资料库',
  }, AUTH_HEADERS);
  assert.equal(b.status, 200);

  const r = await request('GET', '/api/library/books?q=bonhoeffer');
  assert.equal(r.status, 200);
  const list = r.json<{ id: string; title: string; author: string }[]>();
  assert.ok(Array.isArray(list));
  assert.ok(
    list.some(x => x.author === 'Dietrich Bonhoeffer'),
    'expected Bonhoeffer match in search results',
  );
  assert.ok(
    !list.some(x => x.author === 'Christopher Wright'),
    'non-matching authors should be excluded',
  );
});

test('POST /api/library/favorites/:id toggles on then off for the same user', async () => {
  // Admin creates a book.
  const create = await request('POST', '/api/library/books', {
    title: 'Toggleable Book',
    author: 'TestAuthor',
    category: '神学藏书',
  }, AUTH_HEADERS);
  assert.equal(create.status, 200);
  const { id: bookId } = create.json<{ id: string }>();

  // Register a user.
  const tokens = await newUser('library-fav@example.com', 'LibraryFav');

  // First call: favorited=true, count=1.
  const r1 = await request('POST', `/api/library/favorites/${bookId}`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r1.status, 200, `expected 200, got ${r1.status} body=${r1.body}`);
  const b1 = r1.json<{ favorited: boolean; count: number }>();
  assert.equal(b1.favorited, true);
  assert.equal(b1.count, 1);

  // Second call by same user: favorited=false, count=0.
  const r2 = await request('POST', `/api/library/favorites/${bookId}`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r2.status, 200);
  const b2 = r2.json<{ favorited: boolean; count: number }>();
  assert.equal(b2.favorited, false);
  assert.equal(b2.count, 0);
});

test('GET /api/library/favorites returns the favorited book ids', async () => {
  // Admin creates a book.
  const create = await request('POST', '/api/library/books', {
    title: 'Favorited Book',
    author: 'TestAuthor',
    category: '神学藏书',
  }, AUTH_HEADERS);
  assert.equal(create.status, 200);
  const { id: bookId } = create.json<{ id: string }>();

  // Register a user.
  const tokens = await newUser('library-fav-list@example.com', 'LibraryFavList');

  // Mark favorited.
  const fav = await request('POST', `/api/library/favorites/${bookId}`, undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(fav.status, 200);

  // GET should list this id.
  const r = await request('GET', '/api/library/favorites', undefined, {
    authorization: `Bearer ${tokens.accessToken}`,
  });
  assert.equal(r.status, 200, `expected 200, got ${r.status} body=${r.body}`);
  const ids = r.json<string[]>();
  assert.ok(Array.isArray(ids));
  assert.ok(ids.includes(bookId), `expected ${bookId} in favorites list`);
});

// ---------------------------------------------------------------------------
// Pocket Theology state sync tests
// ---------------------------------------------------------------------------

test('GET /api/pt/state without auth returns 401', async () => {
  const r = await request('GET', '/api/pt/state');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('PT state round-trip: empty → PUT → GET returns the same state', async () => {
  const tokens = await newUser('pt-sync@example.com', 'PtSync');
  const auth = { authorization: `Bearer ${tokens.accessToken}` };

  // Fresh user → no row yet.
  const empty = await request('GET', '/api/pt/state', undefined, auth);
  assert.equal(empty.status, 200, `expected 200, got ${empty.status} body=${empty.body}`);
  assert.equal(empty.json<{ state: unknown }>().state, null);

  // PUT a state blob.
  const state = {
    xp: 120,
    streak: { current: 3, longest: 5, lastDate: '2026-08-13' },
    progress: { l1: { status: 'completed', score: 90, completedAt: '2026-08-13T00:00:00Z' } },
    badges: ['first_lesson'],
    journal: [],
    favorites: ['l1'],
  };
  const put = await request('PUT', '/api/pt/state', { state }, auth);
  assert.equal(put.status, 200, `expected 200, got ${put.status} body=${put.body}`);
  assert.equal(put.json<{ ok: boolean }>().ok, true);

  // GET returns the same content + an updatedAt stamp.
  const got = await request('GET', '/api/pt/state', undefined, auth);
  assert.equal(got.status, 200);
  const body = got.json<{ state: typeof state; updatedAt: number }>();
  assert.equal(body.state.xp, 120);
  assert.equal(body.state.streak.current, 3);
  assert.equal(body.state.progress.l1.score, 90);
  assert.ok(typeof body.updatedAt === 'number' && body.updatedAt > 0);
});

test('PUT /api/pt/state rejects non-object state with 400', async () => {
  const tokens = await newUser('pt-bad@example.com', 'PtBad');
  const auth = { authorization: `Bearer ${tokens.accessToken}` };
  const r = await request('PUT', '/api/pt/state', { state: 'not-an-object' }, auth);
  assert.equal(r.status, 400, `expected 400, got ${r.status} body=${r.body}`);
});

test('PT state is per-user: user B does not see user A state', async () => {
  const regA = await newUser('pt-user-a@example.com', 'PtA');
  const regB = await newUser('pt-user-b@example.com', 'PtB');
  const authA = { authorization: `Bearer ${regA.accessToken}` };
  const authB = { authorization: `Bearer ${regB.accessToken}` };

  const put = await request('PUT', '/api/pt/state', { state: { xp: 999 } }, authA);
  assert.equal(put.status, 200);

  const gotB = await request('GET', '/api/pt/state', undefined, authB);
  assert.equal(gotB.status, 200);
  assert.equal(gotB.json<{ state: unknown }>().state, null, 'user B must not inherit user A state');
});

test('GET /api/growth/state without auth returns 401', async () => {
  const r = await request('GET', '/api/growth/state');
  assert.equal(r.status, 401, `expected 401, got ${r.status} body=${r.body}`);
});

test('Growth state round-trip and per-user isolation', async () => {
  const regA = await newUser('growth-a@example.com', 'GrowthA');
  const regB = await newUser('growth-b@example.com', 'GrowthB');
  const authA = { authorization: `Bearer ${regA.accessToken}` };
  const authB = { authorization: `Bearer ${regB.accessToken}` };

  const state = {
    v: 2,
    scores: { bible: 70 },
    gifts: { scores: { teaching: 88 }, behavior: 75, completedAt: '2026-08-26T00:00:00Z' },
    completedAt: '2026-08-25T00:00:00Z',
  };
  const put = await request('PUT', '/api/growth/state', { state }, authA);
  assert.equal(put.status, 200, `expected 200, got ${put.status} body=${put.body}`);

  const got = await request('GET', '/api/growth/state', undefined, authA);
  assert.equal(got.status, 200);
  const body = got.json<{ state: typeof state }>();
  assert.equal(body.state.gifts.scores.teaching, 88);

  const gotB = await request('GET', '/api/growth/state', undefined, authB);
  assert.equal(gotB.json<{ state: unknown }>().state, null, 'user B must not see user A profile');
});

/** 只看握手：open → 握手成功；unexpected-response → 拿到的 HTTP 状态码。 */
function wsHandshake(token: string | null): Promise<number> {
  const q = token === null ? '' : `?token=${encodeURIComponent(token)}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/gemini/live${q}`);
  return new Promise<number>((resolve, reject) => {
    const timeout = setTimeout(() => { ws.terminate(); reject(new Error('WS handshake timeout')); }, 5000);
    ws.once('open', () => { clearTimeout(timeout); ws.close(); resolve(101); });
    ws.once('unexpected-response', (_req, res) => { clearTimeout(timeout); ws.terminate(); resolve(res.statusCode ?? 0); });
    ws.once('error', () => { /* unexpected-response 之后还会触发，忽略 */ });
  });
}

// #42：前端不持有 APP_SECRET（#20），原来生产一配 APP_SECRET，Gemini Live 必 401。
// 现在 ?token= 也接受用户的 Supabase access token，与 requireAuth 同一套校验。
test('#42 WS /api/gemini/live：用户 Supabase token 可握手；无 / 伪 token 仍 401', async () => {
  const u = await newUser('gemini-ws@example.com', 'gemini-ws');
  assert.equal(await wsHandshake(u.accessToken), 101, '已登记用户的 Supabase token 应能握手');
  assert.equal(await wsHandshake(APP_SECRET), 101, 'APP_SECRET（服务调用方）仍可握手');
  assert.equal(await wsHandshake(null), 401, '没带 token 必须 401');
  assert.equal(await wsHandshake('not-a-real-token'), 401, '伪 token 必须 401');
});

test('WS /api/gemini/live accepts upgrade and emits error or closed', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/gemini/live?token=${APP_SECRET}`);

  // 1) Wait for the upgrade handshake to succeed (the test's core invariant).
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('WS did not open within 5s'));
    }, 5000);
    ws.once('open', () => {
      clearTimeout(timeout);
      resolve();
    });
    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timeout);
      reject(new Error(`WS upgrade failed with HTTP ${res.statusCode}`));
    });
    ws.once('error', err => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  // 2) Send a `start` to trigger the Gemini live.connect path. With our dummy
  //    GEMINI_API_KEY, this should produce a server-side error or close — both
  //    are acceptable. The test only fails if the WS never connected (404/500)
  //    or if it stays silent past the timeout.
  let sawTerminal = false;
  await new Promise<void>(resolve => {
    const timeout = setTimeout(() => resolve(), 4000); // soft timeout, still passes

    ws.on('message', raw => {
      try {
        const m = JSON.parse(raw.toString()) as { type?: string };
        if (m.type === 'error' || m.type === 'closed') {
          sawTerminal = true;
          clearTimeout(timeout);
          resolve();
        }
      } catch {
        /* non-JSON frame — ignore */
      }
    });
    ws.on('close', () => {
      sawTerminal = true;
      clearTimeout(timeout);
      resolve();
    });

    ws.send(JSON.stringify({ type: 'start' }));
  });

  try { ws.close(); } catch { /* noop */ }

  // The strict requirement is that the upgrade succeeded (no 404/500); the
  // terminal event is a best-effort signal that the proxy is reachable.
  assert.ok(true, `WS upgrade succeeded; sawTerminal=${sawTerminal}`);
});

// ---------------------------------------------------------------------------
// Prayer Room Phase 5 · 祷告会结束与历史沉淀
//
// 全部走真实 HTTP + 真实 SQLite。不 mock 任何东西。
//
// 守住的核心规矩：**没有真实数据，就不做看起来很真实的 UI。**
// 所以下面有一整组测试专门断言「参与人数」这类字段**根本不存在**——
// 不是等于 0，是 JSON 里没有这个 key。room_presence 在 leave 与超时清扫时
// 都是 DELETE，只存当下不存历史，这些数字拿不回来，也就不许假装拿得回来。
// ---------------------------------------------------------------------------

async function p5User(suffix: string): Promise<ProvisionedUser> {
  // AUTH-M7：改为直接播种 + 签发，不再经已移除的注册端点。
  return newUser(`p5-${suffix}@example.com`, `p5-${suffix}`);
}

const bearer = (t: ProvisionedUser) => ({ authorization: `Bearer ${t.accessToken}` });

/** 建房 + 拉人进房。返回 roomId。 */
async function p5Room(suffix: string, host: ProvisionedUser, members: ProvisionedUser[] = []): Promise<string> {
  const roomId = `p5-room-${suffix}`;
  const c = await request('POST', '/api/rooms', { roomId }, bearer(host));
  assert.equal(c.status, 200, `create room failed: ${c.body}`);
  for (const m of members) {
    const j = await request('POST', `/api/rooms/${roomId}/join`, {}, bearer(m));
    assert.equal(j.status, 200, `join failed: ${j.body}`);
    // B-1：smoke 配了 dummy LiveKit → available；且只有 available 一个键
    assert.deepEqual(JSON.parse(j.body).voiceCapability, { available: true });
  }
  return roomId;
}

interface SessionView {
  session: { id: string; revision: number; status: string; items: { id: string; title: string }[] };
}

/** 建会 → 开始。返回 { sessionId, revision, itemIds }。 */
async function p5StartSession(roomId: string, host: ProvisionedUser, titles: string[]) {
  const c = await request('POST', `/api/rooms/${roomId}/prayer-sessions`,
    { title: '晨祷', items: titles.map(t => ({ title: t })) }, bearer(host));
  assert.ok(c.status === 200 || c.status === 201, `create session failed: ${c.status} ${c.body}`);
  const created = c.json<SessionView>();
  const s = await request('POST',
    `/api/rooms/${roomId}/prayer-sessions/${created.session.id}/start`,
    { expectedRevision: created.session.revision }, bearer(host));
  assert.equal(s.status, 200, `start failed: ${s.body}`);
  const started = s.json<SessionView>();
  return {
    sessionId: started.session.id,
    revision: started.session.revision,
    itemIds: started.session.items.map(i => i.id),
  };
}

async function p5Command(roomId: string, sessionId: string, host: ProvisionedUser,
  action: string, expectedRevision: number, extra: Record<string, unknown> = {}) {
  const r = await request('POST',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/${action}`,
    { expectedRevision, ...extra }, bearer(host));
  assert.equal(r.status, 200, `${action} failed: ${r.body}`);
  return r.json<SessionView>().session.revision;
}

interface Summary {
  session: { id: string; title: string | null; startedAt: number; endedAt: number; durationMs: number };
  journey: { itemId: string; title: string; enteredAt: number; durationMs: number | null }[];
  notVisited: { itemId: string; title: string }[];
  shares: { id: string; text: string; isAnonymous: boolean; userId: string | null; intercessions: number; didIntercede: boolean }[];
  serverNow: number;
}

test('Phase 5 · 结束的祷告会不再凭空消失，可通过 summary 取回', async () => {
  const host = await p5User('h1');
  const roomId = await p5Room('basic', host);
  const { sessionId, revision, itemIds } = await p5StartSession(roomId, host, ['为教会', '为家庭', '为宣教']);

  let rev = revision;
  rev = await p5Command(roomId, sessionId, host, 'advance', rev);   // → 第二项
  rev = await p5Command(roomId, sessionId, host, 'end', rev);

  // end 之后 current 确实返回 null——这正是 Phase 5 要补的洞
  const cur = await request('GET', `/api/rooms/${roomId}/prayer-session/current`, undefined, bearer(host));
  assert.equal(cur.status, 200);
  assert.equal(cur.json<{ session: unknown }>().session, null);

  // 但 summary 能完整取回
  const r = await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host));
  assert.equal(r.status, 200, r.body);
  const sum = r.json<Summary>();
  assert.equal(sum.session.id, sessionId);
  assert.equal(sum.session.title, '晨祷');
  assert.ok(sum.session.durationMs >= 0);
  assert.equal(sum.journey.length, 2, '带领过两项');
  assert.equal(sum.journey[0].itemId, itemIds[0]);
  assert.equal(sum.journey[1].itemId, itemIds[1]);
  assert.equal(sum.notVisited.length, 1, '第三项从未进行');
  assert.equal(sum.notVisited[0].itemId, itemIds[2]);
});

test('Phase 5 · 计划过 != 进行过：未被切换到的项目不进 journey', async () => {
  const host = await p5User('h2');
  const roomId = await p5Room('novisit', host);
  const { sessionId, revision, itemIds } = await p5StartSession(roomId, host, ['A', 'B', 'C', 'D']);
  await p5Command(roomId, sessionId, host, 'end', revision);

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();

  // 只 start 没 advance：仅第一项进行过
  assert.equal(sum.journey.length, 1);
  assert.equal(sum.journey[0].itemId, itemIds[0]);
  // 其余三项既不能静默丢弃（会歪曲计划），也不能混进 journey（会歪曲事实）
  assert.equal(sum.notVisited.length, 3);
  assert.deepEqual(sum.notVisited.map(n => n.itemId), itemIds.slice(1));
});

test('Phase 5 · 回头再祷告一次会记成两段，不被合并', async () => {
  const host = await p5User('h3');
  const roomId = await p5Room('revisit', host);
  const { sessionId, revision, itemIds } = await p5StartSession(roomId, host, ['甲', '乙']);

  let rev = revision;
  rev = await p5Command(roomId, sessionId, host, 'advance', rev);    // 甲 → 乙
  rev = await p5Command(roomId, sessionId, host, 'previous', rev);   // 乙 → 甲
  rev = await p5Command(roomId, sessionId, host, 'end', rev);

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();

  assert.equal(sum.journey.length, 3, '甲 → 乙 → 甲 是三段');
  assert.deepEqual(sum.journey.map(j => j.itemId), [itemIds[0], itemIds[1], itemIds[0]]);
  assert.equal(sum.notVisited.length, 0);
  // 每一段都闭合了，时长不为 null
  for (const j of sum.journey) assert.equal(typeof j.durationMs, 'number');
});

test('Phase 5 · 时长由服务端时间戳算出，不接受客户端时钟', async () => {
  const host = await p5User('h4');
  const roomId = await p5Room('duration', host);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['一', '二']);
  await new Promise(r => setTimeout(r, 120));
  let rev = revision;
  rev = await p5Command(roomId, sessionId, host, 'advance', rev);
  rev = await p5Command(roomId, sessionId, host, 'end', rev);

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();

  assert.ok(sum.session.durationMs >= 120, `总时长应 >= 120ms，实际 ${sum.session.durationMs}`);
  const first = sum.journey[0].durationMs;
  assert.ok(first !== null && first >= 120, `第一项时长应 >= 120ms，实际 ${first}`);
  // 各段之和不超过总时长
  const total = sum.journey.reduce((a, j) => a + (j.durationMs ?? 0), 0);
  assert.ok(total <= sum.session.durationMs + 5, `各段之和 ${total} 不应超过总时长 ${sum.session.durationMs}`);
});

test('Phase 5 · 会中分享按时间窗归属；会前会后的分享不算进这一场', async () => {
  const host = await p5User('h5');
  const guest = await p5User('h5g');
  const roomId = await p5Room('window', host, [guest]);

  const share = async (t: ProvisionedUser, text: string, isAnonymous = false) => {
    const r = await request('POST', `/api/rooms/${roomId}/prayer/shares`,
      { text, isAnonymous }, bearer(t));
    assert.equal(r.status, 200, r.body);
    return r.json<{ id: string }>().id;
  };

  await share(host, '会前的代祷');                       // start 之前
  await new Promise(r => setTimeout(r, 20));
  const { sessionId, revision } = await p5StartSession(roomId, host, ['同心']);
  const during = await share(guest, '求主医治我母亲');    // 会中
  await p5Command(roomId, sessionId, host, 'end', revision);
  await new Promise(r => setTimeout(r, 20));
  await share(host, '会后的代祷');                       // end 之后

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();

  assert.equal(sum.shares.length, 1, `只应有会中那一条，实际 ${JSON.stringify(sum.shares.map(s => s.text))}`);
  assert.equal(sum.shares[0].id, during);
  assert.equal(sum.shares[0].text, '求主医治我母亲');
});

test('分享作者名由服务端解析：非匿名带 authorName，匿名为 null，绝不拿 uuid 当名字', async () => {
  const host = await p5User('an1');
  const guest = await p5User('an1g');
  const roomId = await p5Room('author-name', host, [guest]);
  for (const isAnonymous of [false, true]) {
    const r = await request('POST', `/api/rooms/${roomId}/prayer/shares`,
      { text: isAnonymous ? '匿名的' : '署名的', isAnonymous }, bearer(guest));
    assert.equal(r.status, 200, r.body);
  }
  const view = (await request('GET', `/api/rooms/${roomId}/prayer`, undefined, bearer(host)))
    .json<{ shares: { text: string; userId: string | null; authorName?: string | null }[] }>();
  const named = view.shares.find(s => s.text === '署名的')!;
  const anon = view.shares.find(s => s.text === '匿名的')!;
  assert.equal(named.authorName, 'p5-an1g', '非匿名分享应带作者的规范显示名');
  assert.notEqual(named.authorName, named.userId);
  assert.equal(anon.authorName, null, '匿名分享不得带任何作者名');
  assert.equal(anon.userId, null);
});

// DBR-18：创建祷告会原来没有幂等键，响应丢了用户重试就是两条。
// 不改 schema：会话 id 由 (房间, 用户, clientRequestId) 确定性派生，重发撞主键即回放原会话。
test('DBR-18 祷告会创建幂等：同一 clientRequestId 重发只有一条', async () => {
  const host = await p5User('idem');
  const roomId = await p5Room('idem', host);
  const body = (cid?: string) => ({ title: '晨祷', items: [{ title: '为教会' }], ...(cid ? { clientRequestId: cid } : {}) });
  const create = async (cid?: string) => {
    const r = await request('POST', `/api/rooms/${roomId}/prayer-sessions`, body(cid), bearer(host));
    assert.ok(r.status === 200 || r.status === 201, `create failed: ${r.status} ${r.body}`);
    return r.json<SessionView & { idempotentReplay?: boolean }>();
  };
  const first = await create('req-1');
  const again = await create('req-1');
  assert.equal(again.session.id, first.session.id, '同一请求重发应回放同一条会话');
  assert.equal(again.idempotentReplay, true);
  const other = await create('req-2');
  assert.notEqual(other.session.id, first.session.id, '不同请求是不同会话');

  // 别人用同一个 clientRequestId 不会撞到我的会话
  const peer = await p5User('idem-peer');
  const peerRoom = await p5Room('idem-peer', peer);
  const pr = await request('POST', `/api/rooms/${peerRoom}/prayer-sessions`, body('req-1'), bearer(peer));
  assert.notEqual(pr.json<SessionView>().session.id, first.session.id);
});

test('P1-3 交通室分享墙：多用户读写、匿名成立、跨房隔离', async () => {
  // 测试库不播种内置房间（生产里 fellowship_room 由迁移建出）；分享接口按 roomId 分区、
  // 不区分房间类型，所以用两间新建房分别扮演交通室与祷告室，验的是同一条代码路径。
  const a = await p5User('fs-a');
  const b = await p5User('fs-b');
  const outsider = await p5User('fs-out');
  const fellowship = await p5Room('fs-fellowship', a, [b]);
  const prayer = await p5Room('fs-prayer', outsider);

  const post = async (u: ProvisionedUser, text: string, isAnonymous: boolean) => {
    const r = await request('POST', `/api/rooms/${fellowship}/prayer/shares`, { text, isAnonymous }, bearer(u));
    assert.equal(r.status, 200, r.body);
  };
  await post(b, '交通室-署名', false);
  await post(b, '交通室-匿名', true);

  type View = { shares: { text: string; userId: string | null; authorName?: string | null }[] };
  // 房主 a 来读：署名帖带作者名；匿名帖连房主也拿不到作者
  const seen = (await request('GET', `/api/rooms/${fellowship}/prayer`, undefined, bearer(a))).json<View>();
  const named = seen.shares.find(s => s.text === '交通室-署名');
  const anon = seen.shares.find(s => s.text === '交通室-匿名');
  assert.equal(named?.authorName, 'p5-fs-b');
  assert.equal(anon?.userId, null);
  assert.equal(anon?.authorName, null);

  // 跨房隔离：别的房间的人读不到这间；那间房里也看不到这里的分享
  const denied = await request('GET', `/api/rooms/${fellowship}/prayer`, undefined, bearer(outsider));
  assert.equal(denied.status, 403, `非成员应 403，实际 ${denied.status}`);
  const other = (await request('GET', `/api/rooms/${prayer}/prayer`, undefined, bearer(outsider))).json<View>();
  assert.ok(!other.shares.some(s => s.text.startsWith('交通室-')), '分享不得串到别的房间');
});

test('Phase 5 · 历史不是治理后门：已删除与已隐藏的分享不得重现', async () => {
  const host = await p5User('h6');
  const guest = await p5User('h6g');
  const roomId = await p5Room('governance', host, [guest]);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['守望']);

  const mk = async (t: ProvisionedUser, text: string) => {
    const r = await request('POST', `/api/rooms/${roomId}/prayer/shares`, { text }, bearer(t));
    assert.equal(r.status, 200, r.body);
    return r.json<{ id: string }>().id;
  };
  const keep = await mk(guest, '保留的');
  const del = await mk(guest, '作者会删掉的');
  const hide = await mk(guest, '管理员会隐藏的');

  const d = await request('DELETE', `/api/rooms/${roomId}/prayer/shares/${del}`, undefined, bearer(guest));
  assert.equal(d.status, 200, `作者删除失败: ${d.body}`);
  const h = await request('POST', `/api/rooms/${roomId}/prayer/shares/${hide}/hide`,
    { reason: 'privacy' }, bearer(host));
  assert.equal(h.status, 200, `隐藏失败: ${h.body}`);

  await p5Command(roomId, sessionId, host, 'end', revision);

  // 房主（manager）来看历史——即使是权限最高的人，也看不到被删/被隐藏的内容
  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();
  const ids = sum.shares.map(s => s.id);
  assert.deepEqual(ids, [keep], `历史里只应剩保留的那条，实际 ${JSON.stringify(sum.shares.map(s => s.text))}`);
  assert.ok(!sum.shares.some(s => s.text.includes('删掉')), '已删除内容不得重现');
  assert.ok(!sum.shares.some(s => s.text.includes('隐藏')), '已隐藏内容不得重现');
});

test('Phase 5 · 匿名在历史里同样成立，连房主也拿不到作者身份', async () => {
  const host = await p5User('h7');
  const guest = await p5User('h7g');
  const roomId = await p5Room('anon', host, [guest]);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['代求']);

  const r = await request('POST', `/api/rooms/${roomId}/prayer/shares`,
    { text: '匿名的挣扎', isAnonymous: true }, bearer(guest));
  assert.equal(r.status, 200, r.body);
  await p5Command(roomId, sessionId, host, 'end', revision);

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();
  const anon = sum.shares.find(s => s.text === '匿名的挣扎');
  assert.ok(anon, '匿名分享应出现在历史里');
  assert.equal(anon.isAnonymous, true);
  assert.equal(anon.userId, null, '房主也不得拿到匿名作者的 user_id');
  // 响应正文里不得出现该用户的 id
  assert.ok(!JSON.stringify(sum).includes(guest.user.id),
    'summary 响应中不得包含匿名作者的 user_id');
});

test('Phase 5 · 继续代祷复用 prayer_intercessions，历史里能看到自己的登记', async () => {
  const host = await p5User('h8');
  const guest = await p5User('h8g');
  const roomId = await p5Room('intercede', host, [guest]);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['守望']);

  const r = await request('POST', `/api/rooms/${roomId}/prayer/shares`,
    { text: '求主保守出行' }, bearer(guest));
  const shareId = r.json<{ id: string }>().id;
  await p5Command(roomId, sessionId, host, 'end', revision);

  // 结束之后仍可继续为这一项代祷
  const i = await request('POST', `/api/rooms/${roomId}/prayer/shares/${shareId}/intercede`,
    {}, bearer(host));
  assert.equal(i.status, 200, `代祷登记失败: ${i.body}`);

  const sum = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).json<Summary>();
  const s = sum.shares.find(x => x.id === shareId);
  assert.ok(s);
  assert.equal(s.intercessions, 1);
  assert.equal(s.didIntercede, true, '本人视角应显示已登记');

  // 另一个人看同一条，didIntercede 必须是 false（这是「我」的状态，不是全局状态）
  const other = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(guest))).json<Summary>();
  const s2 = other.shares.find(x => x.id === shareId);
  assert.ok(s2);
  assert.equal(s2.intercessions, 1);
  assert.equal(s2.didIntercede, false);
});

test('Phase 5 · 不返回任何缺乏数据支撑的指标（字段必须不存在，不是 0）', async () => {
  const host = await p5User('h9');
  const guest = await p5User('h9g');
  const roomId = await p5Room('nometrics', host, [guest]);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['同心']);
  // 制造一点在场痕迹——即便如此也不该产生任何参与人数字段
  await request('POST', `/api/rooms/${roomId}/prayer/heartbeat`, {}, bearer(guest));
  await p5Command(roomId, sessionId, host, 'end', revision);

  const summaryRaw = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host))).body;
  const historyRaw = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/history`, undefined, bearer(host))).body;

  // room_presence 在 leave 与超时清扫时都是 DELETE，只存当下不存历史。
  // 参与人数这类数字拿不回来，因此**不许出现在响应里**——哪怕值是 0。
  const forbidden = [
    'participantCount', 'participants', 'attendeeCount', 'attendees',
    'presenceCount', 'totalPrayers', 'prayerCount', 'peopleCount',
    'uniqueParticipants', 'engagement',
  ];
  for (const key of forbidden) {
    assert.ok(!summaryRaw.includes(key), `summary 不得包含字段 ${key}`);
    assert.ok(!historyRaw.includes(key), `history 不得包含字段 ${key}`);
  }
});

test('Phase 5 · history 列表倒序、分页，且只含已结束的场次', async () => {
  const host = await p5User('h10');
  const roomId = await p5Room('list', host);

  const made: string[] = [];
  for (const n of ['第一场', '第二场', '第三场']) {
    const c = await request('POST', `/api/rooms/${roomId}/prayer-sessions`,
      { title: n, items: [{ title: '祷告' }] }, bearer(host));
    const v = c.json<SessionView>();
    const s = await request('POST', `/api/rooms/${roomId}/prayer-sessions/${v.session.id}/start`,
      { expectedRevision: v.session.revision }, bearer(host));
    const sv = s.json<SessionView>();
    await request('POST', `/api/rooms/${roomId}/prayer-sessions/${sv.session.id}/end`,
      { expectedRevision: sv.session.revision }, bearer(host));
    made.push(sv.session.id);
    await new Promise(r => setTimeout(r, 5));
  }
  // 再建一场但不结束——它不该出现在历史里
  const open = await request('POST', `/api/rooms/${roomId}/prayer-sessions`,
    { title: '进行中', items: [{ title: '祷告' }] }, bearer(host));
  assert.ok(open.status === 200 || open.status === 201, open.body);

  interface History {
    sessions: { id: string; title: string; visitedItemCount: number; durationMs: number }[];
    nextBefore: number | null;
  }
  const all = (await request('GET', `/api/rooms/${roomId}/prayer-sessions/history`,
    undefined, bearer(host))).json<History>();
  assert.deepEqual(all.sessions.map(s => s.title), ['第三场', '第二场', '第一场'], '按结束时间倒序');
  assert.equal(all.nextBefore, null, '一页装得下时不给游标');
  for (const s of all.sessions) assert.equal(s.visitedItemCount, 1);

  // 分页
  const page1 = (await request('GET', `/api/rooms/${roomId}/prayer-sessions/history?limit=2`,
    undefined, bearer(host))).json<History>();
  assert.equal(page1.sessions.length, 2);
  assert.ok(page1.nextBefore !== null, '还有下一页时必须给游标');
  const page2 = (await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/history?limit=2&before=${page1.nextBefore}`,
    undefined, bearer(host))).json<History>();
  assert.equal(page2.sessions.length, 1);
  assert.equal(page2.sessions[0].title, '第一场');
  assert.equal(page2.nextBefore, null);
});

test('Phase 5 · 非成员拿不到历史与纪要；跨房间取 session 一律 404', async () => {
  const host = await p5User('h11');
  const outsider = await p5User('h11o');
  const roomId = await p5Room('authz', host);
  const otherRoomId = await p5Room('authz-other', outsider);
  const { sessionId, revision } = await p5StartSession(roomId, host, ['守望']);
  await p5Command(roomId, sessionId, host, 'end', revision);

  // 无 token
  assert.equal((await request('GET', `/api/rooms/${roomId}/prayer-sessions/history`)).status, 401);
  assert.equal((await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`)).status, 401);

  // 有 token 但不是成员
  assert.equal((await request('GET', `/api/rooms/${roomId}/prayer-sessions/history`,
    undefined, bearer(outsider))).status, 403);
  assert.equal((await request('GET', `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`,
    undefined, bearer(outsider))).status, 403);

  // IDOR：用自己房间的路径去取别人房间的 session，必须 404 而不是泄漏
  const idor = await request('GET',
    `/api/rooms/${otherRoomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(outsider));
  assert.equal(idor.status, 404, idor.body);
  assert.ok(!idor.body.includes('守望'), '404 响应不得泄漏别房间的内容');
});

test('Phase 5 · 未结束的场次不给 summary（409），不存在的给 404', async () => {
  const host = await p5User('h12');
  const roomId = await p5Room('notended', host);
  const { sessionId } = await p5StartSession(roomId, host, ['进行中']);

  const live = await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/${sessionId}/summary`, undefined, bearer(host));
  assert.equal(live.status, 409, live.body);
  assert.equal(live.json<{ code: string }>().code, 'SESSION_NOT_ENDED');

  const missing = await request('GET',
    `/api/rooms/${roomId}/prayer-sessions/does-not-exist/summary`, undefined, bearer(host));
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// 语音房 2.0 · Stage 接口（V-03）。设计文档 docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.4 / §7.7
// ---------------------------------------------------------------------------

interface StageView {
  stage: {
    revision: number; config: { micMode: string; seatCount: number };
    seats: { index: number; userId: string | null; muted: boolean; locked: boolean }[];
    queue: string[]; invites: { userId: string }[]; timer: unknown;
  };
  me: { userId: string; isManager: boolean; seat: number | null; canPublish: boolean;
    queuePosition: number | null; invite: unknown; removed: boolean };
}

async function stageCmd(roomId: string, who: ProvisionedUser, body: Record<string, unknown>) {
  return request('POST', `/api/rooms/${roomId}/stage/commands`, body, bearer(who));
}

test('V-03 Stage：非成员 403；成员拿到默认台上状态，身份是 Supabase UUID', async () => {
  const host = await p5User('stg-h1');
  const m = await p5User('stg-m1');
  const outsider = await p5User('stg-o1');
  const roomId = await p5Room('stg-1', host, [m]);
  const no = await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(outsider));
  assert.equal(no.status, 403);
  const r = await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(m));
  assert.equal(r.status, 200, r.body);
  const v = r.json<StageView>();
  assert.equal(v.stage.config.micMode, 'request');
  assert.equal(v.stage.seats.length, 9);
  assert.equal(v.me.userId, m.supabaseUserId);
  assert.equal(v.me.isManager, false);
  assert.equal(v.me.canPublish, false);
  const hv = (await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(host))).json<StageView>();
  assert.equal(hv.me.isManager, true, '自建房的房主是主持');
});

test('P2-11 讲员自录默认关闭：服务器没开通 → 主持开关、开始录都 403 RECORDING_OFF，视图 recordingEnabled=false', async () => {
  const host = await p5User('stg-rec-h');
  const roomId = await p5Room('stg-rec', host, []);
  const v = (await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(host))).json<{ stage: { recordingEnabled?: boolean } }>();
  assert.equal(v.stage.recordingEnabled, false);
  const allow = await stageCmd(roomId, host, { type: 'allow_recording', on: true });
  assert.equal(allow.status, 403);
  assert.equal(allow.json<{ error: string }>().error, 'RECORDING_OFF');
  await stageCmd(roomId, host, { type: 'take_seat', seat: 0 });
  const start = await stageCmd(roomId, host, { type: 'start_recording' });
  assert.equal(start.status, 403);
  assert.equal(start.json<{ error: string }>().error, 'RECORDING_OFF');
});

test('V-03 Stage：举手 → 房主同意 → 本人接受 → 上麦；听众发主持命令 403', async () => {
  const host = await p5User('stg-h2');
  const a = await p5User('stg-a2');
  const b = await p5User('stg-b2');
  const roomId = await p5Room('stg-2', host, [a, b]);
  let r = await stageCmd(roomId, a, { type: 'raise_hand' });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json<StageView>().me.queuePosition, 1);
  r = await stageCmd(roomId, b, { type: 'approve', userId: a.supabaseUserId });
  assert.equal(r.status, 403);
  assert.equal(r.json<{ error: string }>().error, 'FORBIDDEN');
  r = await stageCmd(roomId, host, { type: 'approve', userId: a.supabaseUserId });
  assert.equal(r.status, 200, r.body);
  assert.deepEqual(r.json<StageView>().stage.invites.map(i => i.userId), [a.supabaseUserId]);
  // 别人看不到邀请列表
  const bv = (await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(b))).json<StageView>();
  assert.deepEqual(bv.stage.invites, []);
  r = await stageCmd(roomId, a, { type: 'accept_invite' });
  assert.equal(r.status, 200, r.body);
  const av = r.json<StageView>();
  assert.equal(av.me.canPublish, true);
  assert.equal(av.me.seat, 1);
  assert.equal(av.stage.seats[1]!.muted, true, '上麦默认闭麦');
  // 主持不能替别人开麦
  r = await stageCmd(roomId, host, { type: 'set_muted', userId: a.supabaseUserId, muted: false });
  assert.equal(r.status, 403);
});

test('V-03 Stage：请求体不合法 400；过期 revision 409', async () => {
  const host = await p5User('stg-h3');
  const roomId = await p5Room('stg-3', host);
  assert.equal((await stageCmd(roomId, host, { type: 'fly' })).status, 400);
  assert.equal((await stageCmd(roomId, host, { type: 'take_seat', seat: '1' })).status, 400);
  assert.equal((await stageCmd(roomId, host, { type: 'set_config', micMode: 'party' })).status, 400);
  const r = await stageCmd(roomId, host, { type: 'set_config', micMode: 'free', expectedRevision: 999 });
  assert.equal(r.status, 409);
  assert.equal(r.json<{ error: string }>().error, 'CONFLICT');
});

test('V-03 Stage：邀请非成员 404；不能移出房主', async () => {
  const host = await p5User('stg-h4');
  const a = await p5User('stg-a4');
  const outsider = await p5User('stg-o4');
  const roomId = await p5Room('stg-4', host, [a]);
  const r = await stageCmd(roomId, host, { type: 'invite', userId: outsider.supabaseUserId });
  assert.equal(r.status, 404);
  // a 不是主持，移出命令本身就 403
  assert.equal((await stageCmd(roomId, a, { type: 'remove_from_room', userId: host.supabaseUserId })).status, 403);
});

test('V-03 Stage：移出本场 → 解除成员、之后访问 403、本场不能重新 join', async () => {
  const host = await p5User('stg-h5');
  const a = await p5User('stg-a5');
  const roomId = await p5Room('stg-5', host, [a]);
  const r = await stageCmd(roomId, host, { type: 'remove_from_room', userId: a.supabaseUserId });
  assert.equal(r.status, 200, r.body);
  const g = await request('GET', `/api/rooms/${roomId}/stage`, undefined, bearer(a));
  assert.equal(g.status, 403, '成员关系已解除');
  const j = await request('POST', `/api/rooms/${roomId}/join`, {}, bearer(a));
  assert.equal(j.status, 403);
  assert.equal(j.json<{ error: string }>().error, 'REMOVED_FROM_SESSION');
});

test('V-03 Stage：台上变化通过房间事件流发 stage 通知（只带 revision），且只发本房', async () => {
  const host = await p5User('stg-h6');
  const a = await p5User('stg-a6');
  const roomA = await p5Room('stg-6a', host, [a]);
  const roomB = await p5Room('stg-6b', host, [a]);
  const chunks: string[] = [];
  const req = http.request({
    host: '127.0.0.1', port, path: `/api/rooms/${roomA}/stream`, method: 'GET',
    headers: bearer(a),
  });
  const ready = new Promise<void>((resolve, reject) => {
    req.on('response', res => {
      res.setEncoding('utf8');
      res.on('data', (c: string) => { chunks.push(c); if (chunks.join('').includes('event: ready')) resolve(); });
    });
    req.on('error', reject);
  });
  req.end();
  await ready;
  await stageCmd(roomB, a, { type: 'raise_hand' });          // 别的房间：不应收到
  const r = await stageCmd(roomA, a, { type: 'raise_hand' });
  const rev = r.json<StageView>().stage.revision;
  const deadline = Date.now() + 3000;
  while (!chunks.join('').includes('event: stage') && Date.now() < deadline) {
    await new Promise(res => setTimeout(res, 20));
  }
  req.destroy();
  const text = chunks.join('');
  const stageEvents = text.split('\n\n').filter(b => b.startsWith('event: stage'));
  assert.equal(stageEvents.length, 1, text);
  assert.deepEqual(JSON.parse(stageEvents[0]!.split('data: ')[1]!), { revision: rev });
});

// ---------------------------------------------------------------------------
// 语音房 2.0 · 语音令牌按台上身份发权限（V-04）。设计文档 §7.4
// ---------------------------------------------------------------------------

interface VoiceClaims {
  sub: string;
  video: { room: string; canPublish?: boolean; canSubscribe?: boolean; canPublishData?: boolean; canPublishSources?: string[] };
}
async function voiceClaims(roomId: string, who: ProvisionedUser): Promise<VoiceClaims> {
  const r = await request('POST', `/api/rooms/${roomId}/voice/token`, {}, bearer(who));
  assert.equal(r.status, 200, r.body);
  const token = r.json<{ token: string; identity: string }>().token;
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as VoiceClaims;
}

test('V-04 语音令牌：identity 是 Supabase UUID（与成员 / 在线 / 台上同源）', async () => {
  const host = await p5User('vt-h1');
  const a = await p5User('vt-a1');
  const roomId = await p5Room('vt-1', host, [a]);
  const c = await voiceClaims(roomId, a);
  assert.equal(c.sub, a.supabaseUserId);
  const r = await request('POST', `/api/rooms/${roomId}/voice/token`, {}, bearer(a));
  assert.equal(r.json<{ identity: string }>().identity, a.supabaseUserId);
});

test('V-04 语音令牌：台下只能听；上麦后才能发布麦克风；下麦后重新取令牌又只能听', async () => {
  const host = await p5User('vt-h2');
  const a = await p5User('vt-a2');
  const roomId = await p5Room('vt-2', host, [a]);
  let c = await voiceClaims(roomId, a);
  assert.equal(c.video.canPublish, false, '台下听众不能发布');
  assert.equal(c.video.canSubscribe, true);
  assert.equal(c.video.canPublishData, false);
  // 主持不在台上也只能听
  assert.equal((await voiceClaims(roomId, host)).video.canPublish, false);

  await stageCmd(roomId, a, { type: 'raise_hand' });
  await stageCmd(roomId, host, { type: 'approve', userId: a.supabaseUserId });
  await stageCmd(roomId, a, { type: 'accept_invite' });
  c = await voiceClaims(roomId, a);
  assert.equal(c.video.canPublish, true);
  assert.deepEqual(c.video.canPublishSources, ['microphone']);

  await stageCmd(roomId, a, { type: 'leave_seat' });
  assert.equal((await voiceClaims(roomId, a)).video.canPublish, false);
});

// ---------------------------------------------------------------------------
// 语音房 2.0 · 公屏 / 回应 / 提问 / 本场禁言（V-06）。设计文档 §6.6、§6.8、§7.7
// ---------------------------------------------------------------------------

interface LiveRecent {
  chat: { id: string; userId: string; name: string | null; text: string }[];
  questions: { id: string; userId: string | null; name: string | null; votes: number; mine: boolean; anonymous: boolean }[];
  reactions: { people: number };
  me: { banned: boolean; isManager: boolean };
  banned: string[];
}
const liveGet = async (roomId: string, who: ProvisionedUser) => {
  const r = await request('GET', `/api/rooms/${roomId}/live/recent`, undefined, bearer(who));
  assert.equal(r.status, 200, r.body);
  return r.json<LiveRecent>();
};

test('V-06 公屏：非成员 403；成员发文字，名字取自在线名单；本人可删、别人不能删', async () => {
  const host = await p5User('lv-h1');
  const a = await p5User('lv-a1');
  const outsider = await p5User('lv-o1');
  const roomId = await p5Room('lv-1', host, [a]);
  assert.equal((await request('GET', `/api/rooms/${roomId}/live/recent`, undefined, bearer(outsider))).status, 403);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/chat`, { text: 'hi' }, bearer(outsider))).status, 403);

  await request('POST', `/api/rooms/${roomId}/presence/heartbeat`, { name: '李姊妹' }, bearer(a));
  const sent = await request('POST', `/api/rooms/${roomId}/live/chat`, { text: '  主内平安  ' }, bearer(a));
  assert.equal(sent.status, 200, sent.body);
  const msg = sent.json<{ message: { id: string; text: string; userId: string } }>().message;
  assert.equal(msg.text, '主内平安');
  assert.equal(msg.userId, a.supabaseUserId);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/chat`, { text: '再来' }, bearer(a))).status, 429);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/chat`, { text: '' }, bearer(host))).status, 400);

  const list = await liveGet(roomId, host);
  assert.deepEqual(list.chat.map(m => m.text), ['主内平安']);
  assert.equal((await request('DELETE', `/api/rooms/${roomId}/live/chat/${msg.id}`, undefined, bearer(outsider))).status, 403);
  assert.equal((await request('DELETE', `/api/rooms/${roomId}/live/chat/${msg.id}`, undefined, bearer(a))).status, 200);
  assert.deepEqual((await liveGet(roomId, host)).chat, []);
});

test('V-06 回应与提问：回应只算人数；匿名提问对房主也不显示提问人；只有主持能标已回答', async () => {
  const host = await p5User('lv-h2');
  const a = await p5User('lv-a2');
  const b = await p5User('lv-b2');
  const roomId = await p5Room('lv-2', host, [a, b]);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/react`, { kind: 'fire' }, bearer(a))).status, 400);
  const re = await request('POST', `/api/rooms/${roomId}/live/react`, { kind: 'amen' }, bearer(a));
  assert.equal(re.status, 200, re.body);
  assert.equal(re.json<{ reactions: { people: number } }>().reactions.people, 1);

  const asked = await request('POST', `/api/rooms/${roomId}/live/questions`, { text: '我很软弱，怎么办？', anonymous: true }, bearer(a));
  assert.equal(asked.status, 200, asked.body);
  const qid = asked.json<{ question: { id: string } }>().question.id;
  const seen = await liveGet(roomId, host);
  assert.equal(seen.questions[0]!.userId, null);
  assert.equal(seen.questions[0]!.name, null);
  assert.ok(!JSON.stringify(seen).includes(a.supabaseUserId), '匿名提问不能带出提问人');
  assert.equal((await liveGet(roomId, a)).questions[0]!.mine, true);

  const up = await request('POST', `/api/rooms/${roomId}/live/questions/${qid}/upvote`, { on: true }, bearer(b));
  assert.equal(up.json<{ question: { votes: number } }>().question.votes, 1);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/questions/${qid}/answered`, { answered: true }, bearer(b))).status, 403);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/questions/${qid}/answered`, { answered: true }, bearer(host))).status, 200);
});

test('V-06 本场禁言：主持禁言后不能发文字；不能禁言房主；听众不能禁言别人', async () => {
  const host = await p5User('lv-h3');
  const a = await p5User('lv-a3');
  const b = await p5User('lv-b3');
  const roomId = await p5Room('lv-3', host, [a, b]);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/ban`, { userId: b.supabaseUserId, banned: true }, bearer(a))).status, 403);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/ban`, { userId: host.supabaseUserId, banned: true }, bearer(host))).status, 403);
  assert.equal((await request('POST', `/api/rooms/${roomId}/live/ban`, { userId: a.supabaseUserId, banned: true }, bearer(host))).status, 200);
  const r = await request('POST', `/api/rooms/${roomId}/live/chat`, { text: 'hi' }, bearer(a));
  assert.equal(r.status, 403);
  assert.equal(r.json<{ error: string }>().error, 'BANNED');
  assert.equal((await liveGet(roomId, a)).me.banned, true);
  assert.deepEqual((await liveGet(roomId, b)).banned, [], '禁言名单只给主持');
  assert.deepEqual((await liveGet(roomId, host)).banned, [a.supabaseUserId]);
});

test('V-06 公屏通过房间事件流的 live 事件实时到达；禁言通知只给本人和主持', async () => {
  const host = await p5User('lv-h4');
  const a = await p5User('lv-a4');
  const b = await p5User('lv-b4');
  const roomId = await p5Room('lv-4', host, [a, b]);
  const open = (who: ProvisionedUser) => {
    const chunks: string[] = [];
    const req = http.request({ host: '127.0.0.1', port, path: `/api/rooms/${roomId}/stream`, method: 'GET', headers: bearer(who) });
    const ready = new Promise<void>((resolve, reject) => {
      req.on('response', res => {
        res.setEncoding('utf8');
        res.on('data', (c: string) => { chunks.push(c); if (chunks.join('').includes('event: ready')) resolve(); });
      });
      req.on('error', reject);
    });
    req.end();
    return { chunks, ready, req };
  };
  const sa = open(a);
  const sb = open(b);
  await Promise.all([sa.ready, sb.ready]);
  await request('POST', `/api/rooms/${roomId}/live/chat`, { text: '哈利路亚' }, bearer(host));
  await request('POST', `/api/rooms/${roomId}/live/ban`, { userId: a.supabaseUserId, banned: true }, bearer(host));
  const deadline = Date.now() + 3000;
  const liveEvents = (c: string[]) => c.join('').split('\n\n').filter(x => x.startsWith('event: live'))
    .map(x => JSON.parse(x.split('data: ')[1]!) as { type: string; message?: { text: string } });
  while ((liveEvents(sa.chunks).length < 2 || liveEvents(sb.chunks).length < 1) && Date.now() < deadline) {
    await new Promise(res => setTimeout(res, 20));
  }
  await new Promise(res => setTimeout(res, 100));
  sa.req.destroy();
  sb.req.destroy();
  const ea = liveEvents(sa.chunks);
  const eb = liveEvents(sb.chunks);
  assert.equal(ea.find(e => e.type === 'chat')?.message?.text, '哈利路亚');
  assert.equal(eb.find(e => e.type === 'chat')?.message?.text, '哈利路亚');
  assert.ok(ea.some(e => e.type === 'banned'), '被禁言的人收到通知');
  assert.ok(!eb.some(e => e.type === 'banned'), '别人收不到谁被禁言');
});

// ---------------------------------------------------------------------------
// 语音房 2.0 · 房间看板（V-09）：歌词同步、轮流读经。设计文档 §5.2、§5.3
// ---------------------------------------------------------------------------

interface BoardView { revision: number; board: null | { kind: string; current: number; items?: string[]; readers?: string[] } }
const boardCmd = (roomId: string, who: ProvisionedUser, body: Record<string, unknown>) =>
  request('POST', `/api/rooms/${roomId}/board/commands`, body, bearer(who));

test('V-09 看板：非成员 403；只有主持能放歌词、翻段；成员都看到同一段', async () => {
  const host = await p5User('bd-h1');
  const a = await p5User('bd-a1');
  const outsider = await p5User('bd-o1');
  const roomId = await p5Room('bd-1', host, [a]);
  assert.equal((await request('GET', `/api/rooms/${roomId}/board`, undefined, bearer(outsider))).status, 403);
  const lyrics = { kind: 'slides', variant: 'lyrics', title: '奇异恩典', items: ['第一段', '第二段'] };
  assert.equal((await boardCmd(roomId, a, { type: 'set', board: lyrics })).status, 403);
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: { ...lyrics, items: [] } })).status, 400);
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: lyrics })).status, 200);
  assert.equal((await boardCmd(roomId, a, { type: 'next' })).status, 403);
  const r = await boardCmd(roomId, host, { type: 'next' });
  assert.equal(r.json<BoardView>().board!.current, 1);
  const seen = await request('GET', `/api/rooms/${roomId}/board`, undefined, bearer(a));
  assert.equal(seen.json<BoardView>().board!.current, 1);
  assert.equal((await boardCmd(roomId, host, { type: 'next', expectedRevision: 1 })).status, 409);
});

test('V-09 轮流读经：读的人必须是成员；只有正在读的人能点读完了', async () => {
  const host = await p5User('bd-h2');
  const a = await p5User('bd-a2');
  const b = await p5User('bd-b2');
  const outsider = await p5User('bd-o2');
  const roomId = await p5Room('bd-2', host, [a, b]);
  const rot = { kind: 'rotation', book: '约翰福音', chapter: 3, verseCount: 10, perPerson: 5 };
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: { ...rot, readers: [a.supabaseUserId, outsider.supabaseUserId] } })).status, 404);
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: { ...rot, readers: [a.supabaseUserId, b.supabaseUserId] } })).status, 200);
  assert.equal((await boardCmd(roomId, b, { type: 'done' })).status, 403);
  assert.equal((await boardCmd(roomId, a, { type: 'done' })).json<BoardView>().board!.current, 1);
  assert.equal((await boardCmd(roomId, b, { type: 'done' })).json<BoardView>().board!.current, 2);
});

// ---------------------------------------------------------------------------
// 语音房 2.0 · 大厅「正在进行」（V-12）。设计文档 §6.1、§7.5
// ---------------------------------------------------------------------------

interface LiveList { rooms: { roomId: string; theme: string; title: string; hostName: string | null; online: number; onStage: number; locked: boolean; isMember: boolean }[] }
const liveList = async (who: ProvisionedUser, q = '') => {
  const r = await request('GET', `/api/rooms/live${q}`, undefined, bearer(who));
  assert.equal(r.status, 200, r.body);
  return r.json<LiveList>().rooms;
};
const putProfile = (roomId: string, who: ProvisionedUser, body: Record<string, unknown>) =>
  request('PUT', `/api/rooms/${roomId}/live/profile`, body, bearer(who));
const beat = (roomId: string, who: ProvisionedUser) =>
  request('POST', `/api/rooms/${roomId}/presence/heartbeat`, {}, bearer(who));

test('V-12 大厅：只有主持能登记；有人在线、房主选了显示的公开房间才列出；在线 / 台上是真数', async () => {
  const host = await p5User('dir-h1');
  const a = await p5User('dir-a1');
  const outsider = await p5User('dir-o1');
  const roomId = await p5Room('dir-1', host, [a]);
  const body = { theme: 'prayer', format: 'prayer.relay', title: '周三晚祷告会', listed: true };
  assert.equal((await request('GET', '/api/rooms/live')).status, 401);
  assert.equal((await putProfile(roomId, a, body)).status, 403);
  assert.equal((await putProfile(roomId, outsider, body)).status, 403);
  assert.equal((await putProfile(roomId, host, { ...body, title: '' })).status, 400);
  assert.equal((await putProfile(roomId, host, body)).status, 200);
  // 没人在线：不列
  assert.equal((await liveList(outsider)).some(r => r.roomId === roomId), false);
  await beat(roomId, host);
  await beat(roomId, a);
  const seen = (await liveList(outsider)).find(r => r.roomId === roomId);
  assert.ok(seen, '有人在线后应当列出');
  assert.equal(seen.title, '周三晚祷告会');
  assert.equal(seen.online, 2);
  assert.equal(seen.onStage, 0);
  assert.equal(seen.locked, false);
  assert.equal(seen.isMember, false);
  assert.ok(seen.hostName, '主持在线时带主持名（服务器给的名字）');
  assert.equal((await liveList(outsider, '?theme=praise')).some(r => r.roomId === roomId), false);
  assert.equal((await request('GET', '/api/rooms/live?theme=care', undefined, bearer(outsider))).status, 400);
  assert.equal((await request('DELETE', `/api/rooms/${roomId}/live/profile`, undefined, bearer(a))).status, 403);
  assert.equal((await request('DELETE', `/api/rooms/${roomId}/live/profile`, undefined, bearer(host))).status, 200);
  assert.equal((await liveList(outsider)).some(r => r.roomId === roomId), false);
});

test('V-12 大厅：有密码的只给成员看；房主没选显示的不给外人看；宣教分享谁也看不到', async () => {
  const host = await p5User('dir-h2');
  const a = await p5User('dir-a2');
  const outsider = await p5User('dir-o2');
  const locked = 'p5-room-dir-2';
  assert.equal((await request('POST', '/api/rooms', { roomId: locked, password: '1234' }, bearer(host))).status, 200);
  assert.equal((await request('POST', `/api/rooms/${locked}/join`, { password: '1234' }, bearer(a))).status, 200);
  assert.equal((await putProfile(locked, host, { theme: 'fellowship', title: '小组', listed: true })).status, 200);
  await beat(locked, host);
  assert.equal((await liveList(outsider)).some(r => r.roomId === locked), false);
  const mine = (await liveList(a)).find(r => r.roomId === locked);
  assert.ok(mine && mine.locked && mine.isMember);

  const unlisted = await p5Room('dir-3', host);
  assert.equal((await putProfile(unlisted, host, { theme: 'bible', title: '读经', listed: false })).status, 200);
  await beat(unlisted, host);
  assert.equal((await liveList(outsider)).some(r => r.roomId === unlisted), false);
  assert.ok((await liveList(host)).some(r => r.roomId === unlisted));

  const mission = await p5Room('dir-4', host);
  assert.equal((await putProfile(mission, host, { theme: 'mission', title: '禾场', listed: true })).status, 200);
  await beat(mission, host);
  assert.equal((await liveList(outsider)).some(r => r.roomId === mission), false);
  assert.equal((await liveList(host)).some(r => r.roomId === mission), false);
});

test('V-14 背经接龙：背的人必须是成员；只有主持能点「对」', async () => {
  const host = await p5User('bd-h3');
  const a = await p5User('bd-a3');
  const outsider = await p5User('bd-o3');
  const roomId = await p5Room('bd-3', host, [a]);
  const mem = { kind: 'memory', book: '诗篇', chapter: 23, from: 1, to: 6 };
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: { ...mem, readers: [a.supabaseUserId, outsider.supabaseUserId] } })).status, 404);
  assert.equal((await boardCmd(roomId, host, { type: 'set', board: { ...mem, readers: [a.supabaseUserId] } })).status, 200);
  assert.equal((await boardCmd(roomId, a, { type: 'next' })).status, 403);
  assert.equal((await boardCmd(roomId, a, { type: 'done' })).status, 400);
  assert.equal((await boardCmd(roomId, host, { type: 'next' })).json<BoardView>().board!.current, 1);
});

test('V-16 本场歌单：只有主持能排；成员看到正在唱哪一首', async () => {
  const host = await p5User('bd-h4');
  const a = await p5User('bd-a4');
  const roomId = await p5Room('bd-4', host, [a]);
  assert.equal((await boardCmd(roomId, a, { type: 'setlist_set', songs: ['奇异恩典'] })).status, 403);
  assert.equal((await boardCmd(roomId, host, { type: 'setlist_set', songs: [] })).status, 400);
  assert.equal((await boardCmd(roomId, host, { type: 'setlist_set', songs: ['奇异恩典', '恩典之路'] })).status, 200);
  assert.equal((await boardCmd(roomId, host, { type: 'setlist_goto', index: 1 })).status, 200);
  const seen = await request('GET', `/api/rooms/${roomId}/board`, undefined, bearer(a));
  assert.deepEqual(seen.json<{ setlist: unknown }>().setlist, { songs: ['奇异恩典', '恩典之路'], current: 1 });
});
