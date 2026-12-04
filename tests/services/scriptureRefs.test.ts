import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { findScriptureRefs, quoteScripture } from '../../services/scriptureRefs';

const labels = (t: string) => findScriptureRefs(t).map(r => r.label);
beforeEach(() => {
  vi.stubGlobal('fetch', async () => new Response(readFileSync('public/scripture/cuv.json', 'utf8')));
});
afterEach(() => vi.unstubAllGlobals());

describe('经文出处', () => {
  it('各种常见写法都认得', () => {
    expect(labels('参考约翰福音3:16，《罗马书》8：28-30，诗篇 23篇1节，哥林多前书第13章第4节')).toEqual([
      '约翰福音 3:16', '罗马书 8:28-30', '诗篇 23:1', '哥林多前书 13:4',
    ]);
    expect(labels('（约 3:16；约一4:8；林后 5:17）')).toEqual(['约翰福音 3:16', '约翰一书 4:8', '哥林多后书 5:17']);
  });

  it('时间和普通句子不会被当成经文', () => {
    expect(labels('大约 3:16 开始，比分 3:16，第 3 章 16 节')).toEqual([]);
  });

  it('原文来自内置和合本，编出来的出处查不到', async () => {
    const [ref] = findScriptureRefs('约翰福音 3:16');
    expect(await quoteScripture(ref)).toMatch(/^“?神爱世人/);
    expect(await quoteScripture(findScriptureRefs('约翰福音 30:1')[0])).toBeNull();
    expect(await quoteScripture(findScriptureRefs('约翰福音 3:99')[0])).toBeNull();
  });
});
