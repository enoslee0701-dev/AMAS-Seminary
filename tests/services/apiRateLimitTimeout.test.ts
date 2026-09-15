import { describe, it, expect } from 'vitest';
import {
  classifyFailure, failureMessage, isRetryable, failureFromResponse, type FailureReason,
} from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';

/**
 * C-002 · 429 / 408 不再归成「服务端不接受这次提交」。
 *
 * 原来 `classifyFailure` 把表外 4xx 一律归 `rejected`，于是：
 *
 * ```
 * 429 Too Many Requests   后端 express-rate-limit 真会回（generalApiLimiter / tokenLimiter / authLimiter …）
 *                         →「服务端不接受这次提交，请检查内容后再提交一次」，且不可重试
 * 408 Request Timeout     →  同上
 * ```
 *
 * 用户照着去「检查内容」，内容根本没问题；而这两种恰恰是**等一会儿重试就好**的。
 *
 * 新合同：
 *   429 → rate-limited：说「请求太频繁」，可重试；限流发生在处理之前，确定没做
 *   408 → timeout：说「等待请求超时」，可重试；服务端没收完请求，确定没做
 *   其它 4xx 仍是 rejected，不受影响
 */

describe('C-002 · 429 / 408 的分类与文案', () => {
  it('★ 429 → rate-limited，可重试，说请求太频繁、不叫人检查内容', async () => {
    expect(classifyFailure(429)).toBe('rate-limited');
    const reason = classifyFailure(429);
    expect(isRetryable(reason)).toBe(true);
    const msg = failureMessage(reason, '发布代祷');
    expect(msg).toContain('发布代祷没有完成');
    expect(msg).toContain('太频繁');
    expect(msg).not.toContain('检查内容');
    expect(msg).not.toContain('连不上');
    expect(didNotHappen(reason)).toBe(true);

    const f = await failureFromResponse(new Response(JSON.stringify({ error: 'Too many requests, slow down.' }), { status: 429 }));
    expect(f).toMatchObject({ ok: false, reason: 'rate-limited', status: 429 });
  });

  it('★ 408 → timeout，可重试，说超时、不叫人检查内容', () => {
    const reason = classifyFailure(408);
    expect(reason).toBe('timeout');
    expect(isRetryable(reason)).toBe(true);
    const msg = failureMessage(reason, '保存');
    expect(msg).toContain('超时');
    expect(msg).not.toContain('检查内容');
    expect(msg).not.toContain('连不上');
    expect(didNotHappen(reason)).toBe(true);
  });

  it('☐ 其它 4xx 仍是 rejected，不可重试', () => {
    for (const s of [400, 404, 405, 409, 410, 413, 415, 422]) {
      expect(classifyFailure(s), String(s)).toBe('rejected');
    }
    expect(isRetryable('rejected')).toBe(false);
  });

  it('☐ 全部原因的文案两两不同', () => {
    const all: FailureReason[] = [
      'not-configured', 'unauthorized', 'forbidden', 'unavailable', 'not-supported',
      'server-error', 'rejected', 'network', 'rate-limited', 'timeout',
    ];
    const msgs = all.map(r => failureMessage(r, '保存'));
    expect(new Set(msgs).size).toBe(all.length);
  });
});
