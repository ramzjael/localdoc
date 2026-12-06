/// <reference lib="webworker" />
import * as pdfjs from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
import { createPdfReconstructor } from '../parsers/pdf';
import { computeTokenStats } from '../utils/tokens';
import {
  PDF_BATCH_SIZE,
  type PdfWorkerRequest,
  type PdfWorkerResponse,
} from './protocol';

// Run the pdf.js parser inside this worker (bundled locally, no URL fetch / CDN).
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

const ctx = self as DedicatedWorkerGlobalScope;
let cancelled = false;
let currentRunId = 0;

function post(message: PdfWorkerResponse): void {
  ctx.postMessage(message);
}

async function extract(
  request: Extract<PdfWorkerRequest, { type: 'open' }>,
  runId: number,
): Promise<void> {
  cancelled = false;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(request.buffer),
    ...request.assets,
    disableFontFace: true,
    useWorkerFetch: false,
  });

  try {
    const pdf = await loadingTask.promise;
    const total = pdf.numPages;
    if (cancelled || runId !== currentRunId) {
      post({ type: 'cancelled' });
      return;
    }
    post({ type: 'meta', numPages: total });

    const reconstructor = createPdfReconstructor(total);

    for (let start = 1; start <= total; start += PDF_BATCH_SIZE) {
      const end = Math.min(start + PDF_BATCH_SIZE - 1, total);
      for (let n = start; n <= end; n++) {
        if (cancelled || runId !== currentRunId) {
          post({ type: 'cancelled' });
          return;
        }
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

      post({
        type: 'progress',
        done: end,
        total,
        previewMarkdown: reconstructor.getPreviewMarkdown(),
      });

      // Yield so a pending `cancel` message can be handled between batches.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    if (cancelled || runId !== currentRunId) {
      post({ type: 'cancelled' });
      return;
    }

    const { markdown, rawText, pagesWithText } = reconstructor.finalize();
    const hasTextLayer = pagesWithText > 0;
    const tokenStats = hasTextLayer
      ? computeTokenStats(rawText, markdown)
      : computeTokenStats('', '');

    if (cancelled || runId !== currentRunId) {
      post({ type: 'cancelled' });
      return;
    }

    post({
      type: 'result',
      numPages: total,
      pagesWithText,
      hasTextLayer,
      markdown,
      tokenStats,
    });
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

ctx.onmessage = (event: MessageEvent<PdfWorkerRequest>) => {
  const request = event.data;
  if (request.type === 'cancel') {
    cancelled = true;
    return;
  }
  const runId = ++currentRunId;
  extract(request, runId).catch((error: unknown) => {
    if (cancelled || runId !== currentRunId) return;
    post({
      type: 'error',
      message: error instanceof Error ? error.message : 'Failed to read the PDF',
    });
  });
};
