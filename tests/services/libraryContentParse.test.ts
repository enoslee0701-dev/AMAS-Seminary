import { describe, it, expect } from 'vitest';
import { parseBook } from '../../services/libraryContent/parse';

const SOURCE = `书名：教会历史小史
作者：学院编写
分类：宣教资料库
简介：一本给新生的小册子。

# 第一章 开端
正文第一段。

# 第二章 扩展
音频：https://files.example.org/2.mp3

正文第二章。
`;

describe('藏书文件', () => {
  it('书的信息和每一章都读得出来', () => {
    const { book, issues } = parseBook('b_history', SOURCE);
    expect(issues).toEqual([]);
    expect(book).toMatchObject({ id: 'b_history', title: '教会历史小史', author: '学院编写', category: '宣教资料库', type: '有声书' });
    expect(book.chapters.map(c => c.title)).toEqual(['第一章 开端', '第二章 扩展']);
    expect(book.chapters[0].body).toBe('正文第一段。');
  });

  it('只有 PDF、没有正文也是一本能打开的书', () => {
    const { book, issues } = parseBook('b_x', '书名：讲义合集\n文件：https://files.example.org/a.pdf\n');
    expect(issues).toEqual([]);
    expect(book).toMatchObject({ type: 'PDF', category: '神学藏书', file: 'https://files.example.org/a.pdf', chapters: [] });
  });

  it('写错了会说是第几行', () => {
    const { issues } = parseBook('b_x', '作者：某某\n分类：小说\n文件：a.pdf\n随便一行\n\n# 第一章\n时长：很久\n');
    expect(issues.map(i => i.line)).toEqual([1, 2, 3, 4, 7]);
    expect(issues[0].message).toContain('书名');
  });

  it('既没有正文也没有文件，会提醒', () => {
    expect(parseBook('b_x', '书名：空书\n').issues[0].message).toContain('还没有能读的内容');
  });
});
