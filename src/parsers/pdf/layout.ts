import type { CompactPageData, MarkdownBlock, TextLine, TextSpan } from '../types.ts';
import { isListMarkerToken, segmentTablesAndLines, tryBuildTable } from './tables.ts';

const UNORDERED_LIST_RE = /^(?:[•●◦▪▸*-]|[–—](?=\s))\s+(.+)$/;
const ORDERED_LIST_RE = /^(\d{1,3})[.)]\s+(.+)$/;
const SUBSECTION_HEADING_RE = /^(\d+(?:\.\d+)+)\.?\s+(.+)$/;

const COMPOUND_HYPHEN_PREFIXES = new Set([
  'anti',
  'client',
  'co',
  'cross',
  'double',
  'end-to',
  'fine',
  'first',
  'four',
  'full',
  'high',
  'inter',
  'large',
  'long',
  'low',
  'meta',
  'mid',
  'multi',
  'near',
  'non',
  'off',
  'on',
  'one',
  'open',
  'over',
  'post',
  'pre',
  'quasi',
  'real',
  're',
  'second',
  'self',
  'semi',
  'server',
  'short',
  'single',
  'small',
  'state-of-the',
  'sub',
  'third',
  'three',
  'two',
  'ultra',
  'under',
  'up-to',
  'user',
  'well',
  'wide',
  'zero',
]);

/** Groups horizontal spans within a single column/region into top-to-bottom visual lines. */
export function groupSpansIntoLines(spans: readonly TextSpan[]): TextLine[] {
  if (spans.length === 0) return [];

  const sorted = [...spans].sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));
  const groups: TextSpan[][] = [];

  for (const span of sorted) {
    let attached = false;
    for (let i = groups.length - 1; i >= Math.max(0, groups.length - 4); i--) {
      const grp = groups[i]!;
      const ref = grp[0]!;
      const tol = Math.min(ref.fontSize, span.fontSize) * 0.45;
      if (Math.abs(span.y - ref.y) <= tol) {
        grp.push(span);
        attached = true;
        break;
      }
      if (ref.y < span.y - Math.max(ref.fontSize, span.fontSize) * 1.4) {
        break;
      }
    }
    if (!attached) {
      groups.push([span]);
    }
  }

  const lines: TextLine[] = [];
  for (const grp of groups) {
    grp.sort((a, b) => a.x - b.x);
    // Merge cells that accidentally remained very close (< 1.1 * fontSize) within the same region.
    const mergedCells: TextSpan[] = [];
    for (const cell of grp) {
      const prev = mergedCells[mergedCells.length - 1];
      if (prev && cell.x - prev.endX < Math.max(Math.min(prev.fontSize, cell.fontSize) * 1.1, 8)) {
        const gap = cell.x - prev.endX;
        const space = gap > Math.min(prev.fontSize, cell.fontSize) * 0.15 ? ' ' : '';
        const totalChars = prev.text.length + cell.text.length;
        prev.fontSize =
          totalChars > 0
            ? (prev.fontSize * prev.text.length + cell.fontSize * cell.text.length) / totalChars
            : prev.fontSize;
        prev.isBold = prev.isBold && cell.isBold;
        prev.text = `${prev.text}${space}${cell.text}`.replace(/\s+/g, ' ').trim();
        prev.endX = Math.max(prev.endX, cell.endX);
        prev.width = prev.endX - prev.x;
        prev.height = Math.max(prev.height, cell.height);
      } else {
        mergedCells.push({ ...cell });
      }
    }

    const first = mergedCells[0]!;
    const last = mergedCells[mergedCells.length - 1]!;
    let totalChars = 0;
    let weightedFs = 0;
    let weightedY = 0;
    let boldChars = 0;
    let maxHeight = 0;

    for (const c of mergedCells) {
      const len = Math.max(1, c.text.length);
      totalChars += len;
      weightedFs += c.fontSize * len;
      weightedY += c.y * len;
      if (c.isBold) boldChars += len;
      if (c.height > maxHeight) maxHeight = c.height;
    }

    lines.push({
      text: mergedCells.map((c) => c.text).join(' ').trim(),
      x: first.x,
      endX: last.endX,
      y: weightedY / totalChars,
      width: Math.max(1, last.endX - first.x),
      height: maxHeight,
      fontSize: weightedFs / totalChars,
      fontName: first.fontName,
      isBold: boldChars >= totalChars * 0.65,
      cells: mergedCells,
    });
  }

  lines.sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));
  return lines;
}

interface HorizontalSlice {
  minY: number;
  maxY: number;
  spans: TextSpan[];
}

function buildHorizontalSlices(spans: readonly TextSpan[]): HorizontalSlice[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));
  const slices: HorizontalSlice[] = [];

  for (const span of sorted) {
    const last = slices[slices.length - 1];
    if (last && span.y - last.maxY <= span.fontSize * 0.55) {
      last.spans.push(span);
      last.maxY = Math.max(last.maxY, span.y);
    } else {
      slices.push({ minY: span.y, maxY: span.y, spans: [span] });
    }
  }
  for (const sl of slices) {
    sl.spans.sort((a, b) => a.x - b.x);
  }
  return slices;
}

function findCentralGutter(
  slices: readonly HorizontalSlice[],
  pageWidth: number,
  medianFontSize: number,
): { left: number; right: number; center: number } | null {
  if (pageWidth <= 0 || slices.length < 3) return null;

  const zoneStart = Math.floor(pageWidth * 0.33);
  const zoneEnd = Math.ceil(pageWidth * 0.67);
  if (zoneEnd <= zoneStart + 10) return null;

  // Probe slices that have content on both left and right halves without full-width spanning lines.
  const twoSidedSlices = slices.filter((sl) => {
    if (sl.spans.length !== 2) return false;
    const first = sl.spans[0]!;
    const second = sl.spans[1]!;
    return (
      first.width < pageWidth * 0.5 &&
      second.width < pageWidth * 0.5 &&
      first.endX <= pageWidth * 0.58 &&
      second.x >= pageWidth * 0.42
    );
  });

  if (twoSidedSlices.length < 3) return null;

  const midPage = pageWidth / 2;
  const widthPts = zoneEnd - zoneStart + 1;
  const occupancy = new Uint16Array(widthPts);

  for (const sl of twoSidedSlices) {
    for (const span of sl.spans) {
      const s = Math.max(zoneStart, Math.floor(span.x));
      const e = Math.min(zoneEnd, Math.ceil(span.endX));
      for (let x = s; x <= e; x++) {
        const idx = x - zoneStart;
        occupancy[idx] = (occupancy[idx] ?? 0) + 1;
      }
    }
  }

  // Find widest zero-occupancy gap inside [0.33*W, 0.67*W], breaking ties by closeness to page center.
  let bestStart = -1;
  let bestEnd = -1;
  let bestScore = -1;

  let curStart = -1;
  const considerGap = (startIdx: number, endIdx: number) => {
    const gLeft = zoneStart + startIdx;
    const gRight = zoneStart + endIdx;
    const gapWidth = gRight - gLeft;
    const centerDist = Math.abs((gLeft + gRight) / 2 - midPage);
    const score = gapWidth - centerDist * 0.08;
    if (gapWidth >= Math.max(8, medianFontSize * 0.75) && score > bestScore) {
      const hasLeft = twoSidedSlices.some((sl) => sl.spans[0]!.endX <= gLeft + 2);
      const hasRight = twoSidedSlices.some((sl) => sl.spans[1]!.x >= gRight - 2);
      if (hasLeft && hasRight) {
        bestScore = score;
        bestStart = gLeft;
        bestEnd = gRight;
      }
    }
  };

  for (let i = 0; i < widthPts; i++) {
    if ((occupancy[i] ?? 0) === 0) {
      if (curStart === -1) curStart = i;
    } else if (curStart !== -1) {
      considerGap(curStart, i - 1);
      curStart = -1;
    }
  }
  if (curStart !== -1) {
    considerGap(curStart, widthPts - 1);
  }

  if (bestStart === -1 || bestEnd === -1) return null;

  return {
    left: bestStart,
    right: bestEnd,
    center: (bestStart + bestEnd) / 2,
  };
}

function percentile75(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
  return sorted[idx] ?? 0;
}

function isGenuineTwoColumnBand(
  bandSpans: readonly TextSpan[],
  gutterCenter: number,
  pageWidth: number,
  medianFontSize: number,
): { leftLines: TextLine[]; rightLines: TextLine[] } | null {
  const leftSpans: TextSpan[] = [];
  const rightSpans: TextSpan[] = [];

  for (const s of bandSpans) {
    if ((s.x + s.endX) / 2 < gutterCenter) {
      leftSpans.push(s);
    } else {
      rightSpans.push(s);
    }
  }

  const leftLines = groupSpansIntoLines(leftSpans);
  const rightLines = groupSpansIntoLines(rightSpans);

  if (leftLines.length < 2 || rightLines.length < 2 || leftLines.length + rightLines.length < 5) {
    return null;
  }

  // Both columns must have substantial prose-like width (prevents 2-column Key | $Value tables).
  const leftP75 = percentile75(leftLines.map((l) => l.width));
  const rightP75 = percentile75(rightLines.map((l) => l.width));
  if (leftP75 < pageWidth * 0.21 || rightP75 < pageWidth * 0.21) {
    return null;
  }

  // Guard against wide >= 3-column tables whose middle column gap happens to sit near page center.
  const combinedLines = groupSpansIntoLines(bandSpans);
  const multiColLines = combinedLines.filter((l) => l.cells.length >= 3).length;
  if (multiColLines >= Math.max(2, Math.ceil(combinedLines.length * 0.5))) {
    const asTable = tryBuildTable(combinedLines, medianFontSize);
    if (asTable && asTable.headers.length >= 3) {
      return null;
    }
  }

  // Require prose-like single-span lines in at least one column (distinguishes 2-col prose from grids).
  const allColLines = [...leftLines, ...rightLines];
  const proseLikeCount = allColLines.filter(
    (l) => l.cells.length === 1 && l.width >= pageWidth * 0.2 && l.text.length >= 22,
  ).length;
  if (proseLikeCount < Math.max(2, Math.floor(allColLines.length * 0.35))) {
    return null;
  }

  return { leftLines, rightLines };
}

/**
 * Segments a page into ordered reading regions (preserving full-width titles/abstracts/tables
 * while reading genuine two-column bands left-column-first, then right-column).
 */
export function segmentPageIntoOrderedLineRegions(
  spans: readonly TextSpan[],
  pageWidth: number,
  medianFontSize: number,
): TextLine[][] {
  if (spans.length === 0) return [];

  const slices = buildHorizontalSlices(spans);
  const gutter = findCentralGutter(slices, pageWidth, medianFontSize);
  if (!gutter) {
    return [groupSpansIntoLines(spans)];
  }

  type BandKind = 'spanning' | 'columnar';
  const classifySlice = (sl: HorizontalSlice): BandKind => {
    const crossesGutter = sl.spans.some(
      (s) => s.x < gutter.right - 2 && s.endX > gutter.left + 2,
    );
    if (crossesGutter) return 'spanning';

    // A row with 3+ separated cells spanning across both sides of the gutter is a multi-column table row.
    if (sl.spans.length >= 3) {
      const hasLeft = sl.spans.some((s) => s.endX <= gutter.left + 2);
      const hasRight = sl.spans.some((s) => s.x >= gutter.right - 2);
      if (hasLeft && hasRight) return 'spanning';
    }
    return 'columnar';
  };

  const rawKinds: BandKind[] = slices.map(classifySlice);
  // Keep a single-span section heading attached to an immediately following spanning table/section.
  for (let i = 0; i < slices.length - 1; i++) {
    const sl = slices[i]!;
    if (
      rawKinds[i] === 'columnar' &&
      rawKinds[i + 1] === 'spanning' &&
      sl.spans.length === 1 &&
      sl.spans[0]!.fontSize >= medianFontSize * 1.2
    ) {
      rawKinds[i] = 'spanning';
    }
  }

  const bands: Array<{ kind: BandKind; spans: TextSpan[]; maxY: number }> = [];
  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i]!;
    const kind = rawKinds[i]!;
    const prev = bands[bands.length - 1];
    const largeVerticalBreak = prev !== undefined && slice.minY - prev.maxY > medianFontSize * 2.6;

    if (prev && prev.kind === kind && !largeVerticalBreak) {
      prev.spans.push(...slice.spans);
      prev.maxY = Math.max(prev.maxY, slice.maxY);
    } else {
      bands.push({ kind, spans: [...slice.spans], maxY: slice.maxY });
    }
  }

  const regions: TextLine[][] = [];
  for (const band of bands) {
    if (band.kind === 'columnar') {
      const twoCol = isGenuineTwoColumnBand(band.spans, gutter.center, pageWidth, medianFontSize);
      if (twoCol) {
        regions.push(twoCol.leftLines, twoCol.rightLines);
        continue;
      }
    }
    regions.push(groupSpansIntoLines(band.spans));
  }

  return regions.filter((r) => r.length > 0);
}

/** Joins consecutive wrapped lines in a paragraph or list item, resolving end-of-line hyphenation. */
export function joinLinesWithDehyphenation(lines: readonly string[]): string {
  if (lines.length === 0) return '';
  let acc = lines[0]!.trim();

  for (let i = 1; i < lines.length; i++) {
    const next = lines[i]!.trim();
    if (!next) continue;
    acc = joinTwoStringsDehyphenated(acc, next);
  }
  return acc;
}

export function joinTwoStringsDehyphenated(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;

  // Soft hyphen (U+00AD) is unconditionally a line-wrap artifact.
  if (left.endsWith('\u00AD')) {
    return left.slice(0, -1) + right;
  }

  // Match word ending with a hyphen (at least 2 letters before the hyphen).
  const hyphenMatch = /(\b[\p{L}-]*\p{L}{2,})[-\u2010]$/u.exec(left);
  if (hyphenMatch) {
    const prefixWord = (hyphenMatch[1] ?? '').toLowerCase();
    if (/^\p{Ll}/u.test(right)) {
      if (COMPOUND_HYPHEN_PREFIXES.has(prefixWord)) {
        return `${left.slice(0, -1)}-${right}`;
      }
      return left.slice(0, -1) + right;
    }
    if (/^[\p{Lu}\d]/u.test(right)) {
      return `${left.slice(0, -1)}-${right}`;
    }
  }

  return `${left} ${right}`;
}

/** Infers Markdown heading level (1-4) relative to the document's median body font size. */
export function inferHeadingLevel(
  line: TextLine,
  medianFontSize: number,
  isVerticallyIsolated: boolean,
): 1 | 2 | 3 | 4 | null {
  const text = line.text.trim();
  // Never promote empty lines, long paragraphs/legal notices (> 110 chars), or lines ending in a period.
  if (text.length === 0 || text.length > 110 || text.endsWith('.')) return null;
  if (!/\p{L}/u.test(text)) return null;
  if (UNORDERED_LIST_RE.test(text)) return null;
  if (isListMarkerToken(text)) return null;
  // Sentences ending in comma/semicolon are prose fragments, not standalone headings.
  if (/[,;]$/.test(text)) return null;

  const ratio = line.fontSize / Math.max(1, medianFontSize);

  // Standalone short bold numbered subsections (e.g. "3.1 ...", "3.2.1 ...", "6.2 ...").
  const subMatch = SUBSECTION_HEADING_RE.exec(text);
  if (
    subMatch &&
    line.isBold &&
    text.length < 90 &&
    ratio >= 0.9 &&
    /\p{L}/u.test(subMatch[2] ?? '')
  ) {
    if (ratio >= 1.55) return 1;
    if (ratio >= 1.25) return 2;
    const depth = (subMatch[1] ?? '').split('.').length;
    return depth >= 3 ? 4 : 3;
  }

  if (ratio >= 1.55) return 1;
  if (ratio >= 1.25) return 2;
  if (ratio >= 1.1) return 3;
  if (ratio >= 1.04 && line.isBold) return 3;

  // Academic/report section headers at ~1.0x body size printed in bold on an isolated short line.
  if (line.isBold && isVerticallyIsolated && ratio >= 0.98 && text.length < 90) {
    return 3;
  }

  return null;
}

function computeTypicalLeading(lines: readonly TextLine[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const dy = lines[i]!.y - lines[i - 1]!.y;
    const fs = lines[i - 1]!.fontSize;
    if (dy >= fs * 0.9 && dy <= fs * 1.75) {
      diffs.push(dy);
    }
  }
  if (diffs.length === 0) {
    return (lines[0]?.fontSize ?? 11) * 1.25;
  }
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)] ?? 13;
}

function reconstructProseLines(
  lines: readonly TextLine[],
  medianFontSize: number,
): MarkdownBlock[] {
  if (lines.length === 0) return [];

  const blocks: MarkdownBlock[] = [];
  const typicalLeading = computeTypicalLeading(lines);
  const regionMaxWidth = percentile75(lines.map((l) => l.width));

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const prevLine = i > 0 ? lines[i - 1] : undefined;
    const nextLine = i + 1 < lines.length ? lines[i + 1] : undefined;

    const gapBefore = prevLine ? line.y - prevLine.y : Number.POSITIVE_INFINITY;
    const gapAfter = nextLine ? nextLine.y - line.y : Number.POSITIVE_INFINITY;
    const isIsolated =
      gapBefore > line.fontSize * 1.3 &&
      (gapAfter > line.fontSize * 1.2 || nextLine === undefined);

    const headingLevel = inferHeadingLevel(line, medianFontSize, isIsolated);
    if (headingLevel !== null) {
      const headingParts = [line.text];
      let j = i + 1;
      while (j < lines.length) {
        const cand = lines[j]!;
        const prev = lines[j - 1]!;
        const dy = cand.y - prev.y;
        const candText = cand.text.trim();
        if (
          Math.abs(cand.fontSize - line.fontSize) <= 0.35 &&
          cand.isBold === line.isBold &&
          dy <= Math.max(typicalLeading * 1.35, line.fontSize * 1.55) &&
          !UNORDERED_LIST_RE.test(candText) &&
          !ORDERED_LIST_RE.test(candText) &&
          !SUBSECTION_HEADING_RE.test(candText)
        ) {
          headingParts.push(cand.text);
          j++;
        } else {
          break;
        }
      }
      const mergedHeading = joinLinesWithDehyphenation(headingParts).trim();
      if (mergedHeading.length <= 110 && !mergedHeading.endsWith('.')) {
        blocks.push({
          kind: 'heading',
          level: headingLevel,
          text: mergedHeading,
        });
        i = j;
        continue;
      }
    }

    // Check unordered or ordered list items.
    const ulMatch = UNORDERED_LIST_RE.exec(line.text);
    const olMatch = ulMatch ? null : ORDERED_LIST_RE.exec(line.text);
    if (ulMatch || olMatch) {
      const ordered = olMatch !== null;
      const items: string[] = [];
      let j = i;

      while (j < lines.length) {
        const cur = lines[j]!;
        const curHeading = inferHeadingLevel(cur, medianFontSize, false);
        if (curHeading !== null) break;

        const mUl = UNORDERED_LIST_RE.exec(cur.text);
        const mOl = mUl ? null : ORDERED_LIST_RE.exec(cur.text);
        if ((ordered && !mOl) || (!ordered && !mUl)) {
          break;
        }

        const itemLines = [(ordered ? mOl?.[2] : mUl?.[1]) ?? cur.text];
        let k = j + 1;
        while (k < lines.length) {
          const cont = lines[k]!;
          const prev = lines[k - 1]!;
          const dy = cont.y - prev.y;
          if (
            dy > Math.max(typicalLeading * 1.35, prev.fontSize * 1.6) ||
            UNORDERED_LIST_RE.test(cont.text) ||
            ORDERED_LIST_RE.test(cont.text) ||
            inferHeadingLevel(cont, medianFontSize, false) !== null ||
            cont.x < cur.x - cur.fontSize * 0.8
          ) {
            break;
          }
          itemLines.push(cont.text);
          k++;
        }

        items.push(joinLinesWithDehyphenation(itemLines));
        if (k < lines.length) {
          const nextItemGap = lines[k]!.y - lines[k - 1]!.y;
          if (nextItemGap > Math.max(typicalLeading * 1.8, cur.fontSize * 2.2)) {
            j = k;
            break;
          }
        }
        j = k;
      }

      blocks.push({ kind: 'list', ordered, items });
      i = j;
      continue;
    }

    // Regular paragraph accumulation.
    const paraLines: string[] = [line.text];
    let j = i + 1;
    while (j < lines.length) {
      const curr = lines[j]!;
      const prev = lines[j - 1]!;
      const dy = curr.y - prev.y;

      const nextAfterCurr = j + 1 < lines.length ? lines[j + 1] : undefined;
      const currIsolated =
        dy > curr.fontSize * 1.3 &&
        (nextAfterCurr === undefined || nextAfterCurr.y - curr.y > curr.fontSize * 1.2);

      if (
        inferHeadingLevel(curr, medianFontSize, currIsolated) !== null ||
        UNORDERED_LIST_RE.test(curr.text) ||
        ORDERED_LIST_RE.test(curr.text)
      ) {
        break;
      }

      // Paragraph break by vertical spacing.
      if (dy > Math.max(typicalLeading * 1.38, prev.fontSize * 1.65)) {
        break;
      }

      // Paragraph break by font size shift.
      if (Math.abs(curr.fontSize - prev.fontSize) > 1.5) {
        break;
      }

      // Paragraph break by LaTeX/academic first-line indentation after a sentence-ending short line.
      const prevEndedShort =
        regionMaxWidth > 0 &&
        prev.width < regionMaxWidth * 0.78 &&
        /[.!?:"”)\]]$/.test(prev.text.trim());
      const currIndented = curr.x - prev.x >= curr.fontSize * 0.95;
      if (prevEndedShort && currIndented) {
        break;
      }

      paraLines.push(curr.text);
      j++;
    }

    blocks.push({
      kind: 'paragraph',
      text: joinLinesWithDehyphenation(paraLines),
    });
    i = j;
  }

  return blocks;
}

/** Reconstructs semantic Markdown blocks for a single filtered page. */
export function reconstructPageBlocks(
  page: CompactPageData,
  filteredSpans: readonly TextSpan[],
  medianFontSize: number,
): MarkdownBlock[] {
  if (filteredSpans.length === 0) return [];

  const regions = segmentPageIntoOrderedLineRegions(
    filteredSpans,
    page.pageWidth,
    medianFontSize,
  );
  const blocks: MarkdownBlock[] = [];

  for (const regionLines of regions) {
    const segments = segmentTablesAndLines(regionLines, medianFontSize);
    for (const seg of segments) {
      if (seg.kind === 'table') {
        blocks.push(seg.table);
      } else {
        blocks.push(...reconstructProseLines(seg.lines, medianFontSize));
      }
    }
  }

  return blocks;
}
