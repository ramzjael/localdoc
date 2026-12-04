import type { CompactPageData, MarginZone, TextSpan } from '../types.ts';

/** Top and bottom page margin fraction (~11.5% of page height). */
export const MARGIN_BAND_RATIO = 0.115;

const MAX_HEADER_FOOTER_CHARS = 140;
const ROMAN_PAGE_RE = /^([-–—[\s()]*)[ivxlcdm]{1,6}([\])\s-–—]*)$/i;

export interface RepeatedMarginFilter {
  top: ReadonlySet<string>;
  bottom: ReadonlySet<string>;
}

const EMPTY_FILTER: RepeatedMarginFilter = {
  top: new Set<string>(),
  bottom: new Set<string>(),
};

/**
 * Normalizes a header/footer candidate string so page numbers map to a canonical pattern
 * (e.g. "Page 1", "Page 2" -> "page #"; "- iv -" -> "- # -").
 */
export function normalizeMarginSignature(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0 || collapsed.length > MAX_HEADER_FOOTER_CHARS) {
    return '';
  }
  const lower = collapsed.toLowerCase().replace(/[–—−]/g, '-');
  if (ROMAN_PAGE_RE.test(lower)) {
    return lower.replace(ROMAN_PAGE_RE, '$1#$2').replace(/\s+/g, ' ').trim();
  }
  return lower.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

export function getMarginZone(span: TextSpan, pageHeight: number): MarginZone | null {
  if (pageHeight <= 0) return null;
  const topEdge = Math.max(0, span.y - span.height * 0.85);
  const baselineRatio = span.y / pageHeight;
  const topRatio = topEdge / pageHeight;

  if (baselineRatio <= MARGIN_BAND_RATIO || topRatio <= MARGIN_BAND_RATIO * 0.85) {
    return 'top';
  }
  if (baselineRatio >= 1 - MARGIN_BAND_RATIO) {
    return 'bottom';
  }
  return null;
}

interface MarginLineGroup {
  zone: MarginZone;
  spans: TextSpan[];
  combinedSig: string;
}

function groupMarginLines(page: CompactPageData): MarginLineGroup[] {
  const marginSpans: Array<{ zone: MarginZone; span: TextSpan }> = [];
  for (const span of page.spans) {
    const zone = getMarginZone(span, page.pageHeight);
    if (zone) marginSpans.push({ zone, span });
  }
  if (marginSpans.length === 0) return [];

  marginSpans.sort((a, b) =>
    Math.abs(a.span.y - b.span.y) > 0.5 ? a.span.y - b.span.y : a.span.x - b.span.x,
  );

  const groups: MarginLineGroup[] = [];
  for (const entry of marginSpans) {
    const last = groups[groups.length - 1];
    if (
      last &&
      last.zone === entry.zone &&
      last.spans[0] &&
      Math.abs(entry.span.y - last.spans[0].y) <=
        Math.min(entry.span.fontSize, last.spans[0].fontSize) * 0.5
    ) {
      last.spans.push(entry.span);
    } else {
      groups.push({ zone: entry.zone, spans: [entry.span], combinedSig: '' });
    }
  }

  for (const group of groups) {
    group.spans.sort((a, b) => a.x - b.x);
    const joined = group.spans.map((s) => s.text).join(' ');
    group.combinedSig = normalizeMarginSignature(joined);
  }
  return groups;
}

function minPageCountForRepetition(totalPages: number): number {
  if (totalPages < 3) return Number.POSITIVE_INFINITY;
  if (totalPages <= 4) return 2;
  return Math.max(3, Math.ceil(totalPages * 0.3));
}

/**
 * Detects repeated header/footer patterns in the top and bottom ~11.5% of pages.
 * Strictly active only when totalPages >= 3.
 */
export function detectRepeatedMarginSignatures(
  pages: readonly CompactPageData[],
  totalPages: number,
): RepeatedMarginFilter {
  if (totalPages < 3 || pages.length < 3) {
    return EMPTY_FILTER;
  }

  const threshold = minPageCountForRepetition(Math.min(totalPages, pages.length));
  const topCounts = new Map<string, number>();
  const bottomCounts = new Map<string, number>();

  for (const page of pages) {
    const seenTop = new Set<string>();
    const seenBottom = new Set<string>();
    const groups = groupMarginLines(page);

    for (const group of groups) {
      const target = group.zone === 'top' ? seenTop : seenBottom;
      if (group.combinedSig) target.add(group.combinedSig);
      for (const span of group.spans) {
        const sig = normalizeMarginSignature(span.text);
        if (sig) target.add(sig);
      }
    }

    for (const sig of seenTop) {
      topCounts.set(sig, (topCounts.get(sig) ?? 0) + 1);
    }
    for (const sig of seenBottom) {
      bottomCounts.set(sig, (bottomCounts.get(sig) ?? 0) + 1);
    }
  }

  const top = new Set<string>();
  const bottom = new Set<string>();
  for (const [sig, count] of topCounts) {
    if (count >= threshold) top.add(sig);
  }
  for (const [sig, count] of bottomCounts) {
    if (count >= threshold) bottom.add(sig);
  }

  return { top, bottom };
}

/** Filters out spans belonging to repeated running headers/footers on a single page. */
export function filterPageMarginSpans(
  page: CompactPageData,
  filter: RepeatedMarginFilter,
): TextSpan[] {
  if (filter.top.size === 0 && filter.bottom.size === 0) {
    return page.spans;
  }

  const groups = groupMarginLines(page);
  if (groups.length === 0) return page.spans;

  const excluded = new Set<TextSpan>();
  for (const group of groups) {
    const activeSet = group.zone === 'top' ? filter.top : filter.bottom;
    if (activeSet.size === 0) continue;

    if (group.combinedSig && activeSet.has(group.combinedSig)) {
      for (const span of group.spans) excluded.add(span);
      continue;
    }

    for (const span of group.spans) {
      const sig = normalizeMarginSignature(span.text);
      if (sig && activeSet.has(sig)) {
        excluded.add(span);
      }
    }
  }

  if (excluded.size === 0) return page.spans;
  return page.spans.filter((s) => !excluded.has(s));
}
