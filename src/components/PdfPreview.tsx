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
  /** Aspect ratio (height / width) used for the placeholder before rendering. */
  ratio: number;
}

/** Renders one page lazily: only while it is near the viewport. */
function PageView({ pdf, pageNumber, width, ratio }: PageViewProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(Math.round(width * ratio));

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
    if (!visible || !target) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    pdf
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) {
          page.cleanup();
          return;
        }
        const base = page.getViewport({ scale: 1 });
        const scale = width / base.width;
        const viewport = page.getViewport({ scale: scale * window.devicePixelRatio });
        target.width = Math.floor(viewport.width);
        target.height = Math.floor(viewport.height);
        setHeight(Math.round(width * (base.height / base.width)));
        task = page.render({ canvas: target, viewport });
        return task.promise.finally(() => page.cleanup());
      })
      .catch(() => {
        /* cancelled renders reject; nothing to report */
      });
    return () => {
      cancelled = true;
      task?.cancel();
      // Release the bitmap memory of pages that scrolled out of range.
      target.width = 0;
      target.height = 0;
    };
  }, [visible, pdf, pageNumber, width]);

  return (
    <div
      ref={holder}
      style={{ width, height }}
      className="relative mx-auto overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-zinc-300 dark:ring-zinc-700"
    >
      <canvas ref={canvas} style={{ width, height }} className="block" />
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
    const buffer = file.arrayBuffer();
    let task: PDFDocumentLoadingTask | null = null;
    setPdf(null);
    setError(null);
    buffer
      .then((data) => {
        if (disposed) return null;
        task = pdfjs.getDocument({ data: new Uint8Array(data), ...getPdfAssetUrls() });
        return task.promise;
      })
      .then(async (doc) => {
        if (!doc || disposed) return;
        const first = await doc.getPage(1);
        const v = first.getViewport({ scale: 1 });
        first.cleanup();
        if (disposed) return;
        setRatio(v.height / v.width);
        setPdf(doc);
      })
      .catch((e: unknown) => {
        if (disposed) return;
        setError(e instanceof Error ? e.message : 'Could not render the PDF preview');
      });
    return () => {
      disposed = true;
      void task?.destroy();
    };
  }, [file]);

  return (
    <div ref={container} className="w-full">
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
