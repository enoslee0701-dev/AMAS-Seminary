// readerUrl.ts
//
// Tiny pure helpers used by the in-app library reader sheet to decide how to
// route a resource. Kept out of PdfReader.tsx so they can be unit-tested
// without dragging pdf.js (a 1.5MB ESM bundle that resists mocking) into the
// test runtime.

/**
 * Returns true when the URL looks like something pdf.js can render directly.
 *
 * We treat both ".pdf" path endings AND PDF-y query params (e.g. CCEL serves
 * `/files/confess.pdf?v=2` and some archives use `?format=pdf`) as renderable.
 * EPUB explicitly returns false — pdf.js cannot render those, and we route
 * them to the external-link fallback in Phase 1.
 */
export function isRenderablePdfUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  let pathname = trimmed;
  let searchParams = '';
  try {
    // URL parsing is best-effort — relative URLs throw, in which case we fall
    // back to the raw string and just look at the last `?` segment.
    const parsed = new URL(trimmed);
    pathname = parsed.pathname;
    searchParams = parsed.search;
  } catch {
    const queryIndex = trimmed.indexOf('?');
    if (queryIndex >= 0) {
      pathname = trimmed.slice(0, queryIndex);
      searchParams = trimmed.slice(queryIndex);
    }
  }

  if (/\.pdf$/i.test(pathname)) return true;
  if (/format=pdf\b/i.test(searchParams)) return true;
  if (/type=pdf\b/i.test(searchParams)) return true;
  return false;
}

/**
 * Returns true when the URL looks like an EPUB. We surface this so the sheet
 * can show a friendly "open externally" message instead of crashing pdf.js.
 */
export function isEpubUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  let pathname = trimmed;
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    const queryIndex = trimmed.indexOf('?');
    if (queryIndex >= 0) pathname = trimmed.slice(0, queryIndex);
  }
  return /\.epub$/i.test(pathname);
}
