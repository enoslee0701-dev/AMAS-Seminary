import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/* 图片跟着安装包走，也会在学员的流量里下载。照片用 JPEG，单张不超过 500 KB。 */
const LIMIT = 500 * 1024;
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe('图片体积', () => {
  it('public 里没有超过 500 KB 的图片', () => {
    const big = walk('public').filter(f => /\.(png|jpe?g|webp|gif)$/i.test(f) && statSync(f).size > LIMIT);
    expect(big).toEqual([]);
  });
});
