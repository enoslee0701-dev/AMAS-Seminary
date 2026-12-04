import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCourseContent } from '../../services/courseContent/parse';
import { toSong } from '../../services/songs';

describe('赞美室的诗歌', () => {
  it('content/songs.md 写法正确', () => {
    const { content, issues } = parseCourseContent(readFileSync('content/songs.md', 'utf8'));
    expect(issues.map(i => `content/songs.md 第 ${i.line} 行：${i.message}`)).toEqual([]);
    expect(content.lessons.length).toBeGreaterThan(0);
  });

  it('音频、词曲作者、歌词各归各位，歌词保留分行', () => {
    const { content } = parseCourseContent('# 歌名\n音频：https://a.example/1.mp3\n\n某某 词曲\n第一句，\n第二句。\n');
    expect(toSong(content.lessons[0])).toEqual({ title: '歌名', credit: '某某 词曲', lyrics: '第一句，\n第二句。', audio: 'https://a.example/1.mp3' });
  });
});
