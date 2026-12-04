import type { TokenStats } from '../parsers/types';

/** Typed message protocol between the main thread and document Web Workers. */

/** Same-origin URLs of the pdfjs-dist runtime assets served by the app. */
export interface PdfAssetUrls {
  cMapUrl: string;
  standardFontDataUrl: string;
  wasmUrl: string;
}

/** Pages processed per batch (AGENTS.md rule 5: 10-20). */
export const PDF_BATCH_SIZE = 15;

export type PdfWorkerRequest =
  | { type: 'open'; buffer: ArrayBuffer; assets: PdfAssetUrls }
  | { type: 'cancel' };

export type PdfWorkerResponse =
  | { type: 'meta'; numPages: number }
  | { type: 'progress'; done: number; total: number; previewMarkdown: string }
  | {
      type: 'result';
      numPages: number;
      pagesWithText: number;
      hasTextLayer: boolean;
      markdown: string;
      tokenStats: TokenStats;
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

export type DocxWorkerRequest =
  | { type: 'open'; buffer: ArrayBuffer }
  | { type: 'cancel' };

export type DocxWorkerStage = 'extracting' | 'counting';

export type DocxWorkerResponse =
  | { type: 'progress'; stage: DocxWorkerStage }
  | {
      type: 'result';
      html: string;
      markdown: string;
      hasContent: boolean;
      tokenStats: TokenStats;
      warnings: string[];
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };
