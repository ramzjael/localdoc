import { useEffect, useState } from 'react';
import { getPdfAssetUrls } from '../lib/pdfAssets';
import type { PdfWorkerRequest, PdfWorkerResponse } from '../workers/protocol';

export type ExtractionStatus = 'idle' | 'running' | 'done' | 'error';

export interface ExtractionState {
  status: ExtractionStatus;
  done: number;
  total: number;
  /** Raw extracted text, one entry per page processed so far. */
  pages: string[];
  hasTextLayer: boolean | null;
  error: string | null;
}

const IDLE: ExtractionState = {
  status: 'idle',
  done: 0,
  total: 0,
  pages: [],
  hasTextLayer: null,
  error: null,
};

/** Runs raw text extraction for a PDF file in a dedicated Web Worker. */
export function usePdfExtraction(file: File | null): ExtractionState {
  const [state, setState] = useState<ExtractionState>(IDLE);

  useEffect(() => {
    if (!file) {
      setState(IDLE);
      return;
    }
    let disposed = false;
    const worker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), {
      type: 'module',
    });
    setState({ ...IDLE, status: 'running' });

    worker.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
      if (disposed) return;
      const msg = event.data;
      switch (msg.type) {
        case 'meta':
          setState((s) => ({ ...s, total: msg.numPages }));
          break;
        case 'progress':
          setState((s) => ({
            ...s,
            done: msg.done,
            total: msg.total,
            pages: [...s.pages, ...msg.pages.map((p) => p.text)],
          }));
          break;
        case 'result':
          setState((s) => ({
            ...s,
            status: 'done',
            done: msg.numPages,
            hasTextLayer: msg.hasTextLayer,
          }));
          break;
        case 'error':
          setState((s) => ({ ...s, status: 'error', error: msg.message }));
          break;
        case 'cancelled':
          break;
      }
    };
    worker.onerror = () => {
      if (disposed) return;
      setState((s) => ({ ...s, status: 'error', error: 'The PDF worker crashed unexpectedly' }));
    };

    file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        const request: PdfWorkerRequest = { type: 'open', buffer, assets: getPdfAssetUrls() };
        worker.postMessage(request, [buffer]);
      })
      .catch(() => {
        if (disposed) return;
        setState((s) => ({ ...s, status: 'error', error: 'Could not read the selected file' }));
      });

    return () => {
      disposed = true;
      worker.postMessage({ type: 'cancel' } satisfies PdfWorkerRequest);
      worker.terminate();
    };
  }, [file]);

  return state;
}
