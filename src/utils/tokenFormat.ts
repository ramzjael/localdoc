/**
 * Pure display helpers for token savings, shared by the web UI and the Node.js CLI.
 * Kept separate from `tokens.ts` so the main thread never pulls in the BPE tokenizer tables.
 */

/** Snaps negligible savings (|x| < 0.05) to 0 so the 1-decimal display never shows "-0.0%". */
export function normalizeSavingsPercent(savingsPercent: number): number {
  return Math.abs(savingsPercent) < 0.05 ? 0 : savingsPercent;
}

/** Formats savings with one decimal and a percent sign, e.g. `18.4%`. */
export function formatSavingsPercent(savingsPercent: number): string {
  return `${normalizeSavingsPercent(savingsPercent).toFixed(1)}%`;
}
