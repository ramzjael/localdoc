import type { MarkdownBlock, TextLine, TextSpan } from '../types.ts';

const LIST_MARKER_CELL_RE =
  /^(?:[•●◦▪▸–—*-]|(?:\d{1,3}|[a-zA-Z]|[ivxlcdmIVXLCDM]{1,5})[.)]|\((?:\d{1,3}|[a-zA-Z])\)|\[\d{1,3}\])$/;

const NUMERIC_CELL_RE =
  /^[+-]?(?:[$€£¥]\s*)?\(?\d[\d,.\s]*(?:[%kKmMbBtTxX]|\s*[$€£¥%])?\)?$/;

export type TableOrLinesSegment =
  | { kind: 'lines'; lines: TextLine[] }
  | { kind: 'table'; table: Extract<MarkdownBlock, { kind: 'table' }> };

export function isListMarkerToken(text: string): boolean {
  return LIST_MARKER_CELL_RE.test(text.trim());
}

function isMultiCellRow(line: TextLine): boolean {
  if (line.cells.length < 2) return false;
  if (line.cells.length === 2 && isListMarkerToken(line.cells[0]?.text ?? '')) {
    return false;
  }
  return true;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function medianAbsDeviation(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  const med = median(values);
  const devs = values.map((v) => Math.abs(v - med));
  return median(devs);
}

interface ColumnCluster {
  minX: number;
  maxX: number;
  lefts: number[];
  rights: number[];
  centers: number[];
  rowIndices: Set<number>;
}

function setsDisjoint(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) return false;
  }
  return true;
}

function clusterDistance(a: ColumnCluster, b: ColumnCluster): number {
  const overlap = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  if (overlap >= 0) {
    return -overlap;
  }
  const leftDiff = Math.abs(median(a.lefts) - median(b.lefts));
  const rightDiff = Math.abs(median(a.rights) - median(b.rights));
  const centerDiff = Math.abs(median(a.centers) - median(b.centers));
  const edgeGap = Math.max(a.minX - b.maxX, b.minX - a.maxX);
  return Math.min(leftDiff, rightDiff, centerDiff, edgeGap);
}

function mergeTwoClusters(target: ColumnCluster, source: ColumnCluster): void {
  target.minX = Math.min(target.minX, source.minX);
  target.maxX = Math.max(target.maxX, source.maxX);
  target.lefts.push(...source.lefts);
  target.rights.push(...source.rights);
  target.centers.push(...source.centers);
  for (const idx of source.rowIndices) {
    target.rowIndices.add(idx);
  }
}

function isClusterWellAligned(cluster: ColumnCluster, tol: number): boolean {
  if (cluster.lefts.length < 2) return false;
  const leftMad = medianAbsDeviation(cluster.lefts);
  const rightMad = medianAbsDeviation(cluster.rights);
  const centerMad = medianAbsDeviation(cluster.centers);
  return Math.min(leftMad, rightMad, centerMad) <= tol;
}

function joinWrappedCell(existing: string, continuation: string): string {
  if (!existing) return continuation;
  if (existing.endsWith('\u00AD')) {
    return existing.slice(0, -1) + continuation;
  }
  if (/\p{L}{2,}[-\u2010]$/u.test(existing) && /^\p{Ll}/u.test(continuation)) {
    return existing.slice(0, -1) + continuation;
  }
  return `${existing} ${continuation}`;
}

function findBestColumnIndex(span: TextSpan, columns: readonly ColumnCluster[]): number {
  let bestIdx = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  const spanCenter = (span.x + span.endX) / 2;

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!;
    const overlap = Math.min(span.endX, col.maxX) - Math.max(span.x, col.minX);
    if (overlap > 0) {
      const score = 1000 + overlap;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
      continue;
    }
    const leftDist = Math.abs(span.x - median(col.lefts));
    const rightDist = Math.abs(span.endX - median(col.rights));
    const centerDist = Math.abs(spanCenter - median(col.centers));
    const dist = Math.min(leftDist, rightDist, centerDist);
    const score = -dist;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Attempts to reconstruct a valid GFM table from a candidate block of lines
 * using constrained X-column clustering and stability checks.
 */
export function tryBuildTable(
  candidateLines: readonly TextLine[],
  medianFontSize: number,
): Extract<MarkdownBlock, { kind: 'table' }> | null {
  const multiRows = candidateLines.filter(isMultiCellRow);
  if (multiRows.length < 2) return null;

  const alignTol = Math.max(12, medianFontSize * 1.25);
  const clusters: ColumnCluster[] = [];

  for (let r = 0; r < multiRows.length; r++) {
    const row = multiRows[r]!;
    for (const cell of row.cells) {
      clusters.push({
        minX: cell.x,
        maxX: cell.endX,
        lefts: [cell.x],
        rights: [cell.endX],
        centers: [(cell.x + cell.endX) / 2],
        rowIndices: new Set([r]),
      });
    }
  }

  // Constrained agglomerative clustering: merge closest X-aligned cells from distinct rows.
  let merged = true;
  while (merged && clusters.length > 1) {
    merged = false;
    let bestI = -1;
    let bestJ = -1;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const cA = clusters[i]!;
        const cB = clusters[j]!;
        if (!setsDisjoint(cA.rowIndices, cB.rowIndices)) continue;
        const d = clusterDistance(cA, cB);
        if (d < bestDist) {
          bestDist = d;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI !== -1 && bestJ !== -1 && bestDist <= alignTol) {
      mergeTwoClusters(clusters[bestI]!, clusters[bestJ]!);
      clusters.splice(bestJ, 1);
      merged = true;
    }
  }

  // Sort columns left-to-right.
  clusters.sort((a, b) => median(a.lefts) - median(b.lefts));

  // Keep columns that appear in >= 2 rows, or legitimate header/sparse columns that don't overlap neighbors.
  const totalMultiCells = multiRows.reduce((acc, r) => acc + r.cells.length, 0);
  const stableClusters = clusters.filter(
    (c) => c.rowIndices.size >= 2 && isClusterWellAligned(c, alignTol),
  );

  if (stableClusters.length < 2) return null;

  const cellsInStable = stableClusters.reduce((acc, c) => acc + c.rowIndices.size, 0);
  if (cellsInStable < totalMultiCells * 0.65) {
    return null;
  }

  // Keep active columns (prune isolated 1-row stray noise only if there are already enough columns).
  const activeColumns =
    clusters.length <= 12
      ? clusters.filter(
          (c) =>
            c.rowIndices.size >= 2 ||
            (multiRows[0] !== undefined && c.rowIndices.has(0) && multiRows.length <= 4),
        )
      : stableClusters;

  if (activeColumns.length < 2 || activeColumns.length > 16) {
    return null;
  }

  // Extra guard for 2-column tables so accidental prose splits are never accepted.
  if (activeColumns.length === 2) {
    const col0 = activeColumns[0]!;
    const col1 = activeColumns[1]!;
    const minRequired = Math.max(2, Math.ceil(multiRows.length * 0.7));
    if (
      col0.rowIndices.size < minRequired ||
      col1.rowIndices.size < minRequired ||
      !isClusterWellAligned(col0, alignTol * 0.85) ||
      !isClusterWellAligned(col1, alignTol * 0.85)
    ) {
      return null;
    }
    // Check horizontal separation between column 0 and column 1.
    if (median(col1.lefts) - median(col0.lefts) < medianFontSize * 2) {
      return null;
    }
  }

  const colCount = activeColumns.length;
  const gridRows: Array<{ cells: string[]; y: number; fontSize: number }> = [];

  for (const line of candidateLines) {
    if (line.cells.length === 1 && gridRows.length > 0) {
      const onlyCell = line.cells[0]!;
      const prevRow = gridRows[gridRows.length - 1]!;
      if (line.y - prevRow.y <= Math.max(line.fontSize, prevRow.fontSize) * 1.65) {
        const colIdx = findBestColumnIndex(onlyCell, activeColumns);
        prevRow.cells[colIdx] = joinWrappedCell(prevRow.cells[colIdx] ?? '', onlyCell.text);
        prevRow.y = line.y;
        continue;
      }
    }

    const rowValues = Array.from({ length: colCount }, () => '');
    for (const cell of line.cells) {
      const colIdx = findBestColumnIndex(cell, activeColumns);
      const prev = rowValues[colIdx] ?? '';
      rowValues[colIdx] = prev ? `${prev} ${cell.text}` : cell.text;
    }
    if (rowValues.some((v) => v.trim().length > 0)) {
      gridRows.push({ cells: rowValues, y: line.y, fontSize: line.fontSize });
    }
  }

  if (gridRows.length < 2) return null;

  // Prune any column that ended up completely empty across all rows.
  const nonEmptyColIndices: number[] = [];
  for (let c = 0; c < colCount; c++) {
    if (gridRows.some((r) => (r.cells[c] ?? '').trim().length > 0)) {
      nonEmptyColIndices.push(c);
    }
  }
  if (nonEmptyColIndices.length < 2) return null;

  const projected = gridRows.map((r) => nonEmptyColIndices.map((c) => (r.cells[c] ?? '').trim()));
  const headers = projected[0]!;
  const bodyRows = projected.slice(1);
  if (bodyRows.length === 0) return null;

  const alignments: Array<'left' | 'right'> = nonEmptyColIndices.map((_, idx) => {
    let nonEmpty = 0;
    let numeric = 0;
    for (const row of bodyRows) {
      const val = row[idx] ?? '';
      if (!val) continue;
      nonEmpty++;
      if (NUMERIC_CELL_RE.test(val)) numeric++;
    }
    return nonEmpty > 0 && numeric >= Math.ceil(nonEmpty * 0.7) ? 'right' : 'left';
  });

  return {
    kind: 'table',
    headers,
    alignments,
    rows: bodyRows,
  };
}

/**
 * Partitions a sequence of visual lines within a column/region into interleaved
 * prose/heading/list line runs and reconstructed GFM tables.
 */
export function segmentTablesAndLines(
  lines: readonly TextLine[],
  medianFontSize: number,
): TableOrLinesSegment[] {
  if (lines.length === 0) return [];

  const result: TableOrLinesSegment[] = [];
  let proseBuffer: TextLine[] = [];

  const flushProse = () => {
    if (proseBuffer.length > 0) {
      result.push({ kind: 'lines', lines: proseBuffer });
      proseBuffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!isMultiCellRow(line) || line.fontSize > medianFontSize * 1.35) {
      proseBuffer.push(line);
      i++;
      continue;
    }

    // Collect contiguous candidate table lines.
    const candidate: TextLine[] = [line];
    let j = i + 1;
    while (j < lines.length) {
      const curr = lines[j]!;
      const prev = candidate[candidate.length - 1]!;
      const dy = curr.y - prev.y;
      const maxRowGap = Math.max(curr.fontSize, prev.fontSize, medianFontSize) * 3.1;
      if (dy > maxRowGap || curr.fontSize > medianFontSize * 1.3) {
        break;
      }

      if (isMultiCellRow(curr)) {
        candidate.push(curr);
        j++;
        continue;
      }

      // Allow single-cell wrapped continuation inside a table if followed by another multi-cell row
      // or tightly coupled to the previous multi-cell row without starting a bullet/heading.
      const next = lines[j + 1];
      const tightContinuation =
        curr.cells.length === 1 &&
        !isListMarkerToken(curr.cells[0]?.text ?? '') &&
        !/^[•●◦▪▸*-]\s/.test(curr.text) &&
        dy <= Math.max(curr.fontSize, prev.fontSize) * 1.65 &&
        next !== undefined &&
        isMultiCellRow(next) &&
        next.y - curr.y <= Math.max(next.fontSize, curr.fontSize) * 2.2;

      if (tightContinuation) {
        candidate.push(curr);
        j++;
        continue;
      }

      break;
    }

    const table = candidate.length >= 2 ? tryBuildTable(candidate, medianFontSize) : null;
    if (table) {
      flushProse();
      result.push({ kind: 'table', table });
      i = j;
    } else {
      proseBuffer.push(line);
      i++;
    }
  }

  flushProse();
  return result;
}
