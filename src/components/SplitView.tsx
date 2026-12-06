import type { ReactNode } from 'react';

interface SplitViewProps {
  left: ReactNode;
  right: ReactNode;
  leftTitle?: string;
  rightTitle?: string;
}

interface PaneProps {
  title: string;
  children: ReactNode;
}

function Pane({ title, children }: PaneProps) {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <h2 className="flex items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-medium uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
        {title}
      </h2>
      <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
    </section>
  );
}

export default function SplitView({
  left,
  right,
  leftTitle = 'Original',
  rightTitle = 'Clean Markdown',
}: SplitViewProps) {
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:flex-row">
      <Pane title={leftTitle}>{left}</Pane>
      <Pane title={rightTitle}>{right}</Pane>
    </main>
  );
}
