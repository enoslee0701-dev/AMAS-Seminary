import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
/* 本仓 tsconfig 没开 strictNullChecks，`if (!r.ok)` 不收窄联合类型 ——
   判失败一律走 failed()，见 services/apiResult.ts 的说明。 */
import { failed } from '../../services/apiResult';

/**
 * 上传响应的形状 —— 2xx 不等于「做成了」。
 *
 * ## 回归（监督 e240 在 10f705e7 上实测）
 *
 * 我上一包把 `uploadRecording` 从 `T | null` 改成 `ApiResult<T>`，写的是
 * `apiOk(await res.json())`。于是服务端回 **HTTP 200 但 body 是 `null`**
 * （或 `{}` / 形状不对）时：
 *
 * ```
 * { ok: true, data: null } → 界面 `!failed(r)` → 宣布「录音已上传并分享至校友圈」
 * ```
 *
 * **在我改之前，null 就是失败。** 是我把一个失败变成了假成功。
 *
 * 现在：确认到 id 才算成功；读不出来 / 形状不对一律算**结果不明** ——
 * 录音可能真的已经存下了，只是这次答复不成形，所以既不能说成功，
 * 也不能说「没传上去」。
 *
 * 本机 fixture：fetch 替身，不连后端、不碰真实录音。
 */

const BASE = 'http://backend.test';
const withBackend = () => {
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {}).VITE_API_BASE_URL = BASE;
};

/** 合成一段「录好的东西」，不需要 MediaRecorder 也不需要麦克风。 */
const syntheticRecording = () => ({
  blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }),
  mimeType: 'audio/webm',
  durationMs: 4200,
}) as never;

const originalFetch = globalThis.fetch;
const respond = (body: string, status = 200) => {
  globalThis.fetch = vi.fn(async () => new Response(body, {
    status, headers: { 'content-type': 'application/json' },
  })) as unknown as typeof fetch;
};

beforeEach(() => { vi.resetModules(); withBackend(); });
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

const upload = async () => {
  const m = await import('../../services/recordingService');
  return m.uploadRecording(syntheticRecording(), 'preaching_room', 'u1');
};

describe('uploadRecording 的响应确认', () => {
  it('★ 200 + body 是 null：不算成功（这就是被回归掉的那条）', async () => {
    respond('null');
    const r = await upload();
    expect(failed(r)).toBe(true);
  });

  it('★ 200 + 空对象：不算成功', async () => {
    respond('{}');
    const r = await upload();
    expect(failed(r)).toBe(true);
  });

  it('★ 200 + id 不是字符串：不算成功', async () => {
    respond(JSON.stringify({ id: 12, uploadedAt: 1 }));
    const r = await upload();
    expect(failed(r)).toBe(true);
  });

  it('★ 200 + body 根本不是 JSON：不算成功', async () => {
    globalThis.fetch = vi.fn(async () => new Response('<html>oops</html>', {
      status: 200, headers: { 'content-type': 'text/html' },
    })) as unknown as typeof fetch;
    const r = await upload();
    expect(failed(r)).toBe(true);
  });

  it('★ 这几种都算「结果不明」，不是「明确没传」', async () => {
    const { didNotHappen } = await import('../../services/writeOutcome');
    respond('null');
    const r = await upload();
    expect(failed(r)).toBe(true);
    if (failed(r)) expect(didNotHappen(r.reason)).toBe(false);   // 录音可能真的已经存下了
  });

  it('★ 拿到可用的 id 才算成功', async () => {
    respond(JSON.stringify({ id: 'rec-1', uploadedAt: 1789000000000 }));
    const r = await upload();
    expect(failed(r)).toBe(false);
    if (!failed(r)) {
      expect(r.data.id).toBe('rec-1');
      expect(r.data.uploadedAt).toBe(1789000000000);
    }
  });

  it('★ id 有、uploadedAt 缺：仍算成功，时间退回本机时钟', async () => {
    respond(JSON.stringify({ id: 'rec-2' }));
    const r = await upload();
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(typeof r.data.uploadedAt).toBe('number');
  });

  it('★ 服务端明确拒绝（403）仍然分得出来', async () => {
    respond('{}', 403);
    const r = await upload();
    expect(failed(r)).toBe(true);
    if (failed(r)) expect(r.reason).toBe('forbidden');
  });
});
