/** Typed message protocol between the main thread and pdf.worker.ts. */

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

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export type PdfWorkerResponse =
  | { type: 'meta'; numPages: number }
  | { type: 'progress'; done: number; total: number; pages: ExtractedPage[] }
  | {
      type: 'result';
      numPages: number;
      pagesWithText: number;
      hasTextLayer: boolean;
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };
