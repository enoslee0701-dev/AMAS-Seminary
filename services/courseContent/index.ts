import { parseCourseContent, type CourseContent } from './parse';

export { isLessonReady } from './parse';
export type { CourseContent, Lesson, QuizQuestion } from './parse';

declare global {
  interface ImportMeta {
    glob(pattern: string, options: { query: string; import: string }): Record<string, () => Promise<unknown>>;
  }
}

/* 每门课单独一块，打开那门课时才读；随安装包一起发布，所以没网也能学。 */
const files = import.meta.glob('/content/courses/c_*.md', { query: '?raw', import: 'default' });
const pathOf = (courseId: string) => `/content/courses/${courseId}.md`;

export const coursesWithContent = (): string[] =>
  Object.keys(files).map(p => p.slice('/content/courses/'.length, -'.md'.length));

/** 这门课的内容。还没有内容文件就是 null —— 不拿别的课顶替。 */
export async function loadCourseContent(courseId: string): Promise<CourseContent | null> {
  const load = files[pathOf(courseId)];
  return load ? parseCourseContent(String(await load())).content : null;
}
