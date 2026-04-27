// PdfReader.tsx
//
// In-app PDF viewer. We intentionally `await import('pdfjs-dist')` inside the
// effect so the ~1.5MB ESM bundle ends up in its own Vite chunk and the main
// app payload stays small. The first time a user opens a PDF, the chunk is
// fetched; subsequent opens are warm.
//
// Phase 1 deliberately avoids virtualization — we render the first 30 pages
// stacked vertically on canvas elements. Books longer than that get a "下载
// 完整版" footer instead of trying to render hundreds of pages at once.

import { useEffect, useMemo, useRef, useState } from 'react';

const MAX_RENDERED_PAGES = 30;
const TARGET_CANVAS_WIDTH = 720;

type PdfReaderProps = {
  url: string;
  title?: string;
  onClose: () => void;
};

type ReaderStatus = 'loading' | 'ready' | 'error';

// Type the pdf.js module surface lazily — we only touch what we need.
type PdfDocumentProxy = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
};

type PdfPageProxy = {
  getViewport: (params: { scale: number }) => { width: number; height: number };
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void> };
};

export function PdfReader({ url, title, onClose }: PdfReaderProps) {
  const [status, setStatus] = useState<ReaderStatus>('loading');
  const [totalPages, setTotalPages] = useState<number>(0);
  const [renderedPages, setRenderedPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Track if the component unmounted before the async pdf.js load finished so
  // we don't call setState on an unmounted React tree.
  useEffect(() => {
    let cancelled = false;
    pageRefs.current = [];

    async function load() {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;

        const loadingTask = pdfjsLib.getDocument(url);
        const pdf = (await loadingTask.promise) as unknown as PdfDocumentProxy;
        if (cancelled) return;

        setTotalPages(pdf.numPages);
        const pagesToRender = Math.min(pdf.numPages, MAX_RENDERED_PAGES);

        for (let pageNumber = 1; pageNumber <= pagesToRender; pageNumber += 1) {
          // Wait for the previous page to finish before kicking off the next
          // — pdf.js handles concurrent renders fine, but serialising keeps
          // memory pressure down for long books on mobile Safari.
          const page = await pdf.getPage(pageNumber);
          if (cancelled) return;

          const container = pageRefs.current[pageNumber - 1];
          if (!container) continue;

          // Pick a scale that lands close to TARGET_CANVAS_WIDTH CSS pixels.
          const baseViewport = page.getViewport({ scale: 1 });
          const scale = TARGET_CANVAS_WIDTH / baseViewport.width;
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement('canvas');
          canvas.className = 'library-reader-canvas';
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvasContext: ctx, viewport }).promise;
          if (cancelled) return;

          // Replace any previous canvas (handles fast remounts).
          container.innerHTML = '';
          container.appendChild(canvas);
          setRenderedPages(pageNumber);
          if (pageNumber === 1) {
            setStatus('ready');
          }
        }

        if (!cancelled && pagesToRender === 0) {
          setStatus('error');
        }
      } catch (err) {
        if (cancelled) return;
        console.warn('[library-reader] failed to load PDF', err);
        setStatus('error');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [url]);

  // Approximate "current page" from scroll position. We attach a passive
  // listener and read which page anchor sits closest to the top of the
  // scroller's viewport.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;

    function onScroll() {
      if (!scroller) return;
      const scrollerTop = scroller.getBoundingClientRect().top;
      let closest = 1;
      let closestDistance = Number.POSITIVE_INFINITY;
      pageRefs.current.forEach((node, index) => {
        if (!node) return;
        const distance = Math.abs(node.getBoundingClientRect().top - scrollerTop);
        if (distance < closestDistance) {
          closestDistance = distance;
          closest = index + 1;
        }
      });
      setCurrentPage(closest);
    }

    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [renderedPages]);

  const renderableCount = useMemo(
    () => Math.min(totalPages, MAX_RENDERED_PAGES),
    [totalPages],
  );

  const pageSlots = useMemo(
    () => (renderableCount > 0 ? Array.from({ length: renderableCount }) : []),
    [renderableCount],
  );

  const cappedNotice = totalPages > MAX_RENDERED_PAGES;

  return (
    <div className="library-reader-pdf">
      <div className="library-reader-toolbar">
        <div className="library-reader-toolbar-meta">
          {title ? <strong className="library-reader-toolbar-title">{title}</strong> : null}
          {status === 'ready' && totalPages > 0 ? (
            <span className="library-reader-toolbar-counter">
              第 {currentPage} / {renderableCount} 页
              {cappedNotice ? `（共 ${totalPages} 页）` : ''}
            </span>
          ) : null}
        </div>
        <div className="library-reader-toolbar-actions">
          <a
            className="library-reader-toolbar-link"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            下载原始 PDF
          </a>
          <button
            type="button"
            className="library-reader-toolbar-close"
            onClick={onClose}
            aria-label="关闭阅读器"
          >
            ×
          </button>
        </div>
      </div>

      <div className="library-reader-scroller" ref={scrollerRef}>
        {status === 'loading' ? (
          <div className="library-reader-loading">正在加载...</div>
        ) : null}

        {status === 'error' ? (
          <div className="library-reader-error">
            <p>无法加载文件，请尝试在外部网站打开。</p>
            <a
              className="library-reader-error-link"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              在外部网站打开 →
            </a>
          </div>
        ) : null}

        {status !== 'error' ? (
          <div className="library-reader-pages">
            {pageSlots.map((_, index) => (
              <div
                key={index}
                className="library-reader-page"
                ref={(node) => {
                  pageRefs.current[index] = node;
                }}
                aria-label={`第 ${index + 1} 页`}
              />
            ))}
            {cappedNotice ? (
              <div className="library-reader-cap-notice">
                <span>仅预览前 {MAX_RENDERED_PAGES} 页（全文共 {totalPages} 页）。</span>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  完整版请下载查看 →
                </a>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
