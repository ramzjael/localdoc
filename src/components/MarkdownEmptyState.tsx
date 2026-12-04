interface MarkdownEmptyStateProps {
  message: string;
}

/** Code-viewer style placeholder: line gutter + muted message. */
export default function MarkdownEmptyState({ message }: MarkdownEmptyStateProps) {
  return (
    <div className="flex h-full min-h-72 flex-col items-center justify-center gap-3 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        <svg
          viewBox="0 0 24 24"
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m8 8-4 4 4 4" />
          <path d="m16 8 4 4-4 4" />
          <path d="m13.5 5-3 14" />
        </svg>
      </div>
      <p className="font-mono text-sm text-zinc-500 dark:text-zinc-400">{message}</p>
    </div>
  );
}
