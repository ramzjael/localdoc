import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getPdfAssetUrls } from '../lib/pdfAssets';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface PdfPreviewProps {
  file: File;
}

interface PageViewProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  /** Default aspect ratio (height / width) used for the placeholder before rendering. */
  ratio: number;
}

/** Maximum device pixel ratio for preview bitmaps to keep memory bounded on 8 GB machines. */
const MAX_PREVIEW_DPR = 2;

/** Renders one page lazily: only while it is near the viewport, with zero inline CSS styles. */
function PageView({ pdf, pageNumber, width, ratio }: PageViewProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [pageRatio, setPageRatio] = useState(ratio);

  useEffect(() => {
    setPageRatio(ratio);
  }, [ratio]);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: '800px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = canvas.current;
    if (!visible || !target || width <= 0) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    pdf
      .getPage(pageNumber)
      .then((page) => {
        const safeCleanup = () => {
          try {
            page.cleanup();
          } catch {
            /* document may already be destroyed after rapid file switch */
          }
        };
        if (cancelled) {
          safeCleanup();
          return;
        }
        const base = page.getViewport({ scale: 1 });
        if (base.width > 0 && base.height > 0) {
          setPageRatio(base.height / base.width);
        }
        const scale = width / Math.max(1, base.width);
        const dpr = Math.min(window.devicePixelRatio || 1, MAX_PREVIEW_DPR);
        const viewport = page.getViewport({ scale: scale * dpr });
        target.width = Math.max(1, Math.floor(viewport.width));
        target.height = Math.max(1, Math.floor(viewport.height));
        renderTask = page.render({ canvas: target, viewport });
        return renderTask.promise.finally(safeCleanup);
      })
      .catch(() => {
        /* cancelled renders or disposed documents reject; nothing to report */
      });
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        /* ignore cancel errors on disposed tasks */
      }
      // Release the bitmap memory of pages that scrolled out of range or unmounted.
      target.width = 0;
      target.height = 0;
    };
  }, [visible, pdf, pageNumber, width]);

  const viewBoxHeight = Math.max(1, Math.round(1000 * pageRatio));

  return (
    <div
      ref={holder}
      className="relative mx-auto w-full overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-zinc-300 dark:ring-zinc-700"
    >
      <svg
        viewBox={`0 0 1000 ${viewBoxHeight}`}
        aria-hidden="true"
        className="pointer-events-none block h-auto w-full select-none"
      />
      <canvas ref={canvas} width={0} height={0} className="absolute inset-0 block h-full w-full" />
      <span className="pointer-events-none absolute bottom-1 right-2 rounded bg-black/50 px-1.5 text-[10px] text-white">
        {pageNumber}
      </span>
    </div>
  );
}

export default function PdfPreview({ file }: PdfPreviewProps) {
  const container = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [ratio, setRatio] = useState(1.414);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const update = () => setWidth(Math.max(200, Math.floor(el.clientWidth - 8)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let disposed = false;
    let pdfWorker: pdfjs.PDFWorker | null = null;
    let task: PDFDocumentLoadingTask | null = null;
    setPdf(null);
    setError(null);

    file
      .arrayBuffer()
      .then((data) => {
        if (disposed) return null;
        pdfWorker = new pdfjs.PDFWorker();
        task = pdfjs.getDocument({
          data: new Uint8Array(data),
          worker: pdfWorker,
          ...getPdfAssetUrls(),
        });
        return task.promise;
      })
      .then(async (doc) => {
        if (!doc || disposed) return;
        const first = await doc.getPage(1);
        const v = first.getViewport({ scale: 1 });
        try {
          first.cleanup();
        } catch {
          /* ignore */
        }
        if (disposed) return;
        if (v.width > 0 && v.height > 0) {
          setRatio(v.height / v.width);
        }
        setPdf(doc);
      })
      .catch((e: unknown) => {
        if (disposed) return;
        setError(e instanceof Error ? e.message : 'Could not render the PDF preview');
      });

    return () => {
      disposed = true;
      const workerToDestroy = pdfWorker;
      const taskToDestroy = task;
      pdfWorker = null;
      task = null;
      if (taskToDestroy) {
        void taskToDestroy
          .destroy()
          .catch(() => undefined)
          .finally(() => {
            workerToDestroy?.destroy();
          });
      } else {
        workerToDestroy?.destroy();
      }
    };
  }, [file]);

  return (
    <div ref={container} className="w-full px-1">
      {error ? (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          Preview unavailable: {error}
        </p>
      ) : !pdf ? (
        <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">Loading preview…</p>
      ) : (
        <div className="space-y-3">
          {Array.from({ length: pdf.numPages }, (_, i) => (
            <PageView key={i + 1} pdf={pdf} pageNumber={i + 1} width={width} ratio={ratio} />
          ))}
        </div>
      )}
    </div>
  );
}
