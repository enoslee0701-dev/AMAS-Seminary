import { describe, expect, it } from 'vitest';
import { isEpubUrl, isRenderablePdfUrl } from './readerUrl';

describe('isRenderablePdfUrl', () => {
  it('returns true for plain .pdf path endings (case-insensitive)', () => {
    expect(isRenderablePdfUrl('https://ccel.org/ccel/augustine/confess/files/confess.pdf')).toBe(true);
    expect(isRenderablePdfUrl('https://example.com/file.PDF')).toBe(true);
    expect(isRenderablePdfUrl('/local/path/notes.pdf')).toBe(true);
  });

  it('returns true when a PDF-y query param overrides the path extension', () => {
    expect(isRenderablePdfUrl('https://example.com/render?id=42&format=pdf')).toBe(true);
    expect(isRenderablePdfUrl('https://example.com/doc?type=PDF')).toBe(true);
  });

  it('returns false for non-PDF URLs, EPUBs, and falsy input', () => {
    expect(isRenderablePdfUrl('https://example.com/page.html')).toBe(false);
    expect(isRenderablePdfUrl('https://example.com/book.epub')).toBe(false);
    expect(isRenderablePdfUrl('https://example.com/audio.mp3?format=mp3')).toBe(false);
    expect(isRenderablePdfUrl(undefined)).toBe(false);
    expect(isRenderablePdfUrl(null)).toBe(false);
    expect(isRenderablePdfUrl('')).toBe(false);
    expect(isRenderablePdfUrl('   ')).toBe(false);
  });
});

describe('isEpubUrl', () => {
  it('detects .epub endings and ignores everything else', () => {
    expect(isEpubUrl('https://example.com/book.epub')).toBe(true);
    expect(isEpubUrl('https://example.com/book.EPUB?cache=1')).toBe(true);
    expect(isEpubUrl('https://example.com/book.pdf')).toBe(false);
    expect(isEpubUrl(undefined)).toBe(false);
  });
});
