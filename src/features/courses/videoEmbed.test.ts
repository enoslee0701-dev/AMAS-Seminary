import { describe, expect, it } from 'vitest';
import { detectVideoSource, getEmbedUrl } from './videoEmbed';

describe('videoEmbed', () => {
  it('rewrites a youtube.com/watch?v=ID to the embed URL with quiet flags', () => {
    expect(getEmbedUrl('https://www.youtube.com/watch?v=GQI72THyO5I')).toEqual({
      source: 'youtube',
      embedUrl: 'https://www.youtube.com/embed/GQI72THyO5I?rel=0&modestbranding=1',
    });
  });

  it('rewrites a youtu.be short link to the same embed URL', () => {
    expect(getEmbedUrl('https://youtu.be/GQI72THyO5I')).toEqual({
      source: 'youtube',
      embedUrl: 'https://www.youtube.com/embed/GQI72THyO5I?rel=0&modestbranding=1',
    });
  });

  it('rewrites a Bilibili BV video URL to the player.bilibili.com embed URL even without a protocol', () => {
    expect(getEmbedUrl('www.bilibili.com/video/BV1GJ411x7h7')).toEqual({
      source: 'bilibili',
      embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1GJ411x7h7&high_quality=1',
    });
  });

  it('rewrites a Vimeo page URL to the player.vimeo.com embed URL', () => {
    expect(getEmbedUrl('https://vimeo.com/76979871')).toEqual({
      source: 'vimeo',
      embedUrl: 'https://player.vimeo.com/video/76979871',
    });
  });

  it('detects a direct MP4 URL and passes the URL straight through', () => {
    expect(detectVideoSource('https://cdn.example.com/lessons/intro.mp4')).toBe('direct');
    const result = getEmbedUrl('https://cdn.example.com/lessons/intro.mp4');
    expect(result?.source).toBe('direct');
    expect(result?.embedUrl).toBe('https://cdn.example.com/lessons/intro.mp4');
  });

  it('returns null for an unrecognised host so the player can fall back to a link', () => {
    expect(detectVideoSource('https://example.com/some/article')).toBe('unknown');
    expect(getEmbedUrl('https://example.com/some/article')).toBeNull();
  });

  it('returns null for malformed input rather than throwing', () => {
    expect(detectVideoSource('not a url at all')).toBe('unknown');
    expect(getEmbedUrl('not a url at all')).toBeNull();
  });
});
