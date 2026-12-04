// 藏书文件（content/library/b_*.md）的解析器。格式说明：content/library/README.md。
// 章节的写法跟课程一样，直接用课程那一份解析。

import { isLessonReady, parseCourseContent, type ContentIssue, type Lesson } from '../courseContent/parse';
import type { LibraryBookType, LibraryCategory } from '../libraryService';

export interface AppBook {
  id: string;
  title: string;
  author: string;
  category: LibraryCategory;
  type: LibraryBookType;
  description: string;
  /** PDF 等整本文件的网址。 */
  file?: string;
  chapters: Lesson[];
}

const KEY = /^(书名|作者|分类|简介|文件)\s*[:：]\s*(.*)$/;

export function parseBook(id: string, source: string): { book: AppBook; issues: ContentIssue[] } {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const firstChapter = lines.findIndex(l => /^#\s+/.test(l));
  const headEnd = firstChapter < 0 ? lines.length : firstChapter;

  const issues: ContentIssue[] = [];
  const warn = (i: number, message: string) => issues.push({ line: i + 1, message });
  const head: Record<string, string> = {};
  lines.slice(0, headEnd).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line === '---') return;
    const m = KEY.exec(line);
    if (!m) { warn(i, `看不懂这一行：「${line.slice(0, 20)}」。书的信息写在最前面，每一章用「# 标题」开头`); return; }
    head[m[1]] = m[2];
    if (m[1] === '分类' && m[2] !== '神学藏书' && m[2] !== '宣教资料库') warn(i, '分类只能写「神学藏书」或「宣教资料库」');
    if (m[1] === '文件' && !/^https:\/\/\S+$/.test(m[2])) warn(i, '文件地址要以 https:// 开头');
  });
  if (!head['书名']) issues.unshift({ line: 1, message: '缺少「书名：」' });

  /* 前面的书籍信息换成空行，章节里的行号就跟原文件对得上。 */
  const chapters = parseCourseContent(lines.map((l, i) => (i < headEnd ? '' : l)).join('\n'));
  issues.push(...chapters.issues);

  const file = /^https:\/\/\S+$/.test(head['文件'] ?? '') ? head['文件'] : undefined;
  const readable = chapters.content.lessons.filter(isLessonReady);
  if (!file && !readable.length && !issues.length) warn(0, '这本书还没有能读的内容：写一章正文，或加一行「文件：https://……」');

  return {
    book: {
      id,
      title: head['书名'] ?? '',
      author: head['作者'] ?? '',
      category: head['分类'] === '宣教资料库' ? '宣教资料库' : '神学藏书',
      type: readable.some(c => c.audio) ? '有声书' : !readable.length && file ? 'PDF' : '电子书',
      description: head['简介'] ?? '',
      file,
      chapters: readable.map((c, i) => ({ ...c, no: i + 1 })),
    },
    issues,
  };
}
