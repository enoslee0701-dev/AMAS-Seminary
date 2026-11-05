import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { geminiWsUrl } from '../../../components/VoiceRoom/useGeminiLive';

/**
 * OPEN_ISSUES #42：Gemini Live 代理在生产配了 APP_SECRET 后，前端建连不带 token → 必 401。
 * 现在建连带当前会话的 Supabase access token（后端与 requireAuth 同一套校验）。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

describe('#42 Gemini WS URL 带用户 token', () => {
  it('https → wss，并带上编码后的 token', () => {
    expect(geminiWsUrl('https://api.example.test', 'a.b+c/d'))
      .toBe('wss://api.example.test/api/gemini/live?token=a.b%2Bc%2Fd');
  });

  it('http → ws；没有 token 时不带空参数', () => {
    expect(geminiWsUrl('http://127.0.0.1:8787', null)).toBe('ws://127.0.0.1:8787/api/gemini/live');
  });

  it('没配后端 → 空串（走直连分支）', () => {
    expect(geminiWsUrl('', 'tok')).toBe('');
  });

  it('建连处取的是当前会话 token，而不是任何 VITE_* 秘密', () => {
    const src = fs.readFileSync(path.join(ROOT, 'components/VoiceRoom/useGeminiLive.ts'), 'utf8');
    expect(src).toMatch(/geminiWsUrl\(BACKEND_URL, await currentAccessToken\(\)\)/);
    expect(src).not.toMatch(/VITE_APP_SECRET/);
  });
});
