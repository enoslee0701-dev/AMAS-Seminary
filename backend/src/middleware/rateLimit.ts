import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request } from 'express';

/**
 * **Layer A —— 认证前的 IP 保护**（SEC-3 §10）。
 *
 * 它跑在 requireAuth 之前，因此拿不到 userId，只能按 IP 计数。
 * 教会 / 学校 / 宿舍常共享 NAT，所以这一层**不承担业务级用户限流**——
 * 阈值放宽到只拦机器人、失控循环与未登录攻击。
 *
 * 业务限流由 Layer B（下方 byUser 系列）在认证之后按 userId 执行。
 * 60 → 600：单个真实用户 10 秒轮询 + 20 秒心跳远达不到，
 * 而同一 NAT 出口下几十个用户也不会互相挤爆。
 */
export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  // Tests fire many requests back-to-back against the same /api/* surface
  // (multiple suite tests share one server process). Raise the cap in
  // NODE_ENV=test so the limiter doesn't introduce spurious 429s.
  max: process.env.NODE_ENV === 'test' ? 10_000 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) => req.path === '/api/health',
  message: { error: 'Too many requests, slow down.' },
});

/**
 * Stricter limiter applied to token-issuing endpoints. These mint
 * server-signed JWTs and are the most attractive abuse targets.
 */
export const tokenLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many token requests, slow down.' },
});

/**
 * Strict per-IP limiter for credential endpoints (register / login).
 * Separate instance from `tokenLimiter` so brute-force attempts against
 * /auth/login don't steal budget from legitimate voice-token requests
 * (and vice versa). Tests bump the cap so the suite can register many
 * fake users in quick succession without tripping the limiter.
 */
export const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many auth requests, slow down.' },
});

/**
 * Simple per-IP active-connection tracker for the Gemini WS proxy.
 *
 * `acquire(ip)` returns false if the cap is exceeded (caller should reject
 * the upgrade). `release(ip)` MUST be called when the connection closes.
 */
export const WS_MAX_CONNECTIONS_PER_IP = 5;

const wsConnections = new Map<string, number>();

export function acquireWsSlot(ip: string): boolean {
  const current = wsConnections.get(ip) ?? 0;
  if (current >= WS_MAX_CONNECTIONS_PER_IP) return false;
  wsConnections.set(ip, current + 1);
  return true;
}

export function releaseWsSlot(ip: string): void {
  const current = wsConnections.get(ip) ?? 0;
  if (current <= 1) {
    wsConnections.delete(ip);
  } else {
    wsConnections.set(ip, current - 1);
  }
}

/** Test-only: clear the WS connection table. */
export function _resetWsConnections(): void {
  wsConnections.clear();
}

/**
 * **Layer B —— 认证后的用户级业务限流**（SEC-3 §10）。
 *
 * key = `userId:action`。这是真正约束滥用的一层：
 * 同一 NAT 下 A 刷屏只会限制 A，B 不受影响。
 * 未认证请求回落到 IP（此时 Layer A 才是主要防线）。
 *
 * 刻意保持轻量：复用 express-rate-limit 的 keyGenerator，不引入新框架。
 *
 * ── OPEN_ISSUES #22：IP 回落分支必须做 IPv6 归一化 ────────────────────
 * 这里曾经直接用裸 `req.ip`。IPv6 用户手里通常握着**整段**地址
 * （家宽常见 /64 甚至 /56），裸 IP 当 key 意味着换个地址就换个计数桶 ——
 * 这一层限流形同虚设。`express-rate-limit` 的校验器据此持续报
 * `ERR_ERL_KEY_GEN_IPV6`，那条警告在 CI 日志里一直刷屏。
 *
 * 改用官方 helper `ipKeyGenerator()`（已安装版本 8.5.2 导出）。
 * 实测行为：IPv4 与 IPv4-mapped 原样/还原为 IPv4；IPv6 收敛到 /56。
 * 因此同一段家宽内换地址落在同一个桶，不同 /56 仍各自计数。
 *
 * **只影响未认证的 IP 回落分支** —— 认证用户仍按 canonical userId 计数，
 * 与 IP 无关，换网络也不会换桶。
 */
export const byUser = (suffix: string) => (req: Request): string => {
  const p = (req as { principal?: { kind: string; user?: { id: string } } }).principal;
  const id = p && p.kind === 'user' && p.user
    ? p.user.id
    // req.ip 可能是 undefined（例如 trust proxy 配置下取不到）——
    // 保持原有的 'anon' 回落，不要把 undefined 交给 ipKeyGenerator。
    : (req.ip ? ipKeyGenerator(req.ip) : 'anon');
  return `${id}:${suffix}`;
};

/** 发布 / 删除 / 代祷：每用户 20 次/分钟。正常使用远达不到，刷屏会被挡。 */
export const prayerWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10_000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser('prayer_write'),
  message: { error: 'Too many prayer actions, please slow down.' },
});

/** 心跳：客户端 20 秒一次，每用户 10 次/分钟足够覆盖重连抖动。 */
export const prayerHeartbeatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10_000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser('prayer_heartbeat'),
  message: { error: 'Too many heartbeats.' },
});

/** room.join / room.leave：正常使用极低频，20/分钟足够覆盖重连。 */
export const roomMembershipLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10_000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser('room_membership'),
  message: { error: 'Too many join/leave requests.' },
});

/**
 * 祷告会 manager 命令（Phase 2 §26）：create / start / advance / select /
 * facilitator / end。都是低频操作，阈值不需要高；按用户计数，不依赖 IP。
 */
export const sessionCommandLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10_000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser('session_command'),
  message: { error: 'Too many session commands.', code: 'RATE_LIMITED' },
});

/**
 * AI 助手：每人每天的提问次数（`AI_DAILY_LIMIT`，默认 40）。
 * 计数在内存里，重启清零 —— 够挡住滥用，不是计费依据。
 */
export const aiDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: Number(process.env.AI_DAILY_LIMIT) || 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser('ai'),
  message: { error: 'Daily AI limit reached.', code: 'AI_QUOTA' },
});

/** 发内容、传文件、试密码：每人每 10 分钟的上限。正常使用碰不到，刷屏和撞密码会被挡。 */
const perUser = (action: string, max: number, message: string, failuresOnly = false) => rateLimit({
  windowMs: 10 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10_000 : max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: byUser(action),
  skipSuccessfulRequests: failuresOnly,
  message: { error: message, code: 'RATE_LIMITED' },
});

export const postLimiter = perUser('post', 10, 'Too many posts, please slow down.');
export const commentLimiter = perUser('comment', 30, 'Too many comments, please slow down.');
export const friendRequestLimiter = perUser('friend_request', 20, 'Too many friend requests, please slow down.');
/** 一条动态最多 9 张图，所以比发帖的上限宽。 */
export const uploadLimiter = perUser('upload', 100, 'Too many uploads, please slow down.');
/** 只数输错的，输对了不占次数。 */
export const roomPasswordLimiter = perUser('room_password', 10, 'Too many password attempts, please try again later.', true);
/** 语音房大厅（V-12）：主持上报本场资料。一场里改几次标题够用，刷的会被挡。 */
export const roomProfileLimiter = perUser('room_profile', 30, 'Too many room profile updates, please slow down.');
/** 语音房第 2 期：举报、拉黑、解除。正常一场用不了几次，刷的会被挡。 */
export const roomSafetyLimiter = perUser('room_safety', 30, 'Too many reports, please slow down.');
