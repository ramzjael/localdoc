import type {
  CompactPageData,
  MarkdownBlock,
  PdfRawTextContent,
  PdfViewportGeometry,
} from '../types.ts';
import {
  computeMedianFontSize,
  extractPageGeometry,
  updateFontHistogram,
} from './extract.ts';
import {
  detectRepeatedMarginSignatures,
  filterPageMarginSpans,
} from './headers.ts';
import {
  joinTwoStringsDehyphenated,
  reconstructPageBlocks,
} from './layout.ts';

function escapeTableCell(cell: string): string {
  return cell.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function renderTableBlock(block: Extract<MarkdownBlock, { kind: 'table' }>): string {
  const colCount = block.headers.length;
  if (colCount === 0) return '';

  const headerCells = block.headers.map(escapeTableCell);
  const separatorCells = Array.from({ length: colCount }, (_, i) =>
    block.alignments[i] === 'right' ? '---:' : '---',
  );

  const lines: string[] = [
    `| ${headerCells.join(' | ')} |`,
    `| ${separatorCells.join(' | ')} |`,
  ];

  for (const row of block.rows) {
    const cells = Array.from({ length: colCount }, (_, i) => escapeTableCell(row[i] ?? ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }

  return lines.join('\n');
}

/** Merges paragraphs broken mid-sentence or mid-word across column or page transitions. */
export function mergeCrossBoundaryBlocks(blocks: readonly MarkdownBlock[]): MarkdownBlock[] {
  if (blocks.length === 0) return [];
  const merged: MarkdownBlock[] = [];

  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.kind === 'paragraph' &&
      block.kind === 'paragraph' &&
      (/[\p{L}][-\u2010\u00AD]$/u.test(prev.text) ||
        (!/[.!?:"”)\]]$/.test(prev.text.trim()) && /^\p{Ll}/u.test(block.text.trim())))
    ) {
      merged[merged.length - 1] = {
        kind: 'paragraph',
        text: joinTwoStringsDehyphenated(prev.text, block.text),
      };
      continue;
    }
    merged.push(block);
  }

  return merged;
}

/** Serializes semantic blocks into clean, token-efficient GitHub Flavored Markdown. */
export function serializeBlocksToMarkdown(blocks: readonly MarkdownBlock[]): string {
  const sections: string[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case 'heading': {
        const hashes = '#'.repeat(block.level);
        sections.push(`${hashes} ${block.text.trim()}`);
        break;
      }
      case 'paragraph': {
        const text = block.text.trim();
        if (text) sections.push(text);
        break;
      }
      case 'list': {
        const lines = block.items
          .map((item, idx) => (block.ordered ? `${idx + 1}. ${item.trim()}` : `- ${item.trim()}`))
          .filter((l) => l.length > 2);
        if (lines.length > 0) sections.push(lines.join('\n'));
        break;
      }
      case 'table': {
        const rendered = renderTableBlock(block);
        if (rendered) sections.push(rendered);
        break;
      }
    }
  }

  return sections.join('\n\n').trim();
}

/** Reconstructs clean GFM Markdown from compact per-page span data across a document. */
export function reconstructPagesToMarkdown(
  pages: readonly CompactPageData[],
  totalPages: number = pages.length,
  existingHistogram?: ReadonlyMap<number, number>,
): string {
  if (pages.length === 0) return '';

  let histogram: ReadonlyMap<number, number>;
  if (existingHistogram && existingHistogram.size > 0) {
    histogram = existingHistogram;
  } else {
    const computed = new Map<number, number>();
    for (const page of pages) {
      updateFontHistogram(computed, page.spans);
    }
    histogram = computed;
  }

  const medianFontSize = computeMedianFontSize(histogram);
  const marginFilter = detectRepeatedMarginSignatures(pages, totalPages);

  const allBlocks: MarkdownBlock[] = [];
  for (const page of pages) {
    const cleanSpans = filterPageMarginSpans(page, marginFilter);
    const pageBlocks = reconstructPageBlocks(page, cleanSpans, medianFontSize);
    allBlocks.push(...pageBlocks);
  }

  const unified = mergeCrossBoundaryBlocks(allBlocks);
  return serializeBlocksToMarkdown(unified);
}

export interface PdfReconstructionResult {
  markdown: string;
  rawText: string;
  pagesWithText: number;
  medianFontSize: number;
}

export interface PdfDocumentReconstructor {
  addPage(
    content: PdfRawTextContent,
    viewport: PdfViewportGeometry,
    pageNumber: number,
  ): void;
  getPreviewMarkdown(): string;
  finalize(): PdfReconstructionResult;
}

/**
 * Incremental PDF-to-Markdown accumulator designed for batched processing (10-20 pages/batch).
 * Discards raw pdf.js items immediately per page and retains only compact baseline spans.
 */
export function createPdfReconstructor(totalPages: number): PdfDocumentReconstructor {
  const pages: CompactPageData[] = [];
  const rawPages: string[] = [];
  const fontHistogram = new Map<number, number>();
  let pagesWithText = 0;

  return {
    addPage(content, viewport, pageNumber) {
      const { page, rawText } = extractPageGeometry(content, viewport, pageNumber);
      pages.push(page);
      if (rawText.trim().length > 0) {
        rawPages.push(rawText);
      }
      if (page.hasText) {
        pagesWithText++;
      }
      updateFontHistogram(fontHistogram, page.spans);
    },

    getPreviewMarkdown() {
      // During streaming batches on very large PDFs, preview the most recent 60 pages quickly
      // or full document so far when <= 60 pages so batch progress stays instantaneous.
      if (pages.length <= 60) {
        return reconstructPagesToMarkdown(pages, totalPages, fontHistogram);
      }
      const previewSlice = pages.slice(0, 60);
      return reconstructPagesToMarkdown(previewSlice, totalPages, fontHistogram);
    },

    finalize() {
      const markdown = reconstructPagesToMarkdown(pages, totalPages, fontHistogram);
      const rawText = rawPages.join('\n\n');
      const medianFontSize = computeMedianFontSize(fontHistogram);
      const finalPagesWithText = pagesWithText;
      // Release intermediate page spans and raw page slices before BPE tokenization runs.
      pages.length = 0;
      rawPages.length = 0;
      fontHistogram.clear();
      return {
        markdown,
        rawText,
        pagesWithText: finalPagesWithText,
        medianFontSize,
      };
    },
  };
}
