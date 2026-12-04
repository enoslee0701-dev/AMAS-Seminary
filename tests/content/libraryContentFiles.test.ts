import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parseBook } from '../../services/libraryContent/parse';

/** 内容同工放完书之后跑 `npm run content:check`，报错会说是哪个文件第几行。 */

const dir = 'content/library';
const files = readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'README.md');

describe('图书馆的书', () => {
  it('文件名以 b_ 开头，否则 App 找不到', () => {
    expect(files.filter(f => !f.startsWith('b_'))).toEqual([]);
  });
  it.each(files.length ? files : ['（还没有书）'])('%s 写法正确', file => {
    if (!files.length) return;
    const { issues } = parseBook(file.replace('.md', ''), readFileSync(`${dir}/${file}`, 'utf8'));
    expect(issues.map(i => `${dir}/${file} 第 ${i.line} 行：${i.message}`)).toEqual([]);
  });
});
