import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_BIBLE_DATA } from '../../components/VoiceRoom/constants';

describe('读经室内置的章节', () => {
  it('与和合本全文逐字一致 —— 创世记 1 章原来只有 5 节', () => {
    const cuv = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/scripture/cuv.json'), 'utf8'));
    for (const c of INITIAL_BIBLE_DATA) expect(c.content, `${c.book} ${c.chapter}`).toEqual(cuv[c.book][String(c.chapter)]);
    expect(INITIAL_BIBLE_DATA[0].content).toHaveLength(31);
  });
});
