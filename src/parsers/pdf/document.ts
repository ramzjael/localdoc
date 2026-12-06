import type { PdfRawTextContent, PdfViewportGeometry } from '../types.ts';
import {
  createPdfReconstructor,
  type PdfDocumentReconstructor,
  type PdfReconstructionResult,
} from './toMarkdown.ts';

/**
 * Minimal structural shape of a pdf.js `PDFPageProxy`, decoupled from `pdfjs-dist` imports so
 * this driver runs unchanged with the browser build (Web Worker) and the legacy build (Node CLI).
 */
export interface PdfPageLike {
  getViewport(params: { scale: number }): PdfViewportGeometry;
  getTextContent(): Promise<PdfRawTextContent>;
  cleanup(): unknown;
}

/** Minimal structural shape of a pdf.js `PDFDocumentProxy`. */
export interface PdfDocumentLike {
  readonly numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  cleanup(): Promise<unknown>;
}

export interface PdfBatchProgress {
  /** Last page number processed so far (1-based, inclusive). */
  done: number;
  total: number;
  /** Live reconstructor, e.g. to compute a preview of the Markdown produced so far. */
  reconstructor: PdfDocumentReconstructor;
}

export interface PdfDocumentExtractionOptions {
  /** Pages per batch (AGENTS.md rule 5: 10-20). */
  batchSize: number;
  /** Polled before every page; returning true aborts extraction. */
  isCancelled?: () => boolean;
  /** Invoked after every batch once page resources have been released. */
  onBatch?: (progress: PdfBatchProgress) => void | Promise<void>;
}

export type PdfDocumentExtractionOutcome =
  | { status: 'cancelled' }
  | { status: 'done'; numPages: number; result: PdfReconstructionResult };

/**
 * Batched PDF-to-Markdown driver shared by the browser Web Worker and the Node.js CLI.
 * Reads text content page by page, releases page resources after each page and document
 * caches between batches, then assembles the final Markdown via the pure reconstructor.
 */
export async function reconstructPdfDocument(
  pdf: PdfDocumentLike,
  options: PdfDocumentExtractionOptions,
): Promise<PdfDocumentExtractionOutcome> {
  const batchSize = Math.max(1, Math.floor(options.batchSize));
  const isCancelled = options.isCancelled ?? (() => false);
  const total = pdf.numPages;
  const reconstructor = createPdfReconstructor(total);

  for (let start = 1; start <= total; start += batchSize) {
    const end = Math.min(start + batchSize - 1, total);
    for (let n = start; n <= end; n++) {
      if (isCancelled()) return { status: 'cancelled' };
      const page = await pdf.getPage(n);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        reconstructor.addPage(content, viewport, n);
      } finally {
        page.cleanup();
      }
    }

    if (end < total) {
      await pdf.cleanup();
    }

    await options.onBatch?.({ done: end, total, reconstructor });
  }

  if (isCancelled()) return { status: 'cancelled' };

  return { status: 'done', numPages: total, result: reconstructor.finalize() };
}
