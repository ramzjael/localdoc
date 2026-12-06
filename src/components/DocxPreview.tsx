import type { MouseEvent } from 'react';
import type { DocxExtractionState } from '../hooks/useDocxExtraction';

interface DocxPreviewProps {
  state: DocxExtractionState;
}

export default function DocxPreview({ state }: DocxPreviewProps) {
  const { status, previewHtml, error } = state;

  const handleInternalAnchorClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href') ?? '';
    if (!/^#docx-preview-[A-Za-z0-9_-]{1,110}$/.test(href)) return;

    event.preventDefault();
    const targetId = href.slice(1);
    const destination = document.getElementById(targetId);
    destination?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  if (status === 'error') {
    return (
      <p
        role="alert"
        className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
      >
        Preview unavailable: {error}
      </p>
    );
  }

  if (status === 'idle' || status === 'running') {
    return (
      <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Loading preview…
      </p>
    );
  }

  if (!previewHtml) {
    return (
      <p className="rounded-lg border border-zinc-200 bg-zinc-50 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
        No previewable content was found in this DOCX file.
      </p>
    );
  }

  return (
    <article
      aria-label="DOCX document preview"
      onClick={handleInternalAnchorClick}
      className="markdown-preview docx-preview rounded-lg border border-zinc-200 bg-white p-6 text-sm leading-relaxed text-zinc-800 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-200"
      // Safe: previewHtml is strictly sanitized via DOMPurify in sanitizeDocxHtml() (src/utils/sanitize.ts).
      dangerouslySetInnerHTML={{ __html: previewHtml }}
    />
  );
}
