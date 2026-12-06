import type { TokenStats } from '../parsers/types';
import { formatSavingsPercent, normalizeSavingsPercent } from '../utils/tokenFormat';

interface TokenCounterProps {
  stats: TokenStats;
}

const numberFormat = new Intl.NumberFormat('en-US');

export default function TokenCounter({ stats }: TokenCounterProps) {
  const { tokensRaw, tokensClean, savingsPercent, encoding } = stats;
  const normalizedSavings = normalizeSavingsPercent(savingsPercent);
  const formattedSavings = formatSavingsPercent(savingsPercent);
  const tokenDelta = tokensRaw - tokensClean;

  let savingsBadgeClass =
    'border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';
  let savingsTooltip = 'No net token difference between raw extracted text and clean Markdown.';

  if (normalizedSavings > 0) {
    savingsBadgeClass =
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400';
    savingsTooltip = `Saved ${numberFormat.format(tokenDelta)} tokens compared to raw extracted text.`;
  } else if (normalizedSavings < 0) {
    savingsBadgeClass =
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300';
    savingsTooltip = `Markdown syntax (such as GFM table pipes) added ${numberFormat.format(Math.abs(tokenDelta))} tokens relative to raw text.`;
  }

  return (
    <div
      role="region"
      aria-label="Token metrics"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-zinc-200 bg-zinc-50/90 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/60"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div
          className="flex items-baseline gap-1.5"
          title="Tokens in the raw uncleaned text extracted from the document"
        >
          <span className="text-zinc-500 dark:text-zinc-400">Raw:</span>
          <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
            {numberFormat.format(tokensRaw)}
          </span>
        </div>

        <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
          →
        </span>

        <div
          className="flex items-baseline gap-1.5"
          title="Tokens in the clean reconstructed Markdown"
        >
          <span className="text-zinc-500 dark:text-zinc-400">Clean MD:</span>
          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
            {numberFormat.format(tokensClean)}
          </span>
        </div>

        <div className="flex items-center gap-1.5" title={savingsTooltip}>
          <span className="text-zinc-500 dark:text-zinc-400">Savings:</span>
          <span
            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${savingsBadgeClass}`}
          >
            {formattedSavings}
          </span>
        </div>
      </div>

      <div
        className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"
        title="Counted 100% locally offline using pure JavaScript BPE tokenization"
      >
        <span>Encoding:</span>
        <code className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
          {encoding}
        </code>
      </div>
    </div>
  );
}
