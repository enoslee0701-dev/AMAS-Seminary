import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parseCourseContent } from '../../services/courseContent/parse';
import { catalogById } from '../../services/catalog';

/** 内容同工改完课程文件后跑 `npm run content:check`，报错会说是哪个文件第几行。 */

const dir = 'content/courses';
const files = readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'README.md');

describe('课程内容文件', () => {
  it.each(files)('%s 写法正确，课程编号在目录里', file => {
    const { content, issues } = parseCourseContent(readFileSync(`${dir}/${file}`, 'utf8'));
    expect(issues.map(i => `${dir}/${file} 第 ${i.line} 行：${i.message}`)).toEqual([]);
    expect(catalogById(file.replace('.md', '')), '文件名要等于 services/catalog.ts 里的课程编号').toBeTruthy();
    expect(content.lessons.length, '至少要有一节课（# 标题）').toBeGreaterThan(0);
  });
});
