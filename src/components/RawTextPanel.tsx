import type { ExtractionState } from '../hooks/usePdfExtraction';

export default function RawTextPanel({ state }: { state: ExtractionState }) {
  const { status, done, total, pages, hasTextLayer, error } = state;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="space-y-4">
      {status === 'running' && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>{total > 0 ? `Page ${done} of ${total}` : 'Opening PDF…'}</span>
            <span>{percent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Extraction progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
          >
            <div
              className="h-full rounded-full bg-zinc-900 transition-[width] dark:bg-zinc-100"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      )}
      {status === 'done' && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Extracted {total} {total === 1 ? 'page' : 'pages'} · raw text (provisional)
        </p>
      )}
      {status === 'error' && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          Could not read this PDF: {error}
        </p>
      )}
      {status === 'done' && hasTextLayer === false && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          This PDF has no text layer (it looks scanned). OCR is not supported, so no text could be extracted.
        </p>
      )}
      <div className="space-y-3">
        {pages.map((text, i) =>
          text.trim() ? (
            <pre
              key={i}
              style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 400px' }}
              className="whitespace-pre-wrap break-words rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-900/50"
            >
              <span className="mb-1 block select-none text-[10px] uppercase tracking-wider text-zinc-400">
                Page {i + 1}
              </span>
              {text}
            </pre>
          ) : null,
        )}
      </div>
    </div>
  );
}
