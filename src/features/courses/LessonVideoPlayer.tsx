import { getEmbedUrl, type VideoEmbedSource } from './videoEmbed';

// Embedded video player for a single lesson. Lessons store a third-party
// `videoUrl` (YouTube / Bilibili / Vimeo / direct media) and this component
// renders the upstream player inside a 16:9 frame above the lesson notes.
//
// We deliberately avoid pulling in `react-player` or any other library —
// every supported source already exposes a stable embed shape, so a thin
// wrapper around <iframe> / <video> is enough and keeps the bundle small.

type LessonVideoPlayerProps = {
  url: string;
  title?: string;
};

const SOURCE_LABEL: Record<VideoEmbedSource, string> = {
  youtube: 'YouTube',
  bilibili: 'Bilibili',
  vimeo: 'Vimeo',
  direct: '在线视频',
  unknown: '原网站',
};

export function LessonVideoPlayer({ url, title }: LessonVideoPlayerProps) {
  const result = getEmbedUrl(url);

  if (!result) {
    return (
      <div className="course-video-player">
        <div className="course-video-fallback">
          <p>这段视频无法直接嵌入播放，可在原网站查看。</p>
          <a href={url} target="_blank" rel="noopener noreferrer">
            在原网站观看 →
          </a>
        </div>
        {title && <p className="course-video-title">{title}</p>}
      </div>
    );
  }

  const { embedUrl, source } = result;
  const sourceLabel = SOURCE_LABEL[source];

  return (
    <div className="course-video-player">
      <div className="course-video-frame">
        {source === 'direct' ? (
          <video controls preload="metadata" src={embedUrl}>
            <a href={embedUrl} target="_blank" rel="noopener noreferrer">
              在原网站观看 →
            </a>
          </video>
        ) : (
          <iframe
            src={embedUrl}
            title={title ?? '课程视频'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
      </div>
      {title && (
        <p className="course-video-title">
          <span className="course-video-source">{sourceLabel}</span>
          <span>{title}</span>
        </p>
      )}
    </div>
  );
}
