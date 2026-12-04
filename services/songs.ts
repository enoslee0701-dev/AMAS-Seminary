import { parseCourseContent, type Lesson } from './courseContent/parse';

export interface Song { title: string; credit: string; lyrics: string; audio?: string }

const files = import.meta.glob('/content/songs.md', { query: '?raw', import: 'default' });

/** 每首歌：标题、音频（可选）、第一行写词曲作者，其余是歌词。 */
export const toSong = (l: Lesson): Song => {
  const [credit = '', ...rest] = l.body.split('\n');
  return { title: l.title, credit: credit.trim(), lyrics: rest.join('\n').trim(), audio: l.audio };
};

export async function loadSongs(): Promise<Song[]> {
  const load = files['/content/songs.md'];
  return load ? parseCourseContent(String(await load())).content.lessons.map(toSong) : [];
}
