// LibraryResourceSheet.tsx
//
// Full-screen overlay that opens when a user taps a library resource. The
// sheet decides which body to render:
//   - PDF-renderable URL  -> mount <PdfReader />
//   - Any other URL       -> render an external-link card (also handles EPUB,
//                            audio, archive landing pages, etc.)
//   - Nothing             -> empty state
//
// The sheet itself owns the backdrop, escape-to-close, and the slide-up
// transition. Animation kicks in via a `library-reader-overlay--open` modifier
// applied on the next frame after mount, so the initial transform=100% paints
// before transitioning to 0.

import { useEffect, useState } from 'react';
import { LibraryResource } from '../../types/app';
import { PdfReader } from './PdfReader';
import { isEpubUrl, isRenderablePdfUrl } from './readerUrl';

type LibraryResourceSheetProps = {
  resource: LibraryResource | null;
  onClose: () => void;
};

const formatLabel: Record<LibraryResource['format'], string> = {
  eBook: '电子书',
  Journal: '期刊',
  Audio: '有声书',
  Archive: '档案',
};

export function LibraryResourceSheet({ resource, onClose }: LibraryResourceSheetProps) {
  const [mounted, setMounted] = useState(false);

  // Slide-up transition: paint with translateY(100%), then on the next frame
  // flip to translateY(0) so CSS transition fires.
  useEffect(() => {
    if (!resource) {
      setMounted(false);
      return undefined;
    }
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => {
      window.cancelAnimationFrame(id);
      setMounted(false);
    };
  }, [resource]);

  // Escape-to-close.
  useEffect(() => {
    if (!resource) return undefined;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [resource, onClose]);

  if (!resource) return null;

  const fileUrl = resource.fileUrl ?? null;
  const externalUrl = resource.externalUrl ?? null;
  const canRenderPdf = fileUrl != null && isRenderablePdfUrl(fileUrl);
  // EPUB falls through to the external-link card — Phase 1 does not render
  // EPUB inline. See report for details.
  const epubFallback = fileUrl != null && isEpubUrl(fileUrl);
  const fallbackUrl = externalUrl ?? (canRenderPdf ? null : fileUrl);

  return (
    <div
      className={`library-reader-overlay ${mounted ? 'library-reader-overlay--open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`阅读 ${resource.title}`}
    >
      <div
        className="library-reader-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="library-reader-sheet">
        <header className="library-reader-header">
          <div className="library-reader-header-meta">
            <strong className="library-reader-title">{resource.title}</strong>
            <span className="library-reader-author">{resource.author}</span>
            <span className="library-reader-format-badge">{formatLabel[resource.format]}</span>
          </div>
          <button
            type="button"
            className="library-reader-close"
            onClick={onClose}
            aria-label="关闭"
          >
            ×
          </button>
        </header>

        <div className="library-reader-body">
          {canRenderPdf && fileUrl ? (
            <PdfReader url={fileUrl} title={resource.title} onClose={onClose} />
          ) : fallbackUrl ? (
            <div className="library-reader-external">
              <p className="library-reader-external-summary">{resource.summary}</p>
              {epubFallback ? (
                <p className="library-reader-external-note">
                  EPUB 暂不支持应用内阅读，请前往外部网站继续。
                </p>
              ) : null}
              <a
                className="library-reader-external-button"
                href={fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                在外部网站打开 →
              </a>
            </div>
          ) : (
            <div className="library-reader-empty">
              <strong>暂无可用资源链接</strong>
              <span>此资源尚未配置在线阅读地址，请稍后再试或联系管理员。</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
