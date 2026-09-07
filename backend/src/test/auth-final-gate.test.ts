/**
 * AUTH Final Local Gate · 两组回归护栏
 *
 *   A. R1-3 Legacy Production Policy
 *      production + AUTH_ACCEPT_LEGACY 缺省 → legacy 关闭
 *      production + 显式 false             → legacy 关闭
 *      development + 显式 true             → legacy 可用
 *      实现已在 config.ts，此前**没有任何测试** —— 有人把三元式改回
 *      envOr(…, 'true') 不会有测试变红。这个文件就是那道护栏。
 *
 *   B. GET /api/auth/me 统一认证边界
 *      该端点此前自己 verifyAccess()，只认 legacy token。现改挂 requireAuth，
 *      必须证明四条出口语义正确，且 token 里的资料不会冒充 canonical 资料。
 *
 * 本地可重复，零外部前提：本地 HTTP 服务提供真实 ES256 JWKS 与 user_roles，
 * SUPABASE_URL 指过去。后端跑的是 100% 生产代码路径，未新增任何生产可开启的开关。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const TSX_CLI = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

/** 生产启动护栏（RB-06）要求的最小配置，否则 server 会拒绝启动。 */
const PROD_BASE = {
  JWT_SECRET: 'p'.repeat(48),
  CORS_ORIGINS: 'https://app.example.org',
};

const UUID_MAPPED = 'aaaaaaaa-1111-4111-8111-111111111111';
const UUID_GHOST = 'bbbbbbbb-2222-4222-8222-222222222222';
const LEGACY_ID = 'canonical-legacy-1';
const REAL_NAME = 'Canonical Student';
const REAL_AVATAR = '/canonical/avatar.png';
const TOKEN_NAME = 'Token Claimed Name';
const TOKEN_AVATAR = 'https://attacker.example/evil.png';

let privateKey: PrivateKey;
let fakeSupabase: http.Server;
let supabaseOrigin = '';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(p));
    });
  });
}

function req(
  baseUrl: string, method: string, pathname: string,
  body?: unknown, headers: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const url = new URL(pathname, baseUrl);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        hostname: url.hostname, port: url.port, path: url.pathname, method,
        headers: {
          ...(payload
            ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      res => {
        let text = '';
        res.on('data', c => { text += c; });
        res.on('end', () => {
          let json: any = null;
          try { json = JSON.parse(text); } catch { /* 非 JSON */ }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      },
    );
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

interface Server { baseUrl: string; dbPath: string; stop: (keepDb?: boolean) => void }

/** 起一台后端。env 覆盖项由各用例给出（NODE_ENV / AUTH_ACCEPT_LEGACY 等）。 */
async function startServer(extraEnv: Record<string, string>, tag: string): Promise<Server> {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dbPath = path.join(BACKEND_ROOT, '.tmp-test', `final-gate-${tag}-${process.pid}-${Date.now()}.sqlite`);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const proc: ChildProcess = spawn(process.execPath, [TSX_CLI, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      GEMINI_API_KEY: 'dummy-gemini-key-for-tests',
      LIVEKIT_URL: 'wss://dummy.livekit.cloud',
      LIVEKIT_API_KEY: 'dummy-livekit-api-key',
      LIVEKIT_API_SECRET: 'dummy-livekit-api-secret-must-be-32-chars-long-xxxx',
      AGORA_APP_ID: 'dummy-agora-app-id',
      AGORA_APP_CERTIFICATE: 'dummy-agora-app-certificate',
      DB_PATH: dbPath,
      SUPABASE_URL: supabaseOrigin,
      SUPABASE_SERVICE_ROLE_KEY: 'final-gate-service-key',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  proc.stderr?.on('data', d => { stderr += d.toString(); });

  const start = Date.now();
  for (;;) {
    if (Date.now() - start > 20_000) {
      proc.kill();
      throw new Error(`server(${tag}) 未就绪。stderr:\n${stderr}`);
    }
    try {
      const r = await req(baseUrl, 'GET', '/api/health');
      if (r.status === 200) break;
    } catch { /* 还没起来 */ }
    await new Promise(r => setTimeout(r, 150));
  }

  return {
    baseUrl,
    dbPath,
    stop: (keepDb = false) => {
      proc.kill();
      if (keepDb) return;      // 下一台实例还要复用这个 fixture 库
      for (const s of ['', '-wal', '-shm']) {
        try { fs.rmSync(dbPath + s, { force: true }); } catch { /* 尽力而为 */ }
      }
    },
  };
}

async function mintSupabaseToken(sub: string, over: Record<string, unknown> = {}): Promise<string> {
  return new SignJWT({
    email: `${sub}@example.test`,
    user_metadata: { name: TOKEN_NAME, avatar_url: TOKEN_AVATAR },
    app_metadata: { role: 'super_admin' },   // token 自称管理员，必须无效
    ...over,
  })
    .setProtectedHeader({ alg: 'ES256' })
    .setIssuedAt()
    .setIssuer(`${supabaseOrigin}/auth/v1`)
    .setAudience('authenticated')
    .setSubject(sub)
    .setExpirationTime('10m')
    .sign(privateKey);
}

/** 播种 canonical 用户 + 映射行。 */
function seedCanonical(dbPath: string): void {
  const d = new Database(dbPath);
  try {
    d.prepare(
      `INSERT OR REPLACE INTO users
         (id, email, name, password_hash, salt, role, degree, avatar, bio, created_at)
       VALUES (?, ?, ?, 'x', 'x', 'student', NULL, ?, NULL, ?)`,
    ).run(LEGACY_ID, 'canonical@example.test', REAL_NAME, REAL_AVATAR, Date.now());
    d.prepare(
      `INSERT OR REPLACE INTO legacy_user_map
         (legacy_user_id, supabase_user_id, normalized_email, mapping_status,
          mapping_reason, migration_batch, created_at)
       VALUES (?, ?, 'canonical@example.test', 'mapped', 'final-gate', 'final-gate', ?)`,
    ).run(LEGACY_ID, UUID_MAPPED, Date.now());
  } finally {
    d.close();
  }
}

/** 注册一个真实用户，拿一张 legacy 自签 access token。 */
async function registerLegacyUser(baseUrl: string, email: string): Promise<string> {
  const r = await req(baseUrl, 'POST', '/api/auth/register', {
    email, password: 'CorrectHorse#42', name: 'Legacy User',
  });
  assert.equal(r.status, 200, `注册应成功，实际 ${r.status} ${r.text}`);
  const token = r.json?.accessToken ?? r.json?.tokens?.accessToken ?? r.json?.access_token;
  assert.ok(typeof token === 'string' && token.length > 0, `注册响应里没有 access token：${r.text}`);
  return token;
}

before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  privateKey = kp.privateKey;
  const jwk = await exportJWK(kp.publicKey);
  jwk.kid = 'final-gate-key';
  jwk.alg = 'ES256';
  jwk.use = 'sig';

  fakeSupabase = http.createServer((r, res) => {
    const u = new URL(r.url ?? '/', 'http://127.0.0.1');
    if (u.pathname === '/auth/v1/.well-known/jwks.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (u.pathname === '/rest/v1/user_roles') {
      // 本套件不测管理员放行，一律返回空角色（fail closed）
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('[]');
      return;
    }
    res.writeHead(404).end('{}');
  });
  const p = await freePort();
  await new Promise<void>(r => fakeSupabase.listen(p, '127.0.0.1', r));
  supabaseOrigin = `http://127.0.0.1:${p}`;
});

after(async () => {
  await new Promise<void>(r => fakeSupabase?.close(() => r()));
});

// ══════════════════ A. R1-3 Legacy Production Policy ══════════════════

test('R1-3 · production + AUTH_ACCEPT_LEGACY 缺省 → legacy 关闭', async () => {
  const s = await startServer({ NODE_ENV: 'production', ...PROD_BASE }, 'prod-omitted');
  try {
    const legacy = await registerLegacyUser(s.baseUrl, 'prod-omitted@example.test');
    const r = await req(s.baseUrl, 'GET', '/api/growth/state', undefined, {
      authorization: `Bearer ${legacy}`,
    });
    assert.equal(
      r.status, 401,
      `生产环境未显式设置 AUTH_ACCEPT_LEGACY 时，legacy token 必须被拒绝。实际 ${r.status} ${r.text}`,
    );
    assert.match(r.text, /Legacy tokens are no longer accepted/,
      '拒绝理由应明确指向 legacy 已停用，而不是"token 无效"');
  } finally {
    s.stop();
  }
});

test('R1-3 · production + AUTH_ACCEPT_LEGACY=false → legacy 关闭', async () => {
  const s = await startServer(
    { NODE_ENV: 'production', AUTH_ACCEPT_LEGACY: 'false', ...PROD_BASE }, 'prod-false',
  );
  try {
    const legacy = await registerLegacyUser(s.baseUrl, 'prod-false@example.test');
    const r = await req(s.baseUrl, 'GET', '/api/growth/state', undefined, {
      authorization: `Bearer ${legacy}`,
    });
    assert.equal(r.status, 401, `显式关闭时必须拒绝。实际 ${r.status} ${r.text}`);
  } finally {
    s.stop();
  }
});

test('R1-3 · development/test + AUTH_ACCEPT_LEGACY=true → legacy 可用', async () => {
  const s = await startServer(
    { NODE_ENV: 'test', AUTH_ACCEPT_LEGACY: 'true', JWT_SECRET: 'dev-jwt-secret-value' },
    'dev-true',
  );
  try {
    const legacy = await registerLegacyUser(s.baseUrl, 'dev-true@example.test');
    const r = await req(s.baseUrl, 'GET', '/api/growth/state', undefined, {
      authorization: `Bearer ${legacy}`,
    });
    assert.equal(r.status, 200, `开发/测试环境显式开启时 legacy 应正常。实际 ${r.status} ${r.text}`);
  } finally {
    s.stop();
  }
});

test('R1-3 · 生产环境下 Supabase 验签失败绝不回退 legacy', async () => {
  const s = await startServer({ NODE_ENV: 'production', ...PROD_BASE }, 'prod-nofallback');
  try {
    // 用另一把私钥签，issuer/aud 都对 —— 只有签名不对
    const other = await generateKeyPair('ES256', { extractable: true });
    const forged = await new SignJWT({ email: 'x@example.test' })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuedAt()
      .setIssuer(`${supabaseOrigin}/auth/v1`)
      .setAudience('authenticated')
      .setSubject(UUID_MAPPED)
      .setExpirationTime('10m')
      .sign(other.privateKey);

    const r = await req(s.baseUrl, 'GET', '/api/growth/state', undefined, {
      authorization: `Bearer ${forged}`,
    });
    assert.equal(r.status, 401, 'Supabase 验签失败必须 401');
    assert.notEqual(r.status, 200, '绝不允许回退到 legacy 验签后放行');
  } finally {
    s.stop();
  }
});

// ══════════════════ B. GET /api/auth/me 统一认证边界 ══════════════════

test('/api/auth/me · Supabase mapped user → 200 且返回 canonical SQLite 资料', async () => {
  const s = await startServer({ NODE_ENV: 'test', JWT_SECRET: 'me-jwt-secret-value' }, 'me-mapped');
  try {
    seedCanonical(s.dbPath);
    const token = await mintSupabaseToken(UUID_MAPPED);
    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });

    assert.equal(r.status, 200, `mapped 用户应放行。实际 ${r.status} ${r.text}`);
    assert.equal(r.json.user.id, LEGACY_ID, 'id 必须是 canonical SQLite users.id');
    assert.notEqual(r.json.user.id, UUID_MAPPED, 'id 不得是 Supabase UUID');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · token 里的 name/avatar/role 不得冒充 canonical 资料', async () => {
  const s = await startServer({ NODE_ENV: 'test', JWT_SECRET: 'me-jwt-secret-value' }, 'me-profile');
  try {
    seedCanonical(s.dbPath);
    const token = await mintSupabaseToken(UUID_MAPPED);
    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });

    assert.equal(r.status, 200);
    assert.equal(r.json.user.name, REAL_NAME, '显示名必须来自 SQLite users.name');
    assert.notEqual(r.json.user.name, TOKEN_NAME, 'token 里的名字不得进入响应');
    assert.equal(r.json.user.avatar, REAL_AVATAR, '头像必须来自 SQLite users.avatar');
    assert.notEqual(r.json.user.avatar, TOKEN_AVATAR, 'token 里的头像不得进入响应');
    assert.notEqual(r.json.user.role, 'super_admin', 'token 自称的 role 不得进入响应');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · Supabase ghost user → 403 IDENTITY_NOT_PROVISIONED', async () => {
  const s = await startServer({ NODE_ENV: 'test', JWT_SECRET: 'me-jwt-secret-value' }, 'me-ghost');
  try {
    seedCanonical(s.dbPath);          // 只映射 UUID_MAPPED，不映射 ghost
    const token = await mintSupabaseToken(UUID_GHOST);
    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });

    assert.equal(r.status, 403, `无映射必须 403，实际 ${r.status} ${r.text}`);
    assert.equal(r.json?.code, 'IDENTITY_NOT_PROVISIONED');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · malformed token → 401', async () => {
  const s = await startServer({ NODE_ENV: 'test', JWT_SECRET: 'me-jwt-secret-value' }, 'me-malformed');
  try {
    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: 'Bearer not.a.valid.token',
    });
    assert.equal(r.status, 401);

    const noHeader = await req(s.baseUrl, 'GET', '/api/auth/me');
    assert.equal(noHeader.status, 401, '缺 token 也必须 401');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · expired Supabase token → 401', async () => {
  const s = await startServer({ NODE_ENV: 'test', JWT_SECRET: 'me-jwt-secret-value' }, 'me-expired');
  try {
    seedCanonical(s.dbPath);
    const now = Math.floor(Date.now() / 1000);
    const expired = await new SignJWT({ email: 'x@example.test' })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuedAt(now - 3600)
      .setIssuer(`${supabaseOrigin}/auth/v1`)
      .setAudience('authenticated')
      .setSubject(UUID_MAPPED)
      .setExpirationTime(now - 60)
      .sign(privateKey);

    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${expired}`,
    });
    assert.equal(r.status, 401, '过期 token 必须 401，且不得因为有映射就放行');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · legacy 允许时正常返回自己的资料', async () => {
  const s = await startServer(
    { NODE_ENV: 'test', AUTH_ACCEPT_LEGACY: 'true', JWT_SECRET: 'me-legacy-secret-value' },
    'me-legacy-on',
  );
  try {
    const token = await registerLegacyUser(s.baseUrl, 'legacy-me@example.test');
    const r = await req(s.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });
    assert.equal(r.status, 200, `legacy 开启时应正常。实际 ${r.status} ${r.text}`);
    assert.equal(r.json.user.email, 'legacy-me@example.test');
  } finally {
    s.stop();
  }
});

test('/api/auth/me · legacy 被禁用时拒绝', async () => {
  // 先在允许 legacy 的实例上拿一张真 token，再用同一个数据库起一台禁用 legacy 的实例
  const warm = await startServer(
    { NODE_ENV: 'test', AUTH_ACCEPT_LEGACY: 'true', JWT_SECRET: 'shared-secret-value-for-legacy-off' },
    'me-legacy-warm',
  );
  let token: string;
  const dbPath = warm.dbPath;
  try {
    token = await registerLegacyUser(warm.baseUrl, 'legacy-off@example.test');
  } finally {
    warm.stop(true);   // 杀进程但保留数据库，供下一台实例复用
  }

  const strict = await startServer(
    {
      NODE_ENV: 'test',
      AUTH_ACCEPT_LEGACY: 'false',
      JWT_SECRET: 'shared-secret-value-for-legacy-off',
      DB_PATH: dbPath,
    },
    'me-legacy-off',
  );
  try {
    const r = await req(strict.baseUrl, 'GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });
    assert.equal(r.status, 401, `legacy 被禁用时必须拒绝。实际 ${r.status} ${r.text}`);
    assert.match(r.text, /Legacy tokens are no longer accepted/);
  } finally {
    strict.stop();
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.rmSync(dbPath + suffix, { force: true }); } catch { /* 尽力而为 */ }
    }
  }
});
