import { parseBook, type AppBook } from './parse';

export type { AppBook } from './parse';

const files = import.meta.glob('/content/library/b_*.md', { query: '?raw', import: 'default' });

/** 随安装包一起发布的藏书。打开图书馆时才读；没网也能看。 */
export async function loadAppBooks(): Promise<AppBook[]> {
  const books = await Promise.all(Object.entries(files).map(async ([path, load]) =>
    parseBook(path.slice('/content/library/'.length, -'.md'.length), String(await load())).book));
  return books.filter(b => b.title);
}

/** 学院书目里有同名的书，就把正文接到那一条上；其余的单独列出来。 */
export function shelve<T extends { id: string | number; title: string }>(catalog: T[], appBooks: AppBook[]) {
  const key = (t: string) => t.replace(/[\s《》]/g, '').toLowerCase();
  const byTitle = new Map(appBooks.map(b => [key(b.title), b]));
  const contents = new Map<string, AppBook>();
  for (const b of catalog) {
    const found = byTitle.get(key(b.title));
    if (found) { contents.set(String(b.id), found); byTitle.delete(key(b.title)); }
  }
  const extra = [...byTitle.values()];
  for (const b of extra) contents.set(b.id, b);
  return { extra, contents };
}

let requested = '';
/** 搜索里点了一本书：下次打开图书馆时直接找到它。 */
export const requestBook = (title: string): void => { requested = title; };
export const takeRequestedBook = (): string => { const t = requested; requested = ''; return t; };
