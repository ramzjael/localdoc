import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExtractionState } from '../hooks/usePdfExtraction';
import {
  copyTextToClipboard,
  downloadMarkdownFile,
  toMarkdownFilename,
} from '../utils/export';
import { renderSanitizedMarkdown } from '../utils/sanitize';
import MarkdownEmptyState from './MarkdownEmptyState';
import TokenCounter from './TokenCounter';

type ViewMode = 'source' | 'preview';

interface MarkdownPaneProps {
  state: ExtractionState;
  fileName: string;
}

const CHUNK_LINE_COUNT = 120;

/** Splits large Markdown text into line chunks so content-visibility keeps scrolling fast. */
function chunkMarkdownForSourceView(markdown: string): string[] {
  if (markdown.length < 16_000) return [markdown];
  const lines = markdown.split('\n');
  const chunks: string[] = [];
  for (let i = 0; i < lines.length; i += CHUNK_LINE_COUNT) {
    chunks.push(lines.slice(i, i + CHUNK_LINE_COUNT).join('\n'));
  }
  return chunks;
}

export default function MarkdownPane({ state, fileName }: MarkdownPaneProps) {
  const { status, done, total, markdown, tokenStats, hasTextLayer, error } = state;
  const [viewMode, setViewMode] = useState<ViewMode>('source');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopyState('idle');
  }, [fileName, markdown]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const hasMarkdown = markdown.trim().length > 0;
  const downloadTarget = toMarkdownFilename(fileName);

  const sourceChunks = useMemo(
    () => (viewMode === 'source' && hasMarkdown ? chunkMarkdownForSourceView(markdown) : []),
    [viewMode, hasMarkdown, markdown],
  );

  const sanitizedHtml = useMemo(
    () => (viewMode === 'preview' && hasMarkdown ? renderSanitizedMarkdown(markdown) : ''),
    [viewMode, hasMarkdown, markdown],
  );

  const handleCopy = async () => {
    if (!hasMarkdown) return;
    const ok = await copyTextToClipboard(markdown);
    setCopyState(ok ? 'copied' : 'failed');
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleDownload = () => {
    if (!hasMarkdown) return;
    downloadMarkdownFile(markdown, fileName);
  };

  return (
    <div className="space-y-3">
      {(hasMarkdown || status === 'done') && (
        <div className="sticky -top-4 z-10 -mx-4 -mt-4 space-y-2.5 border-b border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Markdown view mode"
              className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <button
                type="button"
                onClick={() => setViewMode('source')}
                aria-pressed={viewMode === 'source'}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  viewMode === 'source'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Source
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                aria-pressed={viewMode === 'preview'}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  viewMode === 'preview'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Preview
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!hasMarkdown}
                title="Copy reconstructed Markdown to clipboard"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                  copyState === 'copied'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : copyState === 'failed'
                      ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-400'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {copyState === 'copied' ? (
                    <path d="m5 13 4 4L19 7" />
                  ) : (
                    <>
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </>
                  )}
                </svg>
                <span aria-live="polite">
                  {copyState === 'copied'
                    ? 'Copied'
                    : copyState === 'failed'
                      ? 'Copy failed'
                      : 'Copy Markdown'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownload}
                disabled={!hasMarkdown}
                title={`Save as ${downloadTarget}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v12" />
                  <path d="m7 10 5 5 5-5" />
                  <path d="M5 21h14" />
                </svg>
                Download .md
              </button>
            </div>
          </div>

          {status === 'done' && tokenStats !== null && hasTextLayer !== false && (
            <TokenCounter stats={tokenStats} />
          )}
        </div>
      )}

      {status === 'running' && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>{total > 0 ? `Reconstructing page ${done} of ${total}…` : 'Opening PDF…'}</span>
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

      {status === 'error' && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          Could not read this PDF: {error}
        </p>
      )}

      {status === 'done' && hasTextLayer === false && (
        <p
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
        >
          This PDF has no text layer (it looks scanned). OCR is not supported, so no text could be
          extracted.
        </p>
      )}

      {hasMarkdown ? (
        viewMode === 'source' ? (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
            {sourceChunks.map((chunk, idx) => (
              <pre
                key={idx}
                style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 600px' }}
                className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200"
              >
                {idx > 0 ? `\n${chunk}` : chunk}
              </pre>
            ))}
          </div>
        ) : (
          <div
            className="markdown-preview rounded-lg border border-zinc-200 bg-white p-5 text-sm leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-200"
            // Safe: HTML is generated locally by marked and strictly sanitized through DOMPurify in sanitize.ts.
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        )
      ) : status === 'done' && hasTextLayer !== false ? (
        <MarkdownEmptyState message="No readable text content was found in this document" />
      ) : null}
    </div>
  );
}
