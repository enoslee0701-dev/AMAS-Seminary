/**
 * T-011 · realtime 恢复分支的日志脱敏
 *
 * realtime 读写 Postgres 失败时只「记日志 + 降级」（见 roomEvents.ts）。
 * 日志里的错误信息原样来自下层，而下层会把凭据带上来：
 *
 *   · SUPABASE_URL 带 userinfo 时，fetch 的报错会复述整条 URL（含密码）
 *   · 网关 / 代理把请求头回显进错误响应体时，StagingRequestError 的 message
 *     里就是 service-role key（apikey / Authorization: Bearer）
 *
 * 所以恢复分支一律打 `safeErrorMessage(e)`，不直接打 `e.message`。
 * 只抹凭据，不抹排障信息 —— HTTP 状态、表名、约束名照常保留。
 */
import { config } from '../config.js';

/** 与 StagingRequestError 截断响应体的长度一致。 */
const MAX_LEN = 300;
/** 太短的值做全文替换会误伤普通文本；真实密钥远长于此。 */
const MIN_SECRET_LEN = 8;

/** 进程里持有的密钥原值 —— 无论以什么形式出现在文本里都要抹掉。 */
function configuredSecrets(): string[] {
  return [
    config.supabase.serviceKey,
    config.jwt.secret,
    config.appSecret,
    config.gemini.apiKey,
    config.liveKit.apiSecret,
    config.agora.appCertificate,
  ].filter((v): v is string => typeof v === 'string');
}

export function redactSecrets(text: string, secrets: string[] = configuredSecrets()): string {
  let out = text;
  for (const raw of secrets) {
    const s = raw.trim();
    if (s.length >= MIN_SECRET_LEN) out = out.split(s).join('[REDACTED]');
  }
  return out
    // URL userinfo：scheme://user:pass@host → scheme://[REDACTED]@host
    .replace(/(\/\/)[^/\s@]+@/g, '$1[REDACTED]@')
    .replace(/\b(Bearer)\s+[^\s"',;]+/gi, '$1 [REDACTED]')
    .replace(/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, '[REDACTED_JWT]')
    .replace(
      /\b(apikey|api[_-]?key|service[_-]?role[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)(["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi,
      '$1$2[REDACTED]',
    );
}

/** 恢复分支日志专用：取错误信息、压成一行、脱敏、截断。 */
export function safeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const oneLine = raw.replace(/\s*\n\s*/g, ' | ');
  const redacted = redactSecrets(oneLine);
  return redacted.length > MAX_LEN ? `${redacted.slice(0, MAX_LEN)}…` : redacted;
}
