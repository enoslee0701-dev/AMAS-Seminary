// Video URL → embeddable iframe URL helper.
//
// Each lesson can carry an optional `videoUrl` pointing at a third-party
// host (YouTube / Bilibili / Vimeo) or a direct media file (MP4 / HLS).
// We do NOT host video ourselves — the player just embeds the upstream
// player to keep CDN cost off this project.
//
// `detectVideoSource` recognises the source from URL shape so the player
// component can choose between <iframe> and native <video>.
// `getEmbedUrl` returns the ready-to-embed URL plus the detected source,
// or `null` when the URL can't be safely embedded — in which case the
// player falls back to a "watch on the original site" link.

export type VideoEmbedSource = 'youtube' | 'bilibili' | 'vimeo' | 'direct' | 'unknown';

export type VideoEmbedResult = {
  embedUrl: string;
  source: VideoEmbedSource;
};

const DIRECT_EXTENSIONS = ['.mp4', '.m4v', '.webm', '.ogg', '.m3u8'];

function ensureProtocol(url: string): string {
  // Markdown authors sometimes drop the protocol — Bilibili share links
  // are a frequent offender. Default to HTTPS so the URL parses.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  if (url.startsWith('//')) return `https:${url}`;
  return `https://${url}`;
}

function safeParseUrl(url: string): URL | null {
  try {
    return new URL(ensureProtocol(url.trim()));
  } catch {
    return null;
  }
}

function extractYoutubeId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0];
    return id ?? null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      return parsed.searchParams.get('v');
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if ((segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live') && segments[1]) {
      return segments[1];
    }
  }
  return null;
}

function extractBilibiliId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith('bilibili.com') && host !== 'b23.tv') return null;
  // Common shapes: /video/BVxxxx, /video/BVxxxx/, /video/BVxxxx?p=2
  const match = parsed.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
  return match ? match[1] : null;
}

function extractVimeoId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null;
  const segments = parsed.pathname.split('/').filter(Boolean);
  // /12345 or /video/12345 (player.vimeo.com)
  const last = segments[segments.length - 1];
  if (last && /^\d+$/.test(last)) return last;
  return null;
}

function isDirectMedia(parsed: URL): boolean {
  const lower = parsed.pathname.toLowerCase();
  return DIRECT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function detectVideoSource(url: string): VideoEmbedSource {
  const parsed = safeParseUrl(url);
  if (!parsed) return 'unknown';
  if (extractYoutubeId(parsed)) return 'youtube';
  if (extractBilibiliId(parsed)) return 'bilibili';
  if (extractVimeoId(parsed)) return 'vimeo';
  if (isDirectMedia(parsed)) return 'direct';
  return 'unknown';
}

export function getEmbedUrl(url: string): VideoEmbedResult | null {
  const parsed = safeParseUrl(url);
  if (!parsed) return null;

  const youtubeId = extractYoutubeId(parsed);
  if (youtubeId) {
    return {
      source: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${youtubeId}?rel=0&modestbranding=1`,
    };
  }

  const bilibiliId = extractBilibiliId(parsed);
  if (bilibiliId) {
    return {
      source: 'bilibili',
      embedUrl: `https://player.bilibili.com/player.html?bvid=${bilibiliId}&high_quality=1`,
    };
  }

  const vimeoId = extractVimeoId(parsed);
  if (vimeoId) {
    return {
      source: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
    };
  }

  if (isDirectMedia(parsed)) {
    return {
      source: 'direct',
      embedUrl: parsed.toString(),
    };
  }

  return null;
}
