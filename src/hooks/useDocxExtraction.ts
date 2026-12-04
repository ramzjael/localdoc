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
    const worker = new Worker(new URL('../workers/docx.worker.ts', import.meta.url), {
      type: 'module',
    });

    setState({
      ...IDLE_DOCX,
      status: 'running',
      done: 0,
      total: 2,
      progressLabel: 'Opening DOCX…',
    });

    worker.onmessage = (event: MessageEvent<DocxWorkerResponse>) => {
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
          setState((s) => ({
            ...s,
            status: 'error',
            progressLabel: undefined,
            error: msg.message,
          }));
          break;
        case 'cancelled':
          break;
      }
    };

    worker.onerror = () => {
      if (disposed) return;
      setState((s) => ({
        ...s,
        status: 'error',
        progressLabel: undefined,
        error: 'The DOCX worker crashed unexpectedly',
      }));
    };

    file
      .arrayBuffer()
      .then((buffer) => {
        if (disposed) return;
        const request: DocxWorkerRequest = { type: 'open', buffer };
        worker.postMessage(request, [buffer]);
      })
      .catch(() => {
        if (disposed) return;
        setState((s) => ({
          ...s,
          status: 'error',
          progressLabel: undefined,
          error: 'Could not read the selected file',
        }));
      });

    return () => {
      disposed = true;
      worker.postMessage({ type: 'cancel' } satisfies DocxWorkerRequest);
      worker.terminate();
    };
  }, [file]);

  return state;
}
