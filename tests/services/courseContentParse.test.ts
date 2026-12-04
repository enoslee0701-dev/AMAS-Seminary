import { describe, it, expect } from 'vitest';
import { parseCourseContent, isLessonReady } from '../../services/courseContent/parse';

const sample = `简介：认识保罗
适用人群: 小组长
目标：
- 会读书信
- 会归纳

# 第一课
时长：12
音频：https://example.org/a.mp3

第一段。

> 神爱世人（约 3:16）

## 测验
? 谁写的
- 彼得
+ 保罗
= 见 1:1

# 第二课
`;

describe('课程内容解析', () => {
  it('读出课程信息、课节、正文与测验', () => {
    const { content, issues } = parseCourseContent(sample);
    expect(issues).toEqual([]);
    expect(content).toMatchObject({ intro: '认识保罗', audience: '小组长', objectives: ['会读书信', '会归纳'] });
    expect(content.lessons).toHaveLength(2);
    const [a, b] = content.lessons;
    expect(a).toMatchObject({ no: 1, title: '第一课', minutes: 12, audio: 'https://example.org/a.mp3' });
    expect(a.body).toBe('第一段。\n\n> 神爱世人（约 3:16）');
    expect(a.quiz).toEqual([{ question: '谁写的', options: ['彼得', '保罗'], correct: 1, explanation: '见 1:1' }]);
    expect([isLessonReady(a), isLessonReady(b)]).toEqual([true, false]);
  });

  it.each([
    ['# 课\n正文\n## 测验\n? 题\n- 甲\n- 乙', 4, '没有标出正确答案'],
    ['# 课\n正文\n## 测验\n? 题\n+ 甲', 4, '至少要有两个选项'],
    ['# 课\n正文\n## 测验\n? 题\n+ 甲\n+ 乙', 6, '不止一个正确答案'],
    ['# 课\n视频：http://example.org/a.mp4', 2, 'https://'],
    ['随便写一句\n# 课', 1, '看不懂这一行'],
  ])('写错了能指出第几行（%#）', (source, line, message) => {
    const { issues } = parseCourseContent(source);
    expect(issues[0].line).toBe(line);
    expect(issues[0].message).toContain(message);
  });
});
