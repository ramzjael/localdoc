/// <reference lib="webworker" />
import * as pdfjs from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
import {
  PDF_BATCH_SIZE,
  type ExtractedPage,
  type PdfWorkerRequest,
  type PdfWorkerResponse,
} from './protocol';

// Run the pdf.js parser inside this worker (bundled locally, no URL fetch / CDN).
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

const ctx = self as DedicatedWorkerGlobalScope;
let cancelled = false;

function post(message: PdfWorkerResponse): void {
  ctx.postMessage(message);
}

async function extract(request: Extract<PdfWorkerRequest, { type: 'open' }>): Promise<void> {
  cancelled = false;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(request.buffer),
    ...request.assets,
    useWorkerFetch: false,
  });
  try {
    const pdf = await loadingTask.promise;
    const total = pdf.numPages;
    post({ type: 'meta', numPages: total });

    let pagesWithText = 0;
    for (let start = 1; start <= total; start += PDF_BATCH_SIZE) {
      const end = Math.min(start + PDF_BATCH_SIZE - 1, total);
      const pages: ExtractedPage[] = [];
      for (let n = start; n <= end; n++) {
        if (cancelled) {
          post({ type: 'cancelled' });
          return;
        }
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        let text = '';
        for (const item of content.items) {
          if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
        }
        if (text.trim().length > 0) pagesWithText++;
        pages.push({ pageNumber: n, text });
        page.cleanup();
      }
      post({ type: 'progress', done: end, total, pages });
      // Yield so a pending `cancel` message can be handled between batches.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    post({ type: 'result', numPages: total, pagesWithText, hasTextLayer: pagesWithText > 0 });
  } finally {
    await loadingTask.destroy();
  }
}

ctx.onmessage = (event: MessageEvent<PdfWorkerRequest>) => {
  const request = event.data;
  if (request.type === 'cancel') {
    cancelled = true;
    return;
  }
  extract(request).catch((error: unknown) => {
    post({
      type: 'error',
      message: error instanceof Error ? error.message : 'Failed to read the PDF',
    });
  });
};
