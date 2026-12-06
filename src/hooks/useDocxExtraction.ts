import { useEffect, useState } from 'react';
import { sanitizeDocxHtml } from '../utils/sanitize';
import type { DocxWorkerRequest, DocxWorkerResponse } from '../workers/protocol';
import type { ExtractionState } from './usePdfExtraction';

export interface DocxExtractionState extends ExtractionState {
  /** Strictly sanitized HTML ready to render in the left-hand Original preview pane. */
  previewHtml: string;
  warnings: string[];
}

const IDLE_DOCX: DocxExtractionState = {
  status: 'idle',
  done: 0,
  total: 0,
  markdown: '',
  tokenStats: null,
  hasTextLayer: null,
  error: null,
  previewHtml: '',
  warnings: [],
};

/** Runs mammoth DOCX-to-HTML, GFM Markdown conversion, and BPE token counting inside a Web Worker. */
export function useDocxExtraction(file: File | null): DocxExtractionState {
  const [state, setState] = useState<DocxExtractionState>(IDLE_DOCX);

  useEffect(() => {
    if (!file) {
      setState(IDLE_DOCX);
      return;
    }

    let disposed = false;
    let worker: Worker | null = null;

    const shutdownWorker = (sendCancel: boolean): void => {
      const active = worker;
      if (!active) return;
      worker = null;
      if (sendCancel) {
        try {
          active.postMessage({ type: 'cancel' } satisfies DocxWorkerRequest);
        } catch {
          /* worker may already be closing */
        }
      }
      active.terminate();
    };

    setState({
      ...IDLE_DOCX,
      status: 'running',
      done: 0,
      total: 2,
      progressLabel: 'Opening DOCX…',
    });

    file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        const nextWorker = new Worker(new URL('../workers/docx.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker = nextWorker;

        nextWorker.onmessage = (event: MessageEvent<DocxWorkerResponse>) => {
          if (disposed) return;
          const msg = event.data;
          switch (msg.type) {
            case 'progress':
              setState((s) => ({
                ...s,
                done: msg.stage === 'extracting' ? 1 : 2,
                total: 2,
                progressLabel:
                  msg.stage === 'extracting'
                    ? 'Converting DOCX structure…'
                    : 'Counting BPE tokens…',
              }));
              break;
            case 'result': {
              shutdownWorker(false);
              const previewHtml = sanitizeDocxHtml(msg.html);
              setState((s) => ({
                ...s,
                status: 'done',
                done: 2,
                total: 2,
                progressLabel: undefined,
                markdown: msg.markdown,
                tokenStats: msg.tokenStats,
                hasTextLayer: msg.hasContent ? true : null,
                previewHtml,
                warnings: msg.warnings,
              }));
              break;
            }
            case 'error':
              shutdownWorker(false);
              setState((s) => ({
                ...s,
                status: 'error',
                progressLabel: undefined,
                error: msg.message,
              }));
              break;
            case 'cancelled':
              shutdownWorker(false);
              break;
          }
        };

        nextWorker.onerror = () => {
          if (disposed) return;
          shutdownWorker(false);
          setState((s) => ({
            ...s,
            status: 'error',
            progressLabel: undefined,
            error: 'The DOCX worker crashed unexpectedly',
          }));
        };

        const request: DocxWorkerRequest = { type: 'open', buffer };
        nextWorker.postMessage(request, [buffer]);
      })
      .catch(() => {
        if (disposed) return;
        shutdownWorker(false);
        setState((s) => ({
          ...s,
          status: 'error',
          progressLabel: undefined,
          error: 'Could not read the selected file',
        }));
      });

    return () => {
      disposed = true;
      shutdownWorker(true);
    };
  }, [file]);

  return state;
}
