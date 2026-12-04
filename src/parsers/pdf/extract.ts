import type {
  CompactPageData,
  NormalizedTextItem,
  PdfRawTextContent,
  PdfRawTextItem,
  PdfViewportGeometry,
  TextSpan,
} from '../types.ts';

const BOLD_FONT_RE = /bold|black|heavy|demi|semibold|extrabold|ultrabold|\bcmbx\d*\b|-medi\b/i;
const MULTI_SPACE_RE = / {3,}|\t+/;
const OPAQUE_PDFJS_FONT_RE = /^g_d\d+_f\d+$/;

function isRawTextItem(item: unknown): item is PdfRawTextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as PdfRawTextItem).str === 'string' &&
    'transform' in item &&
    Array.isArray((item as PdfRawTextItem).transform)
  );
}

/** Multiplies two 6-element 2D affine matrices [a, b, c, d, e, f]. */
function multiplyTransform(
  m1: readonly number[],
  m2: readonly number[],
): [number, number, number, number, number, number] {
  const a1 = m1[0] ?? 1;
  const b1 = m1[1] ?? 0;
  const c1 = m1[2] ?? 0;
  const d1 = m1[3] ?? 1;
  const e1 = m1[4] ?? 0;
  const f1 = m1[5] ?? 0;

  const a2 = m2[0] ?? 1;
  const b2 = m2[1] ?? 0;
  const c2 = m2[2] ?? 0;
  const d2 = m2[3] ?? 1;
  const e2 = m2[4] ?? 0;
  const f2 = m2[5] ?? 0;

  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function detectBold(fontName: string, fontFamily: string): boolean {
  return BOLD_FONT_RE.test(fontName) || BOLD_FONT_RE.test(fontFamily);
}

/** Returns true when a 2D affine matrix [a, b, c, d, e, f] is rotated away from horizontal. */
function isNonHorizontalTransform(t: readonly number[]): boolean {
  const a = t[0] ?? 0;
  const b = t[1] ?? 0;
  const c = t[2] ?? 0;
  const d = t[3] ?? 0;
  if (a === 0 && b === 0 && c === 0 && d === 0) return true;
  return Math.abs(b) > Math.abs(a) * 0.5 || Math.abs(c) > Math.abs(d) * 0.5;
}

/** Approximates relative glyph advance units for normalized bold-weight comparison across g_d*_f* fonts. */
function estimateGlyphUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    if ("iljtfr1.,:;!|()[]' ".includes(ch)) units += 0.52;
    else if ('mwMW'.includes(ch)) units += 1.48;
    else if (ch >= 'A' && ch <= 'Z') units += 1.28;
    else units += 1.0;
  }
  return units;
}

/**
 * Infers which opaque pdf.js font IDs (g_d0_f*) are bold weights by comparing normalized
 * character advance width against each family's dominant regular body font on the page.
 */
function inferBoldOpaqueFonts(
  items: readonly NormalizedTextItem[],
  styles: Readonly<Record<string, { fontFamily?: string }>>,
): Set<string> {
  const stats = new Map<
    string,
    { chars: number; widthSum: number; unitSum: number; family: string }
  >();
  let totalPageChars = 0;

  for (const item of items) {
    if (!OPAQUE_PDFJS_FONT_RE.test(item.fontName) || item.isBold) continue;
    const units = estimateGlyphUnits(item.text) * item.fontSize;
    if (units <= 0 || item.width <= 0) continue;
    const family = styles[item.fontName]?.fontFamily ?? '';
    if (family === 'monospace') continue;

    const len = item.text.length;
    totalPageChars += len;
    const cur = stats.get(item.fontName);
    if (cur) {
      cur.chars += len;
      cur.widthSum += item.width;
      cur.unitSum += units;
    } else {
      stats.set(item.fontName, {
        chars: len,
        widthSum: item.width,
        unitSum: units,
        family,
      });
    }
  }

  const boldFonts = new Set<string>();
  if (stats.size < 2 || totalPageChars < 40) return boldFonts;

  // Group by generic family (serif / sans-serif) and pick the highest-volume regular font.
  const dominantByFamily = new Map<string, { fontName: string; chars: number; normAdv: number }>();
  for (const [fontName, st] of stats) {
    if (st.unitSum <= 0) continue;
    const normAdv = st.widthSum / st.unitSum;
    const prev = dominantByFamily.get(st.family);
    if (!prev || st.chars > prev.chars) {
      dominantByFamily.set(st.family, { fontName, chars: st.chars, normAdv });
    }
  }

  for (const [fontName, st] of stats) {
    const dom = dominantByFamily.get(st.family);
    if (!dom || dom.fontName === fontName || dom.chars < 30) continue;
    if (st.chars >= totalPageChars * 0.45) continue;
    const normAdv = st.widthSum / st.unitSum;
    if (normAdv >= dom.normAdv * 1.035 && normAdv <= dom.normAdv * 1.35) {
      boldFonts.add(fontName);
    }
  }

  return boldFonts;
}

export interface ExtractedPageGeometry {
  page: CompactPageData;
  items: NormalizedTextItem[];
  rawText: string;
}

/**
 * Extracts normalized top-down item geometry, compact baseline spans, and naive raw text
 * from a single pdf.js page's TextContent and scale-1 viewport.
 */
export function extractPageGeometry(
  content: PdfRawTextContent,
  viewport: PdfViewportGeometry,
  pageNumber: number,
): ExtractedPageGeometry {
  const pageWidth = viewport.width > 0 ? viewport.width : 612;
  const pageHeight = viewport.height > 0 ? viewport.height : 792;
  const vt = viewport.transform.length >= 6 ? viewport.transform : [1, 0, 0, -1, 0, pageHeight];
  const styles = content.styles ?? {};

  const items: NormalizedTextItem[] = [];
  let rawText = '';
  let prevRawEndX: number | null = null;
  let prevRawY: number | null = null;
  let prevRawFontSize = 10;

  for (const rawEntry of content.items) {
    if (!isRawTextItem(rawEntry)) continue;

    const cleanStr = rawEntry.str.replace(/\u0000/g, '').replace(/\u00A0/g, ' ');
    const m = multiplyTransform(vt, rawEntry.transform);
    const scaleY = Math.hypot(m[2], m[3]);
    const scaleX = Math.hypot(m[0], m[1]);
    const fontSize = Math.max(
      1,
      scaleY > 0.1 ? scaleY : scaleX > 0.1 ? scaleX : rawEntry.height > 0 ? rawEntry.height : 10,
    );
    const baseX = m[4];
    const baseY = m[5];
    const rawWidth = Math.abs(rawEntry.width);
    const rawHeight = rawEntry.height > 0 ? Math.abs(rawEntry.height) : fontSize;

    // Build faithful naive raw text (preserving raw noise, headers, footers, and line breaks).
    if (cleanStr.length > 0) {
      if (
        rawText.length > 0 &&
        !rawText.endsWith('\n') &&
        !rawText.endsWith(' ') &&
        !cleanStr.startsWith(' ') &&
        prevRawEndX !== null &&
        prevRawY !== null
      ) {
        const sameLine = Math.abs(baseY - prevRawY) <= Math.min(fontSize, prevRawFontSize) * 0.5;
        const gap = baseX - prevRawEndX;
        if (!sameLine) {
          rawText += '\n';
        } else if (gap > Math.min(fontSize, prevRawFontSize) * 0.22) {
          rawText += ' ';
        }
      }
      rawText += cleanStr;
    }
    if (rawEntry.hasEOL && !rawText.endsWith('\n')) {
      rawText += '\n';
    }
    if (cleanStr.length > 0) {
      prevRawEndX = baseX + (rawWidth > 0 ? rawWidth : cleanStr.length * fontSize * 0.5);
      prevRawY = baseY;
      prevRawFontSize = fontSize;
    }
    if (rawEntry.hasEOL) {
      prevRawEndX = null;
    }

    if (cleanStr.trim().length === 0) continue;

    // Filter out vertically rotated or angled text elements (e.g. lateral "arXiv:..." margin stamps).
    if (isNonHorizontalTransform(rawEntry.transform) || isNonHorizontalTransform(m)) {
      continue;
    }

    const fontName = rawEntry.fontName || 'unknown';
    const fontFamily = styles[fontName]?.fontFamily ?? '';
    const isBold = detectBold(fontName, fontFamily);
    const effectiveTotalWidth =
      rawWidth > 0 ? rawWidth : cleanStr.trim().length * fontSize * 0.5;

    // Split items that encode tabular columns using 3+ spaces or tabs in a single operator.
    if (MULTI_SPACE_RE.test(cleanStr)) {
      const totalChars = cleanStr.length;
      const chunkRe = /\S(?:.*?\S)?/g;
      // Re-scan chunks separated by 3+ spaces or tabs while keeping single/double spaces intact.
      let cursor = 0;
      const parts = cleanStr.split(/ {3,}|\t+/);
      for (const part of parts) {
        const idx = cleanStr.indexOf(part, cursor);
        cursor = idx + part.length;
        const trimmed = part.trim();
        if (!trimmed) continue;
        const leadOffset = part.indexOf(trimmed);
        const charStart = idx + leadOffset;
        const charLen = trimmed.length;
        const subX = baseX + (charStart / totalChars) * effectiveTotalWidth;
        const subW = Math.max(1, (charLen / totalChars) * effectiveTotalWidth);
        void chunkRe;
        items.push({
          text: trimmed,
          x: subX,
          y: baseY,
          width: subW,
          height: rawHeight,
          fontSize,
          fontName,
          isBold,
          hasLeadingSpace: charStart > 0 && cleanStr[charStart - 1] === ' ',
          hasTrailingSpace:
            charStart + charLen < totalChars && cleanStr[charStart + charLen] === ' ',
        });
      }
      continue;
    }

    const trimmed = cleanStr.trim();
    const totalChars = cleanStr.length;
    const leadSpaces = cleanStr.indexOf(trimmed);
    const trailSpaces = totalChars - leadSpaces - trimmed.length;
    const xOffset = totalChars > 0 ? (leadSpaces / totalChars) * effectiveTotalWidth : 0;
    const widthScale = totalChars > 0 ? trimmed.length / totalChars : 1;

    items.push({
      text: trimmed,
      x: baseX + xOffset,
      y: baseY,
      width: Math.max(1, effectiveTotalWidth * widthScale),
      height: rawHeight,
      fontSize,
      fontName,
      isBold,
      hasLeadingSpace: leadSpaces > 0,
      hasTrailingSpace: trailSpaces > 0,
    });
  }

  const inferredBoldFonts = inferBoldOpaqueFonts(items, styles);
  if (inferredBoldFonts.size > 0) {
    for (const item of items) {
      if (inferredBoldFonts.has(item.fontName)) {
        item.isBold = true;
      }
    }
  }

  const spans = mergeItemsIntoSpans(items);
  return {
    page: {
      pageNumber,
      pageWidth,
      pageHeight,
      spans,
      hasText: spans.length > 0,
    },
    items,
    rawText,
  };
}

interface MutableSpan {
  text: string;
  x: number;
  endX: number;
  ySum: number;
  charCount: number;
  boldChars: number;
  fontSizeWeighted: number;
  height: number;
  fontName: string;
  lastHasTrailingSpace: boolean;
  lastFontSize: number;
}

/**
 * Merges character/word items sharing a baseline into compact horizontal spans,
 * preserving larger horizontal gaps (>= ~1.15 * fontSize) for column and table detection.
 */
export function mergeItemsIntoSpans(items: readonly NormalizedTextItem[]): TextSpan[] {
  if (items.length === 0) return [];

  // Sort top-to-bottom, then left-to-right.
  const sorted = [...items].sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));

  // Cluster items into baseline rows using vertical tolerance relative to font size.
  const baselineRows: NormalizedTextItem[][] = [];
  for (const item of sorted) {
    let placed = false;
    // Check recent baseline rows in case two columns have slightly interleaved Y values.
    for (let i = baselineRows.length - 1; i >= Math.max(0, baselineRows.length - 6); i--) {
      const row = baselineRows[i];
      if (!row || row.length === 0) continue;
      const ref = row[0]!;
      const tol = Math.min(ref.fontSize, item.fontSize) * 0.45;
      if (Math.abs(item.y - ref.y) <= tol) {
        row.push(item);
        placed = true;
        break;
      }
      if (ref.y < item.y - Math.max(ref.fontSize, item.fontSize) * 1.5) {
        break;
      }
    }
    if (!placed) {
      baselineRows.push([item]);
    }
  }

  const spans: TextSpan[] = [];
  for (const row of baselineRows) {
    row.sort((a, b) => a.x - b.x);
    let current: MutableSpan | null = null;

    for (const item of row) {
      const chars = Math.max(1, item.text.length);
      if (!current) {
        current = {
          text: item.text,
          x: item.x,
          endX: item.x + item.width,
          ySum: item.y * chars,
          charCount: chars,
          boldChars: item.isBold ? chars : 0,
          fontSizeWeighted: item.fontSize * chars,
          height: item.height,
          fontName: item.fontName,
          lastHasTrailingSpace: item.hasTrailingSpace,
          lastFontSize: item.fontSize,
        };
        continue;
      }

      // Deduplicate overprinted shadow/fake-bold identical glyphs at the same position.
      if (
        current.text.endsWith(item.text) &&
        Math.abs(item.x + item.width - current.endX) <= 1.8 &&
        item.width <= current.endX - current.x + 1.8
      ) {
        current.boldChars = Math.max(current.boldChars, chars);
        continue;
      }

      const avgFs = (current.lastFontSize + item.fontSize) / 2;
      const gap = item.x - current.endX;
      const maxWordGap = Math.max(avgFs * 1.15, 8.5);

      if (gap < maxWordGap) {
        const minFs = Math.min(current.lastFontSize, item.fontSize);
        const needsSpace =
          current.lastHasTrailingSpace || item.hasLeadingSpace || gap > minFs * 0.18;
        current.text += (needsSpace ? ' ' : '') + item.text;
        current.endX = Math.max(current.endX, item.x + item.width);
        current.ySum += item.y * chars;
        current.charCount += chars;
        if (item.isBold) current.boldChars += chars;
        current.fontSizeWeighted += item.fontSize * chars;
        current.height = Math.max(current.height, item.height);
        current.lastHasTrailingSpace = item.hasTrailingSpace;
        current.lastFontSize = item.fontSize;
      } else {
        spans.push(finalizeSpan(current));
        current = {
          text: item.text,
          x: item.x,
          endX: item.x + item.width,
          ySum: item.y * chars,
          charCount: chars,
          boldChars: item.isBold ? chars : 0,
          fontSizeWeighted: item.fontSize * chars,
          height: item.height,
          fontName: item.fontName,
          lastHasTrailingSpace: item.hasTrailingSpace,
          lastFontSize: item.fontSize,
        };
      }
    }
    if (current) {
      spans.push(finalizeSpan(current));
    }
  }

  spans.sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));
  return spans;
}

function finalizeSpan(m: MutableSpan): TextSpan {
  const y = m.ySum / m.charCount;
  const fontSize = m.fontSizeWeighted / m.charCount;
  return {
    text: m.text.replace(/\s+/g, ' ').trim(),
    x: m.x,
    endX: m.endX,
    y,
    width: Math.max(1, m.endX - m.x),
    height: m.height,
    fontSize,
    fontName: m.fontName,
    isBold: m.boldChars >= m.charCount * 0.6,
  };
}

/** Updates a font-size histogram (0.5pt buckets weighted by non-whitespace character count). */
export function updateFontHistogram(
  histogram: Map<number, number>,
  spans: readonly TextSpan[],
): void {
  for (const span of spans) {
    const weight = span.text.replace(/\s+/g, '').length;
    if (weight === 0) continue;
    const bucket = Math.round(span.fontSize * 2) / 2;
    histogram.set(bucket, (histogram.get(bucket) ?? 0) + weight);
  }
}

/** Computes the character-weighted median body font size across the document. */
export function computeMedianFontSize(histogram: ReadonlyMap<number, number>): number {
  if (histogram.size === 0) return 11;
  const entries = [...histogram.entries()].sort((a, b) => a[0] - b[0]);
  let totalWeight = 0;
  for (const [, count] of entries) totalWeight += count;
  if (totalWeight === 0) return 11;

  const half = totalWeight / 2;
  let cumulative = 0;
  for (const [size, count] of entries) {
    cumulative += count;
    if (cumulative >= half) return size;
  }
  return entries[entries.length - 1]?.[0] ?? 11;
}
